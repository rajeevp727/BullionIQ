using System.Net.Http.Headers;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Azure.Cosmos;

var builder = WebApplication.CreateBuilder(args);
var trisendBase = (builder.Configuration["TriSend:BaseUrl"] ?? "").TrimEnd('/');
var cosmosEndpoint = builder.Configuration["Cosmos:Endpoint"];
var cosmosKey = builder.Configuration["Cosmos:Key"];
var databaseId = builder.Configuration["Cosmos:DatabaseId"] ?? "BullionIQ";
var containerId = builder.Configuration["Cosmos:ContainerId"] ?? "UserData";
var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];

if (string.IsNullOrWhiteSpace(trisendBase))
    throw new InvalidOperationException("TriSend:BaseUrl is required.");
if (string.IsNullOrWhiteSpace(cosmosEndpoint))
    throw new InvalidOperationException("Cosmos:Endpoint is required.");
if (string.IsNullOrWhiteSpace(cosmosKey))
    throw new InvalidOperationException("Cosmos:Key is required.");
if (allowedOrigins.Length == 0 || allowedOrigins.Any(x => !Uri.TryCreate(x, UriKind.Absolute, out _)))
    throw new InvalidOperationException("Configure exact absolute origins in Cors:AllowedOrigins.");

builder.Services.AddCors(options => options.AddPolicy("frontend", policy =>
    policy.WithOrigins(allowedOrigins).AllowAnyHeader().AllowAnyMethod()));
builder.Services.AddHttpClient("trisend", client => client.Timeout = TimeSpan.FromSeconds(8));
builder.Services.AddSingleton(_ => new CosmosClient(cosmosEndpoint, cosmosKey, new CosmosClientOptions
{
    RequestTimeout = TimeSpan.FromSeconds(8),
    MaxRetryAttemptsOnRateLimitedRequests = 3,
    MaxRetryWaitTimeOnRateLimitedRequests = TimeSpan.FromSeconds(5),
    Serializer = new SystemTextJsonCosmosSerializer()
}));

var app = builder.Build();
app.UseHttpsRedirection();
app.UseCors("frontend");

var cosmos = app.Services.GetRequiredService<CosmosClient>();
var dataContainer = cosmos.GetContainer(databaseId, containerId);
// Deliberately do not create Cosmos resources at startup: provisioning must be an explicit, cost-reviewed operation.
await dataContainer.ReadContainerAsync();

app.MapGet("/health", () => Results.Ok(new { status = "healthy" }));

app.MapGet("/api/me/data", async (HttpContext context, IHttpClientFactory clients) =>
{
    var user = await ResolveUser(context, clients, trisendBase);
    if (user is null) return Results.Unauthorized();
    try
    {
        var response = await dataContainer.ReadItemAsync<JsonObject>(user.Value.UserId, new PartitionKey(user.Value.UserId));
        return Results.Ok(Sanitize(response.Resource));
    }
    catch (CosmosException ex) when (ex.StatusCode == System.Net.HttpStatusCode.NotFound)
    {
        return Results.Ok(NewUserData(user.Value.UserId, user.Value.Email));
    }
    catch (CosmosException)
    {
        return Results.Problem("User data is temporarily unavailable.", statusCode: 503);
    }
});

app.MapPut("/api/me/data", async (HttpContext context, JsonObject payload, IHttpClientFactory clients) =>
{
    var user = await ResolveUser(context, clients, trisendBase);
    if (user is null) return Results.Unauthorized();
    if (payload["purchases"] is not JsonArray purchases || purchases.Count > 5000)
        return Results.BadRequest(new { message = "Purchases must be an array containing at most 5,000 records." });
    if (payload["targets"] is not JsonObject targets ||
        !ValidTarget(targets["gold"]) || !ValidTarget(targets["silver"]))
        return Results.BadRequest(new { message = "Gold and silver monthly targets must be between 0 and 100,000 grams." });
    if (payload["profile"] is not JsonObject profile)
        return Results.BadRequest(new { message = "Profile details are required." });

    var document = new JsonObject
    {
        ["id"] = user.Value.UserId,
        ["userId"] = user.Value.UserId,
        ["email"] = user.Value.Email,
        ["profile"] = new JsonObject
        {
            ["name"] = SafeText(profile["name"], 100),
            ["dob"] = SafeDate(profile["dob"])
        },
        ["targets"] = new JsonObject
        {
            ["gold"] = targets["gold"]!.DeepClone(),
            ["silver"] = targets["silver"]!.DeepClone()
        },
        ["purchases"] = ValidatePurchases(purchases),
        ["updatedAt"] = DateTimeOffset.UtcNow.ToString("O"),
        ["schemaVersion"] = 1
    };
    try
    {
        await dataContainer.UpsertItemAsync(document, new PartitionKey(user.Value.UserId));
        return Results.Ok(Sanitize(document));
    }
    catch (CosmosException)
    {
        return Results.Problem("Could not save user data. Please retry.", statusCode: 503);
    }
});

