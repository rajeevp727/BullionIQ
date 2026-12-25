using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Azure.Cosmos;
using BullionIQ.Api;

var builder = WebApplication.CreateBuilder(args);
// JSON structured console output; suppress framework request/HTTP-client logs that can contain
// raw paths, query strings, upstream URLs and exception details. Use the safe application events.
builder.Logging.ClearProviders();
builder.Logging.AddJsonConsole();
builder.Logging.AddFilter("Microsoft.AspNetCore", LogLevel.None);
builder.Logging.AddFilter("System.Net.Http.HttpClient", LogLevel.None);
// Return a normal 400 for invalid request bodies in every environment.
builder.Services.Configure<Microsoft.AspNetCore.Routing.RouteHandlerOptions>(options => options.ThrowOnBadRequest = false);
builder.WebHost.ConfigureKestrel(options => { options.Limits.MaxRequestBodySize = 1_048_576; options.AddServerHeader = false; });
var trisendBase = (builder.Configuration["TriSend:BaseUrl"] ?? "").TrimEnd('/');
var provider = builder.Configuration["Storage:Provider"] ?? "Cosmos";
if (provider is not ("Json" or "Cosmos" or "UnifiedJson")) throw new InvalidOperationException("Storage:Provider must be Json, UnifiedJson or Cosmos.");
var useJson = provider != "Cosmos";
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
    policy.WithOrigins(allowedOrigins).WithHeaders("Authorization", "Content-Type").WithMethods("GET", "PUT").WithExposedHeaders(RequestMonitoring.HeaderName)));
builder.Services.AddHttpClient("trisend", client => client.Timeout = TimeSpan.FromSeconds(8))
    .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false });
if (!useJson) builder.Services.AddSingleton(_ => new CosmosClient(cosmosEndpoint!, cosmosKey!, new CosmosClientOptions
{
    RequestTimeout = TimeSpan.FromSeconds(8),
    MaxRetryAttemptsOnRateLimitedRequests = 3,
    MaxRetryWaitTimeOnRateLimitedRequests = TimeSpan.FromSeconds(5),
    Serializer = new SystemTextJsonCosmosSerializer()
}));

if (!useJson) builder.Services.AddSingleton<ICosmosAccountGateway>(services =>
    new CosmosAccountGateway(services.GetRequiredService<CosmosClient>().GetContainer(databaseId, containerId)));

var app = builder.Build();
// Register before redirect/CORS/endpoint binding so every response carries a server-generated ID.
app.Use((HttpContext context, RequestDelegate next) => RequestMonitoring.InvokeAsync(context, next, app.Logger));
app.UseHttpsRedirection();
app.Use(async (context, next) =>
{
    RequestMonitoring.WriteSecurityHeaders(context);
    await next();
});
app.UseCors("frontend");

UnifiedAccountStore? unifiedStore = null;
JsonUserDataStore? jsonStore = null;
JsonUserDataStore? alertStore = null;
string? alertHistoryDirectory = null;
CosmosUserDataStore? cosmosStore = null;
if (useJson)
{
    var storagePath = builder.Configuration["Storage:JsonDirectory"]
        ?? throw new InvalidOperationException("Storage:JsonDirectory is required.");
    storagePath = PrivateStoragePolicy.Validate(storagePath, app.Environment.ContentRootPath, app.Environment.WebRootPath);
    if (provider == "UnifiedJson") unifiedStore = new UnifiedAccountStore(storagePath);
    else
    {
        jsonStore = new JsonUserDataStore(storagePath);
        alertStore = new JsonUserDataStore(Path.Combine(storagePath, "alert-preferences"));
        alertHistoryDirectory = Path.Combine(storagePath, "alert-history");
    }
}
else
{
    cosmosStore = new CosmosUserDataStore(app.Services.GetRequiredService<ICosmosAccountGateway>());
    await cosmosStore.ProbeAsync(CancellationToken.None);
}

