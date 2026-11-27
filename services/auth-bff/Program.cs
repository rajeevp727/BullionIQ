using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddHttpClient("trisend", client =>
{
    client.BaseAddress = new Uri(builder.Configuration["TriSend:BaseUrl"] ?? throw new InvalidOperationException("TriSend:BaseUrl is required."));
    client.Timeout = TimeSpan.FromSeconds(15);
});
var app = builder.Build();

var allowedOrigins = app.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
app.Use(async (context, next) =>
{
    var origin = context.Request.Headers.Origin.ToString();
    if (context.Request.Method is "POST" or "PUT" or "PATCH" or "DELETE")
    {
        if (string.IsNullOrWhiteSpace(origin) || !allowedOrigins.Contains(origin, StringComparer.Ordinal))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            await context.Response.WriteAsJsonAsync(new { code = "origin_not_allowed", message = "Request origin is not allowed." });
            return;
        }
    }
    if (!string.IsNullOrWhiteSpace(origin) && allowedOrigins.Contains(origin, StringComparer.Ordinal))
    {
        context.Response.Headers.AccessControlAllowOrigin = origin;
        context.Response.Headers.AccessControlAllowCredentials = "true";
        context.Response.Headers.AccessControlAllowMethods = "GET, POST, OPTIONS";
        context.Response.Headers.AccessControlAllowHeaders = "Content-Type";
        context.Response.Headers.Vary = "Origin";
    }
    if (context.Request.Method == "OPTIONS") { context.Response.StatusCode = 204; return; }
    await next();
});

const string accessCookie = "__Host-bullioniq_at";
const string refreshCookie = "__Host-bullioniq_rt";
var cookieOptions = new CookieOptions { HttpOnly = true, Secure = true, SameSite = SameSiteMode.None, Path = "/", IsEssential = true };

app.MapPost("/auth/email-otp/request", async Task<IResult> (OtpRequest input, IHttpClientFactory factory, IConfiguration config, CancellationToken ct) =>
{
    if (string.IsNullOrWhiteSpace(input.Email) || input.Email.Length > 254)
        return Results.BadRequest(new { code = "invalid_email", message = "Enter a valid email address." });
    var client = factory.CreateClient("trisend");
    var response = await client.PostAsJsonAsync("/auth/email-otp/request", new { email = input.Email.Trim(), appId = config["TriSend:AppId"] ?? "bullioniq" }, ct);
    var body = await response.Content.ReadAsStringAsync(ct);
    return Results.Content(body, "application/json", statusCode: (int)response.StatusCode);
});

app.MapPost("/auth/email-otp/verify", async Task<IResult> (OtpVerify input, HttpContext context, IHttpClientFactory factory, IConfiguration config, CancellationToken ct) =>
{
    if (string.IsNullOrWhiteSpace(input.Email) || input.Email.Length > 254 || input.Otp is null || input.Otp.Length != 6 || !input.Otp.All(char.IsDigit))
        return Results.BadRequest(new { code = "invalid_otp", message = "Enter the six-digit verification code." });

    var client = factory.CreateClient("trisend");
    var verify = await client.PostAsJsonAsync("/auth/email-otp/verify", new { email = input.Email.Trim(), appId = config["TriSend:AppId"] ?? "bullioniq", otp = input.Otp }, ct);
    if (!verify.IsSuccessStatusCode)
        return Results.Content(await verify.Content.ReadAsStringAsync(ct), "application/json", statusCode: (int)verify.StatusCode);

    using var verifyJson = JsonDocument.Parse(await verify.Content.ReadAsStringAsync(ct));
    var authCode = verifyJson.RootElement.GetProperty("authCode").GetString();
    if (string.IsNullOrWhiteSpace(authCode)) return Results.Problem("TriSend did not return an authentication code.", statusCode: 502);

    var exchange = await client.PostAsJsonAsync("/auth/exchange", new { code = authCode, replaceOldest = false }, ct);
    if (!exchange.IsSuccessStatusCode)
        return Results.Content(await exchange.Content.ReadAsStringAsync(ct), "application/json", statusCode: (int)exchange.StatusCode);

    using var session = JsonDocument.Parse(await exchange.Content.ReadAsStringAsync(ct));
    var root = session.RootElement;
    var accessToken = root.GetProperty("accessToken").GetString();
    var refreshToken = root.GetProperty("refreshToken").GetString();
    if (string.IsNullOrWhiteSpace(accessToken) || string.IsNullOrWhiteSpace(refreshToken))
        return Results.Problem("TriSend returned an incomplete session.", statusCode: 502);

    var access = cookieOptions; access.Expires = DateTimeOffset.UtcNow.AddMinutes(15);
    var refresh = cookieOptions; refresh.Expires = DateTimeOffset.UtcNow.AddDays(30);
    context.Response.Cookies.Append(accessCookie, accessToken, access);
    context.Response.Cookies.Append(refreshCookie, refreshToken, refresh);
    return Results.Ok(new { user = root.TryGetProperty("user", out var user) ? user : default, expiresInSeconds = 900 });
});

