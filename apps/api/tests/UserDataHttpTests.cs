using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace BullionIQ.Api.Tests;

[Collection("Startup configuration")]
public sealed class UserDataHttpTests
{
    private sealed class IdentityHandler : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            if (request.RequestUri?.AbsolutePath == "/health")
                return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK));
            var token = request.Headers.Authorization?.Parameter;
            if (token == "synthetic-fault") throw new InvalidOperationException("private-provider-detail@example.test");
            if (request.RequestUri?.AbsolutePath != "/auth/me" || token is not ("alice" or "bob"))
                return Task.FromResult(new HttpResponseMessage(HttpStatusCode.Unauthorized));
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = JsonContent.Create(new { userId = token, email = token + "@example.test", appId = "bullioniq", role = "BullionIQ" })
            });
        }
    }

    private sealed class Factory(string directory, string provider) : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Development");
            builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Storage:Provider"] = provider,
                ["Storage:JsonDirectory"] = directory,
                ["TriSend:BaseUrl"] = "https://identity.example.test",
                ["Cors:AllowedOrigins:0"] = "https://app.example.test"
            }));
            builder.ConfigureServices(services => services.AddHttpClient("trisend")
                .ConfigurePrimaryHttpMessageHandler(() => new IdentityHandler()));
        }
    }

    private const string Data = "/api/me/data";
    private const string Backup = "/api/me/backup";
    private static JsonObject Payload(string? revision, string name = "Alice", int count = 1)
    {
        var purchases = new JsonArray();
        for (var i = 0; i < count; i++)
            purchases.Add(new JsonObject
            {
                ["id"] = "p" + i, ["metal"] = i % 2 == 0 ? "gold" : "silver",
                ["date"] = "2026-12-01", ["weightGrams"] = 1.125m, ["totalPaid"] = 12500m
            });
        return new JsonObject
        {
            ["revision"] = revision, ["id"] = "bob", ["userId"] = "bob", ["email"] = "spoof@example.test",
            ["profile"] = new JsonObject { ["name"] = name, ["dob"] = "1996-12-04" },
            ["targets"] = new JsonObject { ["gold"] = 2, ["silver"] = 200 },
            ["purchases"] = purchases
        };
    }

    private static async Task<JsonObject> Read(HttpClient client, string path = Data)
        => (await client.GetFromJsonAsync<JsonObject>(path))!;
    private static string Revision(JsonObject value) => value["revision"]!.GetValue<string>();
    private static async Task<JsonObject> Put(HttpClient client, JsonObject payload, string path = Data)
    {
        using var response = await client.PutAsJsonAsync(path, payload);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore == true);
        return (await response.Content.ReadFromJsonAsync<JsonObject>())!;
    }
    private static async Task Expect(HttpResponseMessage response, HttpStatusCode code)
    {
        using (response)
        {
            Assert.Equal(code, response.StatusCode);
            Assert.True(response.Headers.CacheControl?.NoStore == true);
            await response.Content.ReadAsStringAsync();
        }
    }

    private static async Task Run(Func<HttpClient, string, Task> test, string provider = "UnifiedJson", bool retiredSettings = false)
    {
        var directory = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N"));
        var settings = new Dictionary<string, string>
        {
            ["Storage__Provider"] = provider, ["Storage__JsonDirectory"] = directory,
            ["TriSend__BaseUrl"] = "https://identity.example.test",
            ["Cors__AllowedOrigins__0"] = "https://app.example.test"
        };
        if (retiredSettings) settings["Cosmos__Key"] = "synthetic-retired-setting";
        var previous = settings.Keys.ToDictionary(key => key, Environment.GetEnvironmentVariable);
        try
        {
            foreach (var pair in settings) Environment.SetEnvironmentVariable(pair.Key, pair.Value);
            if (provider == "UnifiedJson")
            {
                if (!OperatingSystem.IsLinux()) throw new PlatformNotSupportedException();
                Directory.CreateDirectory(directory, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
                var marker = Path.Combine(directory, UnifiedAccountStore.Marker);
                await File.WriteAllTextAsync(marker, UnifiedAccountStore.Format);
                File.SetUnixFileMode(marker, UnixFileMode.UserRead | UnixFileMode.UserWrite);
            }
            using var factory = new Factory(directory, provider);
            using var client = factory.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost"), AllowAutoRedirect = false });
            await test(client, directory);
        }
        finally
        {
            foreach (var pair in previous) Environment.SetEnvironmentVariable(pair.Key, pair.Value);
            if (Directory.Exists(directory)) Directory.Delete(directory, true);
        }
    }

    [Theory]
    [InlineData("/health", HttpStatusCode.OK)]
    [InlineData("/api/me/data", HttpStatusCode.Unauthorized)]
    [InlineData("/api/unknown", HttpStatusCode.NotFound)]
    public Task Security_headers_cover_success_and_error_responses(string path, HttpStatusCode status) => Run(async (client, _) =>
    {
        using var response = await client.GetAsync(path);
        Assert.Equal(status, response.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore == true);
        Assert.Equal("DENY", Assert.Single(response.Headers.GetValues("X-Frame-Options")));
        Assert.Equal("nosniff", Assert.Single(response.Headers.GetValues("X-Content-Type-Options")));
        Assert.Equal("no-referrer", Assert.Single(response.Headers.GetValues("Referrer-Policy")));
        Assert.Contains("frame-ancestors 'none'", Assert.Single(response.Headers.GetValues("Content-Security-Policy")));
        Assert.Contains("max-age=31536000", Assert.Single(response.Headers.GetValues("Strict-Transport-Security")));
    });

    [Theory]
    [InlineData("https://app.example.test", true)]
    [InlineData("https://app.example.test.evil.test", false)]
    [InlineData("null", false)]
    public Task Cors_preflight_only_allows_configured_origin(string origin, bool allowed) => Run(async (client, _) =>
    {
        using var request = new HttpRequestMessage(HttpMethod.Options, Data);
        request.Headers.TryAddWithoutValidation("Origin", origin);
        request.Headers.Add("Access-Control-Request-Method", "PUT");
        request.Headers.Add("Access-Control-Request-Headers", "authorization,content-type");
        using var response = await client.SendAsync(request);
        Assert.Equal(allowed, response.Headers.TryGetValues("Access-Control-Allow-Origin", out var values));
        if (allowed) Assert.Equal(origin, Assert.Single(values!));
        Assert.False(response.Headers.Contains("Access-Control-Allow-Credentials"));
    });

    [Fact]
    public Task Correlation_id_is_unique_server_generated_and_exposed_for_allowed_origin() => Run(async (client, _) =>
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, "/health?token=private-query");
        request.Headers.Add("Origin", "https://app.example.test");
        request.Headers.Add(RequestMonitoring.HeaderName, "attacker-supplied");
        using var first = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        var id = Assert.Single(first.Headers.GetValues(RequestMonitoring.HeaderName));
        Assert.True(Guid.TryParseExact(id, "N", out var parsedId));
        Assert.NotEqual(Guid.Empty, parsedId);
        Assert.Contains(RequestMonitoring.HeaderName, string.Join(",", first.Headers.GetValues("Access-Control-Expose-Headers")), StringComparison.OrdinalIgnoreCase);
        using var second = await client.GetAsync("/api/nonexistent");
        Assert.Equal(HttpStatusCode.NotFound, second.StatusCode);
        Assert.NotEqual(id, Assert.Single(second.Headers.GetValues(RequestMonitoring.HeaderName)));
    });

    [Fact]
    public Task Unexpected_provider_exception_returns_sanitized_correlated_500() => Run(async (client, _) =>
    {
        client.DefaultRequestHeaders.Authorization = new("Bearer", "synthetic-fault");
        using var response = await client.GetAsync(Data);
        Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore == true);
        var raw = await response.Content.ReadAsStringAsync();
        Assert.DoesNotContain("private-provider-detail", raw);
        var body = JsonNode.Parse(raw)!;
        Assert.Equal(Assert.Single(response.Headers.GetValues(RequestMonitoring.HeaderName)), body["correlationId"]!.GetValue<string>());
    });

    [Fact]
    public Task Readiness_checks_unified_root_without_exposing_path() => Run(async (client, directory) =>
    {
        using var healthy = await client.GetAsync("/health/ready");
        Assert.Equal(HttpStatusCode.OK, healthy.StatusCode);
        if (OperatingSystem.IsWindows()) return;
        var preferences = directory;
        var mode = File.GetUnixFileMode(preferences);
        try
        {
            File.SetUnixFileMode(preferences, mode | UnixFileMode.OtherRead);
            using var response = await client.GetAsync("/health/ready");
            Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
            var raw = await response.Content.ReadAsStringAsync();
            Assert.DoesNotContain(directory, raw);
            Assert.Equal("unavailable", JsonNode.Parse(raw)!["dependencies"]!["storage"]!.GetValue<string>());
        }
        finally { File.SetUnixFileMode(preferences, mode); }
    });

    [Fact]
    public Task Private_routes_reject_unauthenticated_requests_and_do_not_cache_errors() => Run(async (client, _) =>
    {
        await Expect(await client.GetAsync(Data), HttpStatusCode.Unauthorized);
        await Expect(await client.PutAsJsonAsync(Data, Payload("new")), HttpStatusCode.Unauthorized);
        await Expect(await client.GetAsync(Backup), HttpStatusCode.Unauthorized);
        await Expect(await client.PutAsJsonAsync(Backup, new { revision = "new", backupRevision = "x" }), HttpStatusCode.Unauthorized);
        client.DefaultRequestHeaders.Authorization = new("Bearer", "invalid");
        await Expect(await client.GetAsync(Data), HttpStatusCode.Unauthorized);
        client.DefaultRequestHeaders.Authorization = new("Bearer", "alice");
        using var badJson = new StringContent("{", Encoding.UTF8, "application/json");
        await Expect(await client.PutAsync(Data, badJson), HttpStatusCode.BadRequest);
    });

    [Fact]
    public Task Two_accounts_cannot_spoof_identity_and_purchase_lifecycle_is_revision_safe() => Run(async (client, _) =>
    {
        client.DefaultRequestHeaders.Authorization = new("Bearer", "alice");
        client.DefaultRequestHeaders.Add("X-User-Id", "bob");
        Assert.Equal("new", Revision(await Read(client)));
        var first = await Put(client, Payload("new", count: 2), Data + "?userId=bob");
        Assert.Equal("alice", first["userId"]!.GetValue<string>());
        Assert.Equal("alice@example.test", first["email"]!.GetValue<string>());
        Assert.Equal(2, first["purchases"]!.AsArray().Count);
        await Expect(await client.PutAsJsonAsync(Data, Payload("new")), HttpStatusCode.Conflict);
        var edit = Payload(Revision(first), "Updated", 2);
        edit["purchases"]![0]!["weightGrams"] = 2.250m;
        var updated = await Put(client, edit);
        Assert.Equal(2.250m, updated["purchases"]![0]!["weightGrams"]!.GetValue<decimal>());
        var deleted = await Put(client, Payload(Revision(updated), "Updated", 0));
        Assert.Empty(deleted["purchases"]!.AsArray());
        client.DefaultRequestHeaders.Authorization = new("Bearer", "bob");
        var other = await Read(client);
        Assert.Equal("new", Revision(other));
        Assert.Empty(other["purchases"]!.AsArray());
        await Expect(await client.PutAsJsonAsync(Data, Payload(Revision(deleted))), HttpStatusCode.Conflict);
        var bob = await Put(client, Payload("new", "Bob"));
        Assert.Equal("bob", bob["id"]!.GetValue<string>());
        client.DefaultRequestHeaders.Authorization = new("Bearer", "alice");
        var again = await Read(client);
        Assert.Equal("Updated", again["profile"]!["name"]!.GetValue<string>());
        Assert.Empty(again["purchases"]!.AsArray());
    });

    [Fact]
    public Task Unix_storage_permission_failure_returns_no_store_503_and_preserves_both_accounts() => Run(async (client, directory) =>
    {
        if (OperatingSystem.IsWindows()) return;
        client.DefaultRequestHeaders.Authorization = new("Bearer", "alice");
        var alice = await Put(client, Payload("new", "Alice"));
        client.DefaultRequestHeaders.Authorization = new("Bearer", "bob");
        var bob = await Put(client, Payload("new", "Bob"));
        var mode = File.GetUnixFileMode(directory);
        try
        {
            File.SetUnixFileMode(directory, mode | UnixFileMode.OtherRead);
            await Expect(await client.GetAsync(Data), HttpStatusCode.ServiceUnavailable);
            await Expect(await client.PutAsJsonAsync(Data, Payload(Revision(bob), "Unsafe")), HttpStatusCode.ServiceUnavailable);
            client.DefaultRequestHeaders.Authorization = new("Bearer", "alice");
            await Expect(await client.GetAsync(Data), HttpStatusCode.ServiceUnavailable);
        }
        finally { File.SetUnixFileMode(directory, mode); }
        Assert.Equal(Revision(alice), Revision(await Read(client)));
        client.DefaultRequestHeaders.Authorization = new("Bearer", "bob");
        Assert.Equal(Revision(bob), Revision(await Read(client)));
    });

    [Fact]
    public Task Invalid_payloads_never_change_saved_revision() => Run(async (client, _) =>
    {
        client.DefaultRequestHeaders.Authorization = new("Bearer", "alice");
        var saved = await Put(client, Payload("new"));
        var rev = Revision(saved);
        await Expect(await client.PutAsJsonAsync(Data, Payload(null)), (HttpStatusCode)428);
        var invalid = Payload(rev);
        invalid["targets"]!["gold"] = 100001;
        await Expect(await client.PutAsJsonAsync(Data, invalid), HttpStatusCode.BadRequest);
        invalid = Payload(rev);
        invalid["purchases"]![0]!["weightGrams"] = 0.0001m;
        await Expect(await client.PutAsJsonAsync(Data, invalid), HttpStatusCode.BadRequest);
        invalid = Payload(rev, count: 2);
        invalid["purchases"]![1]!["id"] = "p0";
        await Expect(await client.PutAsJsonAsync(Data, invalid), HttpStatusCode.BadRequest);
        Assert.Equal(rev, Revision(await Read(client)));
    });

    [Fact]
    public Task Backup_preview_restore_and_rollback_are_scoped_to_authenticated_account() => Run(async (client, _) =>
    {
        client.DefaultRequestHeaders.Authorization = new("Bearer", "alice");
        await Expect(await client.GetAsync(Backup), HttpStatusCode.NotFound);
        var first = await Put(client, Payload("new", "Original", 2));
        var second = await Put(client, Payload(Revision(first), "Changed", 0));
        var backup = await Read(client, Backup);
        Assert.Equal(Revision(first), Revision(backup));
        Assert.Equal(2, backup["purchases"]!.AsArray().Count);
        client.DefaultRequestHeaders.Authorization = new("Bearer", "bob");
        await Expect(await client.GetAsync(Backup), HttpStatusCode.NotFound);
        await Expect(await client.PutAsJsonAsync(Backup, new { revision = Revision(second), backupRevision = Revision(first) }), HttpStatusCode.Conflict);
        client.DefaultRequestHeaders.Authorization = new("Bearer", "alice");
        await Expect(await client.PutAsJsonAsync(Backup, new { revision = Revision(first), backupRevision = Revision(first) }), HttpStatusCode.Conflict);
        var restored = await Put(client, new JsonObject { ["revision"] = Revision(second), ["backupRevision"] = Revision(first) }, Backup);
        Assert.Equal("Original", restored["profile"]!["name"]!.GetValue<string>());
        Assert.Equal(2, restored["purchases"]!.AsArray().Count);
        Assert.NotEqual(Revision(second), Revision(restored));
        Assert.Equal(Revision(second), Revision(await Read(client, Backup)));
        Assert.Equal(Revision(restored), Revision(await Read(client)));
    });

    [Fact]
    public Task Unified_routes_keep_private_sections_in_one_file_and_return_only_public_contract() => Run(async (client, directory) =>
    {
        client.DefaultRequestHeaders.Authorization = new("Bearer", "alice");
        var first = await Put(client, Payload("new"));
        var prefs = await Read(client, "/api/me/alerts/preferences");
        prefs["preferences"]!["gold"]!["enabled"] = true;
        var saved = await Put(client, new JsonObject { ["revision"] = "new", ["preferences"] = prefs["preferences"]!.DeepClone() }, "/api/me/alerts/preferences");
        Assert.Null(saved["verifiedDeliveryEmail"]);
        var updated = await Put(client, Payload(Revision(first), "Updated", 0));
        Assert.Null(updated["preferences"]);
        Assert.Null(updated["claims"]);
        var file = Assert.Single(Directory.GetFiles(directory, "*.json"));
        var envelope = JsonNode.Parse(await File.ReadAllTextAsync(file))!.AsObject();
        Assert.Equal(Revision(updated), Revision(envelope["ledger"]!.AsObject()));
        Assert.Equal(Revision(saved), Revision(envelope["preferences"]!.AsObject()));
        Assert.Equal("alice", envelope["accountId"]!.GetValue<string>());
        Assert.Empty(Directory.GetFiles(directory, "*.backup"));
        Assert.Empty(Directory.GetFiles(directory, "*.lock"));
        Assert.Empty((await client.GetFromJsonAsync<JsonArray>("/api/me/alerts/history"))!);
    }, "UnifiedJson");

    [Theory]
    [InlineData("Json")]
    [InlineData("Cosmos")]
    [InlineData("unknown")]
    public async Task Retired_storage_providers_fail_closed_on_startup(string provider)
    {
        var reached = false;
        var error = await Assert.ThrowsAnyAsync<Exception>(() => Run((_, _) => { reached = true; return Task.CompletedTask; }, provider));
        Assert.Contains("Only UnifiedJson is supported", error.ToString());
        Assert.False(reached);
    }
    [Fact]
    public async Task Unified_configuration_with_retired_credentials_fails_closed_without_leaking_value()
    {
        var reached = false;
        var error = await Assert.ThrowsAnyAsync<Exception>(() => Run((_, _) => { reached = true; return Task.CompletedTask; }, retiredSettings: true));
        Assert.Contains("Remove retired storage settings", error.ToString());
        Assert.DoesNotContain("synthetic-retired-setting", error.ToString());
        Assert.False(reached);
    }
}
