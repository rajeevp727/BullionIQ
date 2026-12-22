using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Azure.Cosmos;
using BullionIQ.Api;

var builder = WebApplication.CreateBuilder(args);
// Return a normal 400 for invalid request bodies in every environment.
builder.Services.Configure<Microsoft.AspNetCore.Routing.RouteHandlerOptions>(options => options.ThrowOnBadRequest = false);
builder.WebHost.ConfigureKestrel(options => { options.Limits.MaxRequestBodySize = 1_048_576; options.AddServerHeader = false; });
var trisendBase = (builder.Configuration["TriSend:BaseUrl"] ?? "").TrimEnd('/');
var provider = builder.Configuration["Storage:Provider"] ?? "Cosmos";
if (provider is not ("Json" or "Cosmos")) throw new InvalidOperationException("Storage:Provider must be Json or Cosmos.");
var useJson = provider == "Json";
var cosmosEndpoint = builder.Configuration["Cosmos:Endpoint"];
var cosmosKey = builder.Configuration["Cosmos:Key"];
var databaseId = builder.Configuration["Cosmos:DatabaseId"] ?? "BullionIQ";
var containerId = builder.Configuration["Cosmos:ContainerId"] ?? "UserData";
var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];

if (!ApiSecurityPolicy.IsOrigin(trisendBase, builder.Environment.IsDevelopment()))
    throw new InvalidOperationException("TriSend:BaseUrl must be an exact HTTPS origin (loopback HTTP in development only).");
if (!useJson && !ApiSecurityPolicy.IsOrigin(cosmosEndpoint?.TrimEnd('/'), builder.Environment.IsDevelopment()))
    throw new InvalidOperationException("Cosmos:Endpoint must be an exact HTTPS origin.");
if (!useJson && string.IsNullOrWhiteSpace(cosmosKey))
    throw new InvalidOperationException("Cosmos:Key is required.");
if (allowedOrigins.Length == 0 || allowedOrigins.Any(x => !ApiSecurityPolicy.IsOrigin(x, builder.Environment.IsDevelopment())))
    throw new InvalidOperationException("Configure exact absolute origins in Cors:AllowedOrigins.");

builder.Services.AddCors(options => options.AddPolicy("frontend", policy =>
    policy.WithOrigins(allowedOrigins).WithHeaders("Authorization", "Content-Type").WithMethods("GET", "PUT")));
builder.Services.AddHttpClient("trisend", client => client.Timeout = TimeSpan.FromSeconds(8))
    .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false });
if (!useJson) builder.Services.AddSingleton(_ => new CosmosClient(cosmosEndpoint!, cosmosKey!, new CosmosClientOptions
{
    RequestTimeout = TimeSpan.FromSeconds(8),
    MaxRetryAttemptsOnRateLimitedRequests = 3,
    MaxRetryWaitTimeOnRateLimitedRequests = TimeSpan.FromSeconds(5),
    Serializer = new SystemTextJsonCosmosSerializer()
}));

var app = builder.Build();
app.UseHttpsRedirection();
app.Use(async (context, next) =>
{
    // Also protect responses generated before endpoint binding, including malformed JSON.
    if (context.Request.Path.StartsWithSegments("/api") || context.Request.Path.StartsWithSegments("/health"))
        context.Response.Headers["Cache-Control"] = "no-store";
    context.Response.Headers["X-Content-Type-Options"] = "nosniff";
    context.Response.Headers["Referrer-Policy"] = "no-referrer";
    context.Response.Headers["X-Frame-Options"] = "DENY";
    context.Response.Headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
    context.Response.Headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'";
    if (context.Request.IsHttps)
        context.Response.Headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
    await next();
});
app.UseCors("frontend");
app.Use(async (context, next) =>
{
    var started = System.Diagnostics.Stopwatch.GetTimestamp();
    try { await next(); }
    finally
    {
        var route = (context.GetEndpoint() as Microsoft.AspNetCore.Routing.RouteEndpoint)?.RoutePattern.RawText ?? "unmatched";
        app.Logger.LogInformation("API {Method} {Route} status {StatusCode} elapsed {ElapsedMs}ms",
            context.Request.Method, route, context.Response.StatusCode,
            System.Diagnostics.Stopwatch.GetElapsedTime(started).TotalMilliseconds);
    }
});