app.MapGet("/auth/me", async Task<IResult> (HttpContext context, IHttpClientFactory factory, CancellationToken ct) =>
{
    if (!context.Request.Cookies.TryGetValue(accessCookie, out var token)) return Results.Unauthorized();
    var client = factory.CreateClient("trisend");
    using var request = new HttpRequestMessage(HttpMethod.Get, "/auth/me");
    request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
    var response = await client.SendAsync(request, ct);
    return Results.Content(await response.Content.ReadAsStringAsync(ct), "application/json", statusCode: (int)response.StatusCode);
});

app.MapPost("/auth/refresh", async Task<IResult> (HttpContext context, IHttpClientFactory factory, CancellationToken ct) =>
{
    if (!context.Request.Cookies.TryGetValue(refreshCookie, out var refreshToken)) return Results.Unauthorized();
    var client = factory.CreateClient("trisend");
    var response = await client.PostAsJsonAsync("/auth/refresh", new { refreshToken }, ct);
    if (!response.IsSuccessStatusCode) { ClearCookies(context); return Results.Content(await response.Content.ReadAsStringAsync(ct), "application/json", statusCode: (int)response.StatusCode); }
    using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
    var root = json.RootElement;
    var access = cookieOptions; access.Expires = DateTimeOffset.UtcNow.AddMinutes(15);
    var refresh = cookieOptions; refresh.Expires = DateTimeOffset.UtcNow.AddDays(30);
    context.Response.Cookies.Append(accessCookie, root.GetProperty("accessToken").GetString()!, access);
    context.Response.Cookies.Append(refreshCookie, root.GetProperty("refreshToken").GetString()!, refresh);
    return Results.Ok(new { user = root.TryGetProperty("user", out var user) ? user : default, expiresInSeconds = 900 });
});

app.MapPost("/auth/logout", async Task<IResult> (HttpContext context, IHttpClientFactory factory, CancellationToken ct) =>
{
    if (context.Request.Cookies.TryGetValue(accessCookie, out var token))
    {
        var client = factory.CreateClient("trisend");
        using var request = new HttpRequestMessage(HttpMethod.Post, "/auth/logout");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        await client.SendAsync(request, ct);
    }
    ClearCookies(context);
    return Results.Ok(new { message = "Logged out." });
});

app.MapGet("/health", () => Results.Ok(new { status = "healthy", service = "bullioniq-auth-bff" }));
app.Run();

static void ClearCookies(HttpContext context)
{
    context.Response.Cookies.Delete("__Host-bullioniq_at", new CookieOptions { Secure = true, SameSite = SameSiteMode.None, Path = "/" });
    context.Response.Cookies.Delete("__Host-bullioniq_rt", new CookieOptions { Secure = true, SameSite = SameSiteMode.None, Path = "/" });
}
record OtpRequest(string Email);
record OtpVerify(string Email, string Otp);