app.Run();

static async Task<(string UserId, string Email)?> ResolveUser(HttpContext context, IHttpClientFactory clients, string trisendBase)
{
    var authorization = context.Request.Headers.Authorization.ToString();
    if (!AuthenticationHeaderValue.TryParse(authorization, out var header) ||
        !string.Equals(header.Scheme, "Bearer", StringComparison.OrdinalIgnoreCase) ||
        string.IsNullOrWhiteSpace(header.Parameter)) return null;

    try
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, trisendBase + "/auth/me");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", header.Parameter);
        using var response = await clients.CreateClient("trisend").SendAsync(request, context.RequestAborted);
        if (!response.IsSuccessStatusCode) return null;
        var json = JsonNode.Parse(await response.Content.ReadAsStringAsync(context.RequestAborted)) as JsonObject;
        var identity = json?["user"] as JsonObject ?? json;
        var id = identity?["userId"]?.ToString() ?? identity?["id"]?.ToString() ?? identity?["sub"]?.ToString();
        var email = identity?["email"]?.ToString() ?? "";
        var appId = identity?["appId"]?.ToString() ?? identity?["app"]?.ToString();
        var role = identity?["role"]?.ToString();

        // A valid TriSend token is not sufficient by itself: it must belong to this
        // application and carry the BullionIQ role. This prevents tokens issued to
        // another TriSend application from reading or overwriting BullionIQ data.
        if (!string.Equals(appId, "bullioniq", StringComparison.Ordinal) ||
            !string.Equals(role, "BullionIQ", StringComparison.Ordinal))
            return null;

        return string.IsNullOrWhiteSpace(id) ? null : (id, email);
    }
    catch (HttpRequestException) { return null; }
    catch (TaskCanceledException) { return null; }
}

static bool ValidTarget(JsonNode? value) =>
    decimal.TryParse(value?.ToString(), out var target) && target >= 0 && target <= 100000;

static string SafeText(JsonNode? value, int max) =>
    (value?.ToString() ?? "").Trim()[..Math.Min((value?.ToString() ?? "").Trim().Length, max)];

static string? SafeDate(JsonNode? value)
{
    var text = value?.ToString();
    return DateOnly.TryParseExact(text, "yyyy-MM-dd", out _) ? text : null;
}

static JsonArray ValidatePurchases(JsonArray purchases)
{
    var result = new JsonArray();
    foreach (var item in purchases)
    {
        if (item is not JsonObject p) continue;
        var id = p["id"]?.ToString();
        var metal = p["metal"]?.ToString();
        var date = p["date"]?.ToString();
        if (string.IsNullOrWhiteSpace(id) || id.Length > 100 ||
            metal is not ("gold" or "silver") ||
            !DateOnly.TryParseExact(date, "yyyy-MM-dd", out _) ||
            !decimal.TryParse(p["weightGrams"]?.ToString(), out var weight) || weight <= 0 || weight > 100000 ||
            !decimal.TryParse(p["totalPaid"]?.ToString(), out var paid) || paid < 0) continue;
        result.Add(p.DeepClone());
    }
    return result;
}

static JsonObject NewUserData(string userId, string email) => new()
{
    ["id"] = userId, ["userId"] = userId, ["email"] = email,
    ["profile"] = new JsonObject { ["name"] = "", ["dob"] = null },
    ["targets"] = new JsonObject { ["gold"] = 2, ["silver"] = 200 },
    ["purchases"] = new JsonArray(), ["schemaVersion"] = 1
};

static JsonObject Sanitize(JsonObject source)
{
    var copy = (JsonObject)source.DeepClone();
    copy.Remove("_rid"); copy.Remove("_self"); copy.Remove("_etag"); copy.Remove("_attachments"); copy.Remove("_ts");
    return copy;
}

sealed class SystemTextJsonCosmosSerializer : CosmosSerializer
{
    private static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web);

    public override T FromStream<T>(Stream stream)
    {
        using (stream)
        {
            if (typeof(Stream).IsAssignableFrom(typeof(T))) return (T)(object)stream;
            return JsonSerializer.Deserialize<T>(stream, Options)!;
        }
    }

    public override Stream ToStream<T>(T input)
    {
        var stream = new MemoryStream();
        JsonSerializer.Serialize(stream, input, Options);
        stream.Position = 0;
        return stream;
    }
}