app.MapGet("/health", () => Results.Ok(new { status = "healthy" }));
app.MapGet("/health/ready", async (HttpContext context, IHttpClientFactory clients) =>
{
    context.Response.Headers["Cache-Control"] = "no-store";
    var storageProbe = ApiSecurityPolicy.CheckReadyAsync(async ct =>
    {
        if (unifiedStore is not null) await unifiedStore.ProbeAsync(ct);
        else if (jsonStore is not null)
        {
            await jsonStore.ProbeAsync(ct);
            await alertStore!.ProbeAsync(ct);
        }
        else
        {
            await cosmosStore!.ProbeAsync(ct);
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
    if (!allReady)
        app.Logger.LogWarning(new EventId(7702, "DependencyReadiness"),
            "Readiness unavailable {CorrelationId} storage {StorageReady} trisend {TriSendReady}",
            context.TraceIdentifier, ready, authReady);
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
        var saved = unifiedStore is not null
            ? await unifiedStore.ReadAsync(user.Value.UserId, context.RequestAborted)
            : jsonStore is not null
            ? await jsonStore.ReadAsync(user.Value.UserId, context.RequestAborted)
            : await cosmosStore!.ReadAsync(user.Value.UserId, context.RequestAborted);
        if (saved is not null) return Results.Ok(saved);
        var initial = NewUserData(user.Value.UserId, user.Value.Email);
        initial["revision"] = "new";
        return Results.Ok(initial);
    }
    catch (Exception ex) when (ex is CosmosException or IOException or InvalidDataException or UnauthorizedAccessException or JsonException or InvalidOperationException)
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
        var saved = unifiedStore is not null
            ? await unifiedStore.SaveAsync(user.Value.UserId, document, revision, context.RequestAborted)
            : jsonStore is not null
            ? await jsonStore.SaveAsync(user.Value.UserId, document, revision, context.RequestAborted)
            : await cosmosStore!.SaveAsync(user.Value.UserId, document, revision, context.RequestAborted);
        return Results.Ok(saved);
    }
    catch (UserDataConflictException)
    {
        return Results.Conflict(new { message = "Cloud data changed. Retry synchronization." });
    }
    catch (CosmosException ex) when (ex.StatusCode is System.Net.HttpStatusCode.PreconditionFailed or System.Net.HttpStatusCode.Conflict or System.Net.HttpStatusCode.NotFound)
    {
        return Results.Conflict(new { message = "Cloud data changed. Retry synchronization." });
    }
    catch (Exception ex) when (ex is CosmosException or IOException or InvalidDataException or UnauthorizedAccessException or JsonException or InvalidOperationException)
    {
        return Results.Problem("Could not save user data. Please retry.", statusCode: 503);
    }
});

app.MapGet("/api/me/backup", async (HttpContext context, IHttpClientFactory clients) =>
{
    context.Response.Headers["Cache-Control"] = "no-store";
    var user = await BullionIqIdentityResolver.ResolveAsync(context, clients, trisendBase);
    if (user is null) return Results.Unauthorized();
    try
    {
        var backup = unifiedStore is not null
            ? await unifiedStore.PreviewBackupAsync(user.Value.UserId, context.RequestAborted)
            : jsonStore is not null
            ? await jsonStore.PreviewBackupAsync(user.Value.UserId, context.RequestAborted)
            : await cosmosStore!.PreviewBackupAsync(user.Value.UserId, context.RequestAborted);
        return backup is null ? Results.NotFound() : Results.Ok(backup);
    }
    catch (Exception ex) when (ex is CosmosException or IOException or InvalidDataException or UnauthorizedAccessException or JsonException or InvalidOperationException)
    {
        return Results.Problem("Backup is unavailable or invalid.", statusCode: 503);
    }
});

app.MapPut("/api/me/backup", async (HttpContext context, JsonObject payload, IHttpClientFactory clients) =>
{
    context.Response.Headers["Cache-Control"] = "no-store";
    var user = await BullionIqIdentityResolver.ResolveAsync(context, clients, trisendBase);
    if (user is null) return Results.Unauthorized();
    if (payload["revision"] is not JsonValue currentValue || !currentValue.TryGetValue<string>(out var current) ||
        string.IsNullOrWhiteSpace(current) ||
        payload["backupRevision"] is not JsonValue backupValue || !backupValue.TryGetValue<string>(out var backup) ||
        string.IsNullOrWhiteSpace(backup))
        return Results.BadRequest(new { message = "Current and previewed backup revisions are required." });
    try
    {
        var restored = unifiedStore is not null
            ? await unifiedStore.RestoreBackupAsync(user.Value.UserId, current, backup, context.RequestAborted)
            : jsonStore is not null
            ? await jsonStore.RestoreBackupAsync(user.Value.UserId, current, backup, context.RequestAborted)
            : await cosmosStore!.RestoreBackupAsync(user.Value.UserId, user.Value.Email, current, backup, context.RequestAborted);
        return Results.Ok(restored);
    }
    catch (UserDataConflictException)
    {
        return Results.Conflict(new { message = "Account or backup changed. Preview again." });
    }
    catch (FileNotFoundException) { return Results.NotFound(); }
    catch (Exception ex) when (ex is CosmosException or IOException or InvalidDataException or UnauthorizedAccessException or JsonException or InvalidOperationException)
    {
        return Results.Problem("Backup restoration is unavailable.", statusCode: 503);
    }
});

app.MapGet("/api/me/alerts/preferences", async (HttpContext context, IHttpClientFactory clients) =>
{
    context.Response.Headers["Cache-Control"] = "no-store";
    var user = await BullionIqIdentityResolver.ResolveDeliveryIdentityAsync(context, clients, trisendBase);
    if (user is null) return Results.Unauthorized();
    try
    {
        var saved = unifiedStore is not null
            ? await unifiedStore.ReadPreferencesAsync(user.Value.UserId, context.RequestAborted)
            : alertStore is not null
            ? await alertStore.ReadAsync(user.Value.UserId, context.RequestAborted)
            : await cosmosStore!.ReadPreferencesAsync(user.Value.UserId, context.RequestAborted);
        if (saved is null) return Results.Ok(new { revision = "new", preferences = AlertPreferences.Defaults(), emailDeliveryAvailable = user.Value.VerifiedDeliveryEmail is not null });
        return Results.Ok(new { revision = saved["revision"], preferences = saved["preferences"], emailDeliveryAvailable = user.Value.VerifiedDeliveryEmail is not null });
    }
    catch (Exception ex) when (ex is CosmosException or IOException or InvalidDataException or UnauthorizedAccessException or JsonException or InvalidOperationException)
    {
        return Results.Problem("Alert preferences unavailable.", statusCode: 503);
    }
});

app.MapPut("/api/me/alerts/preferences", async (HttpContext context, JsonObject payload, IHttpClientFactory clients) =>
{
    context.Response.Headers["Cache-Control"] = "no-store";
    var user = await BullionIqIdentityResolver.ResolveDeliveryIdentityAsync(context, clients, trisendBase);
    if (user is null) return Results.Unauthorized();
    if (!AlertPreferences.TryNormalize(payload["preferences"], out var preferences))
        return Results.BadRequest(new { message = "Provide valid opt-in preferences and dip thresholds above zero and at most 100." });
    if (payload["revision"] is not JsonValue value || !value.TryGetValue<string>(out var revision) || string.IsNullOrWhiteSpace(revision))
        return Results.StatusCode(428);
    var emailDelivery = preferences["emailDelivery"]!.GetValue<bool>();
    if (emailDelivery && user.Value.VerifiedDeliveryEmail is null)
        return Results.BadRequest(new { message = "Email delivery requires a verified TriSend email address." });
    try
    {
        var recipient = emailDelivery ? user.Value.VerifiedDeliveryEmail : null;
        var saved = unifiedStore is not null
            ? await unifiedStore.SavePreferencesAsync(user.Value.UserId, preferences, recipient, revision, context.RequestAborted)
            : alertStore is not null
            ? await alertStore.SaveAsync(user.Value.UserId, new JsonObject
            {
                ["preferences"] = preferences,
                ["verifiedDeliveryEmail"] = recipient
            }, revision, context.RequestAborted)
            : await cosmosStore!.SavePreferencesAsync(user.Value.UserId, preferences, recipient, revision, context.RequestAborted);
        return Results.Ok(new { revision = saved["revision"], preferences = saved["preferences"], emailDeliveryAvailable = user.Value.VerifiedDeliveryEmail is not null });
    }
    catch (UserDataConflictException) { return Results.Conflict(new { message = "Alert preferences changed. Reload before saving." }); }
    catch (Exception ex) when (ex is CosmosException or IOException or InvalidDataException or UnauthorizedAccessException or JsonException or InvalidOperationException)
    {
        return Results.Problem("Alert preferences unavailable.", statusCode: 503);
    }
});

app.MapGet("/api/me/alerts/history", async (HttpContext context, IHttpClientFactory clients) =>
{
    context.Response.Headers["Cache-Control"] = "no-store";
    var user = await BullionIqIdentityResolver.ResolveAsync(context, clients, trisendBase);
    if (user is null) return Results.Unauthorized();
    try
    {
        var history = unifiedStore is not null
            ? await unifiedStore.ReadHistoryAsync(user.Value.UserId, context.RequestAborted)
            : alertHistoryDirectory is not null
            ? await AlertPreferences.ReadHistoryAsync(alertHistoryDirectory, user.Value.UserId, context.RequestAborted)
            : await cosmosStore!.ReadHistoryAsync(user.Value.UserId, context.RequestAborted);
        return Results.Ok(history);
    }
    catch (Exception ex) when (ex is CosmosException or IOException or InvalidDataException or UnauthorizedAccessException or JsonException or InvalidOperationException)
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

sealed class SystemTextJsonCosmosSerializer : CosmosSerializer
{
    private static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web);

    public override T FromStream<T>(Stream stream)
    {
        if (typeof(Stream).IsAssignableFrom(typeof(T))) return (T)(object)stream;
        using (stream) return JsonSerializer.Deserialize<T>(stream, Options)!;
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