JsonUserDataStore? jsonStore = null;
JsonUserDataStore? alertStore = null;
string? alertHistoryDirectory = null;
Container? dataContainer = null;
if (useJson)
{
    var storagePath = builder.Configuration["Storage:JsonDirectory"]
        ?? throw new InvalidOperationException("Storage:JsonDirectory is required.");
    storagePath = PrivateStoragePolicy.Validate(storagePath, app.Environment.ContentRootPath, app.Environment.WebRootPath);
    jsonStore = new JsonUserDataStore(storagePath);
    alertStore = new JsonUserDataStore(Path.Combine(storagePath, "alert-preferences"));
    alertHistoryDirectory = Path.Combine(storagePath, "alert-history");
}
else
{
    var cosmos = app.Services.GetRequiredService<CosmosClient>();
    dataContainer = cosmos.GetContainer(databaseId, containerId);
    var containerMetadata = await dataContainer.ReadContainerAsync();
    UserDataPartition.ValidateContainerPath(containerMetadata.Resource.PartitionKeyPath);
}

app.MapGet("/health", () => Results.Ok(new { status = "healthy" }));
app.MapGet("/health/ready", async (HttpContext context, IHttpClientFactory clients) =>
{
    context.Response.Headers["Cache-Control"] = "no-store";
    var storageProbe = ApiSecurityPolicy.CheckReadyAsync(async ct =>
    {
        if (jsonStore is not null) await jsonStore.ProbeAsync(ct);
        else
        {
            var metadata = await dataContainer!.ReadContainerAsync(cancellationToken: ct);
            UserDataPartition.ValidateContainerPath(metadata.Resource.PartitionKeyPath);
        }
    }, context.RequestAborted);
    var authProbe = ApiSecurityPolicy.CheckReadyAsync(async ct =>
    {
        using var response = await clients.CreateClient("trisend").GetAsync(trisendBase + "/health", ct);
        response.EnsureSuccessStatusCode();
    }, context.RequestAborted);
    await Task.WhenAll(storageProbe, authProbe);
    var ready = await storageProbe;
    var authReady = await authProbe;
    var allReady = ready && authReady;
    return Results.Json(new { status = allReady ? "ready" : "unavailable",
        dependencies = new { storage = ready ? "available" : "unavailable", trisend = authReady ? "available" : "unavailable" } },
        statusCode: allReady ? 200 : 503);
});

app.MapGet("/api/me/data", async (HttpContext context, IHttpClientFactory clients) =>
{
    context.Response.Headers["Cache-Control"] = "no-store";
    var user = await BullionIqIdentityResolver.ResolveAsync(context, clients, trisendBase);
    if (user is null) return Results.Unauthorized();
    try
    {
        if (jsonStore is not null)
        {
            var saved = await jsonStore.ReadAsync(user.Value.UserId, context.RequestAborted);
            if (saved is not null) return Results.Ok(saved);
            var initial = NewUserData(user.Value.UserId, user.Value.Email);
            initial["revision"] = "new";
            return Results.Ok(initial);
        }
        var response = await dataContainer!.ReadItemAsync<JsonObject>(user.Value.UserId, new PartitionKey(UserDataPartition.ForUser(user.Value.UserId)));
        var result = Sanitize(response.Resource);
        result["revision"] = response.ETag;
        return Results.Ok(result);
    }
    catch (CosmosException ex) when (ex.StatusCode == System.Net.HttpStatusCode.NotFound)
    {
        var result = NewUserData(user.Value.UserId, user.Value.Email);
        result["revision"] = "new";
        return Results.Ok(result);
    }
    catch (Exception ex) when (ex is CosmosException or IOException or UnauthorizedAccessException or JsonException or InvalidOperationException)
    {
        return Results.Problem("User data is temporarily unavailable.", statusCode: 503);
    }
});

