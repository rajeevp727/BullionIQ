using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace BullionIQ.Api.Tests;

[Collection("Startup configuration")]
public sealed class AlertHttpTests
{
    private sealed class IdentityHandler : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var token = request.Headers.Authorization?.Parameter;
            if (token is not ("alice" or "bob"))
                return Task.FromResult(new HttpResponseMessage(HttpStatusCode.Unauthorized));
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = JsonContent.Create(new { userId = token, email = token + "@example.test", appId = "bullioniq", role = "BullionIQ" })
            });
        }
    }

    private sealed class Factory(string directory) : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Development");
            builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Storage:Provider"] = "UnifiedJson",
                ["Storage:JsonDirectory"] = directory,
                ["TriSend:BaseUrl"] = "https://identity.example.test",
                ["Cors:AllowedOrigins:0"] = "https://app.example.test"
            }));
            builder.ConfigureServices(services => services.AddHttpClient("trisend")
                .ConfigurePrimaryHttpMessageHandler(() => new IdentityHandler()));
        }
    }

    [Fact]
    public async Task Preferences_require_identity_and_enforce_revision_and_account_isolation()
    {
        var directory = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N"));
        // Minimal hosting reads configuration before deferred WebApplicationFactory callbacks.
        // Supply startup configuration in the test process only, restoring it afterwards.
        var settings = new Dictionary<string, string>
        {
            ["Storage__Provider"] = "UnifiedJson",
            ["Storage__JsonDirectory"] = directory,
            ["TriSend__BaseUrl"] = "https://identity.example.test",
            ["Cors__AllowedOrigins__0"] = "https://app.example.test"
        };
        var previous = settings.Keys.ToDictionary(key => key, Environment.GetEnvironmentVariable);
        try
        {
            foreach (var pair in settings) Environment.SetEnvironmentVariable(pair.Key, pair.Value);
            if (!OperatingSystem.IsLinux()) throw new PlatformNotSupportedException();
            Directory.CreateDirectory(directory, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
            var marker = Path.Combine(directory, UnifiedAccountStore.Marker);
            await File.WriteAllTextAsync(marker, UnifiedAccountStore.Format);
            File.SetUnixFileMode(marker, UnixFileMode.UserRead | UnixFileMode.UserWrite);
            using var factory = new Factory(directory);
            using var client = factory.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost"), AllowAutoRedirect = false });
            const string url = "/api/me/alerts/preferences";
            Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync(url)).StatusCode);
            client.DefaultRequestHeaders.Authorization = new("Bearer", "alice");
            var initial = await client.GetFromJsonAsync<JsonObject>(url);
            Assert.Equal("new", initial!["revision"]!.GetValue<string>());
            var preferences = initial["preferences"]!.DeepClone();
            preferences["gold"]!["enabled"] = true;
            preferences["gold"]!["dipPct"] = 0;
            Assert.Equal(HttpStatusCode.BadRequest, (await client.PutAsJsonAsync(url, new { revision = "new", preferences })).StatusCode);
            preferences["gold"]!["dipPct"] = 100;
            var saved = await client.PutAsJsonAsync(url, new { revision = "new", preferences });
            Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
            Assert.True(saved.Headers.CacheControl!.NoStore);
            Assert.Equal(HttpStatusCode.Conflict, (await client.PutAsJsonAsync(url, new { revision = "new", preferences })).StatusCode);
            client.DefaultRequestHeaders.Authorization = new("Bearer", "bob");
            var other = await client.GetFromJsonAsync<JsonObject>(url);
            Assert.Equal("new", other!["revision"]!.GetValue<string>());
            Assert.False(other["preferences"]!["gold"]!["enabled"]!.GetValue<bool>());
            Assert.Empty((await client.GetFromJsonAsync<JsonArray>("/api/me/alerts/history"))!);
            client.DefaultRequestHeaders.Authorization = new("Bearer", "alice");
            var restored = await client.GetFromJsonAsync<JsonObject>(url);
            Assert.True(restored!["preferences"]!["gold"]!["enabled"]!.GetValue<bool>());
        }
        finally
        {
            foreach (var pair in previous) Environment.SetEnvironmentVariable(pair.Key, pair.Value);
            if (Directory.Exists(directory)) Directory.Delete(directory, true);
        }
    }
}

[CollectionDefinition("Startup configuration", DisableParallelization = true)]
public sealed class StartupConfigurationCollection { }