app.MapPut("/api/me/data", async (HttpContext context, JsonObject payload, IHttpClientFactory clients) =>
{
    var user = await BullionIqIdentityResolver.ResolveAsync(context, clients, trisendBase);
    if (user is null) return Results.Unauthorized(); 
    context.Response.Headers["Cache-Control"] = "no-store";
    if (!PurchasePayloadValidator.TryValidate(payload["purchases"] as JsonArray, out var validatedPurchases, out var purchaseError))
        return Results.BadRequest(new { message = purchaseError });
    if (payload["targets"] is not JsonObject targets ||
        !MonthlyTargetValidator.IsValid(targets["gold"]) || !MonthlyTargetValidator.IsValid(targets["silver"]))
        return Results.BadRequest(new { message = "Gold and silver monthly targets must be between 0 and 100,000 grams." });
    if (payload["profile"] is not JsonObject profile)
        return Results.BadRequest(new { message = "Profile details are required." });

    var revision = payload["revision"] is JsonValue revisionValue && revisionValue.TryGetValue<string>(out var token) ? token : null;
    if (string.IsNullOrWhiteSpace(revision)) return Results.StatusCode(428);
    var document = new JsonObject
    {
        ["id"] = user.Value.UserId,
        ["userId"] = user.Value.UserId,
        ["email"] = user.Value.Email,
        ["profile"] = ProfileNormalizer.Normalize(profile),
        ["targets"] = new JsonObject
        {
            ["gold"] = targets["gold"]!.DeepClone(),
            ["silver"] = targets["silver"]!.DeepClone()
        },
        ["purchases"] = validatedPurchases,
        ["updatedAt"] = DateTimeOffset.UtcNow.ToString("O"),
        ["schemaVersion"] = 1
    };
    try
    {
        if (jsonStore is not null)
            return Results.Ok(await jsonStore.SaveAsync(user.Value.UserId, document, revision, context.RequestAborted));
        var partition = new PartitionKey(UserDataPartition.ForUser(user.Value.UserId));
        var response = revision == "new"
            ? await dataContainer!.CreateItemAsync(document, partition)
            : await dataContainer!.ReplaceItemAsync(document, user.Value.UserId, partition, new ItemRequestOptions { IfMatchEtag = revision });
        var result = Sanitize(response.Resource);
        result["revision"] = response.ETag;
        return Results.Ok(result);
    }
    catch (UserDataConflictException)
    {
        return Results.Conflict(new { message = "Cloud data changed. Retry synchronization." });
    }
    catch (CosmosException ex) when (ex.StatusCode is System.Net.HttpStatusCode.PreconditionFailed or System.Net.HttpStatusCode.Conflict or System.Net.HttpStatusCode.NotFound)
    {
        return Results.Conflict(new { message = "Cloud data changed. Retry synchronization." });
    }
    catch (Exception ex) when (ex is CosmosException or IOException or UnauthorizedAccessException or JsonException or InvalidOperationException)
    {
        return Results.Problem("Could not save user data. Please retry.", statusCode: 503);
    }
});

app.MapGet("/api/me/backup", async (HttpContext context, IHttpClientFactory clients) =>
{
    context.Response.Headers["Cache-Control"] = "no-store";
    var user = await BullionIqIdentityResolver.ResolveAsync(context, clients, trisendBase);
    if (user is null) return Results.Unauthorized();
    if (jsonStore is null) return Results.StatusCode(501);
    try
    {
        var backup = await jsonStore.PreviewBackupAsync(user.Value.UserId, context.RequestAborted);
        return backup is null ? Results.NotFound() : Results.Ok(backup);
    }
    catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or InvalidOperationException)
    {
        return Results.Problem("Backup is unavailable or invalid.", statusCode: 503);
    }
});

app.MapPut("/api/me/backup", async (HttpContext context, JsonObject payload, IHttpClientFactory clients) =>
{
    context.Response.Headers["Cache-Control"] = "no-store";
    var user = await BullionIqIdentityResolver.ResolveAsync(context, clients, trisendBase);
    if (user is null) return Results.Unauthorized();
    if (jsonStore is null) return Results.StatusCode(501);
    if (payload["revision"] is not JsonValue currentValue || !currentValue.TryGetValue<string>(out var current) ||
        string.IsNullOrWhiteSpace(current) ||
        payload["backupRevision"] is not JsonValue backupValue || !backupValue.TryGetValue<string>(out var backup) ||
        string.IsNullOrWhiteSpace(backup))
        return Results.BadRequest(new { message = "Current and previewed backup revisions are required." });
    try
    {
        return Results.Ok(await jsonStore.RestoreBackupAsync(user.Value.UserId, current, backup, context.RequestAborted));
    }
    catch (UserDataConflictException)
    {
        return Results.Conflict(new { message = "Account or backup changed. Preview again." });
    }
    catch (FileNotFoundException) { return Results.NotFound(); }
    catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or InvalidOperationException)
    {
        return Results.Problem("Backup restoration is unavailable.", statusCode: 503);
    }
});

app.MapGet("/api/me/alerts/preferences", async (HttpContext context, IHttpClientFactory clients) =>
{
    context.Response.Headers["Cache-Control"] = "no-store";
    var user = await BullionIqIdentityResolver.ResolveDeliveryIdentityAsync(context, clients, trisendBase);
    if (user is null) return Results.Unauthorized();
    if (alertStore is null) return Results.StatusCode(501);
    try
    {
        var saved = await alertStore.ReadAsync(user.Value.UserId, context.RequestAborted);
        if (saved is null) return Results.Ok(new { revision = "new", preferences = AlertPreferences.Defaults(), emailDeliveryAvailable = user.Value.VerifiedDeliveryEmail is not null });
        return Results.Ok(new { revision = saved["revision"], preferences = saved["preferences"], emailDeliveryAvailable = user.Value.VerifiedDeliveryEmail is not null });
    }
    catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or InvalidOperationException)
    {
        return Results.Problem("Alert preferences unavailable.", statusCode: 503);
    }
});

app.MapPut("/api/me/alerts/preferences", async (HttpContext context, JsonObject payload, IHttpClientFactory clients) =>
{
    context.Response.Headers["Cache-Control"] = "no-store";
    var user = await BullionIqIdentityResolver.ResolveDeliveryIdentityAsync(context, clients, trisendBase);
    if (user is null) return Results.Unauthorized();
    if (alertStore is null) return Results.StatusCode(501);
    if (!AlertPreferences.TryNormalize(payload["preferences"], out var preferences))
        return Results.BadRequest(new { message = "Provide valid opt-in preferences and dip thresholds above zero and at most 100." });
    if (payload["revision"] is not JsonValue value || !value.TryGetValue<string>(out var revision) || string.IsNullOrWhiteSpace(revision))
        return Results.StatusCode(428);
    var emailDelivery = preferences["emailDelivery"]!.GetValue<bool>();
    if (emailDelivery && user.Value.VerifiedDeliveryEmail is null)
        return Results.BadRequest(new { message = "Email delivery requires a verified TriSend email address." });
    try
    {
        var saved = await alertStore.SaveAsync(user.Value.UserId, new JsonObject
        {
            ["preferences"] = preferences,
            ["verifiedDeliveryEmail"] = emailDelivery ? user.Value.VerifiedDeliveryEmail : null
        }, revision, context.RequestAborted);
        return Results.Ok(new { revision = saved["revision"], preferences = saved["preferences"], emailDeliveryAvailable = user.Value.VerifiedDeliveryEmail is not null });
    }
    catch (UserDataConflictException) { return Results.Conflict(new { message = "Alert preferences changed. Reload before saving." }); }
    catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or InvalidOperationException)
    {
        return Results.Problem("Alert preferences unavailable.", statusCode: 503);
    }
});

app.MapGet("/api/me/alerts/history", async (HttpContext context, IHttpClientFactory clients) =>
{
    context.Response.Headers["Cache-Control"] = "no-store";
    var user = await BullionIqIdentityResolver.ResolveAsync(context, clients, trisendBase);
    if (user is null) return Results.Unauthorized();
    if (alertHistoryDirectory is null) return Results.StatusCode(501);
    try { return Results.Ok(await AlertPreferences.ReadHistoryAsync(alertHistoryDirectory, user.Value.UserId, context.RequestAborted)); }
    catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or InvalidOperationException)
    {
        return Results.Problem("Alert history unavailable.", statusCode: 503);
    }
});

app.Run();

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

public partial class Program { }
