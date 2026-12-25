using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace BullionIQ.Api.Tests;

public sealed class MemoryCosmosGateway : ICosmosAccountGateway
{
    private readonly Dictionary<(string User, string Id), CosmosStoredDocument> docs = new();
    private readonly object gate = new();
    private int revision;
    public bool RejectNextBatch { get; set; }
    public bool Unavailable { get; set; }
    private void Check() { if (Unavailable) throw new IOException("synthetic storage failure"); }
    private static CosmosStoredDocument Copy(CosmosStoredDocument document) => new((JsonObject)document.Body.DeepClone(), document.Revision);
    private CosmosStoredDocument Put(string user, string id, JsonObject document)
    {
        Assert.Equal(user, document["userId"]!.GetValue<string>());
        Assert.Equal(id, document["id"]!.GetValue<string>());
        var stored = new CosmosStoredDocument((JsonObject)document.DeepClone(), "etag-" + ++revision);
        docs[(user,id)] = stored;
        return Copy(stored);
    }
    public Task ProbeAsync(CancellationToken ct) { Check(); return Task.CompletedTask; }
    public Task<CosmosStoredDocument?> ReadAsync(string userId, string id, CancellationToken ct)
    {
        lock (gate) { Check(); return Task.FromResult(docs.TryGetValue((userId,id), out var val) ? Copy(val) : null); }
    }
    public Task<CosmosStoredDocument> CreateAsync(string userId, JsonObject body, CancellationToken ct)
    {
        lock (gate)
        {
            Check(); var id = body["id"]!.GetValue<string>();
            if (docs.ContainsKey((userId,id))) throw new UserDataConflictException();
            return Task.FromResult(Put(userId,id,body));
        }
    }
    public Task<CosmosStoredDocument> ReplaceAsync(string userId, string id, JsonObject body, string expected, CancellationToken ct)
    {
        lock (gate)
        {
            Check();
            if (!docs.TryGetValue((userId,id), out var old) || old.Revision != expected) throw new UserDataConflictException();
            return Task.FromResult(Put(userId,id,body));
        }
    }
    public Task<CosmosStoredDocument> ReplaceWithBackupAsync(string userId, JsonObject ledger, string expected,
        JsonObject backup, string? expectedBackupRevision, CancellationToken ct)
    {
        lock (gate)
        {
            Check();
            var backupId = backup["id"]!.GetValue<string>();
            if (RejectNextBatch) { RejectNextBatch = false; throw new UserDataConflictException(); }
            if (!docs.TryGetValue((userId,userId), out var current) || current.Revision != expected ||
                (docs.TryGetValue((userId,backupId), out var prior) ? prior.Revision : null) != expectedBackupRevision)
                throw new UserDataConflictException();
            var saved = Put(userId,userId,ledger);
            Put(userId,backupId,backup);
            return Task.FromResult(saved);
        }
    }
    public void Inject(string user, string id, JsonObject doc)
    {
        lock (gate) docs[(user,id)] = new((JsonObject)doc.DeepClone(), "etag-" + ++revision);
    }
    public void Remove(string user, string id) { lock(gate) docs.Remove((user,id)); }
}

public sealed class CosmosParityTests
{
    internal static JsonObject Ledger(string id, string name) => new()
    {
        ["id"] = id, ["userId"] = id, ["email"] = id + "@example.test",
        ["profile"] = new JsonObject { ["name"] = name, ["dob"] = null },
        ["targets"] = new JsonObject { ["gold"] = 2, ["silver"] = 200 },
        ["purchases"] = new JsonArray(), ["schemaVersion"] = 1, ["updatedAt"] = "2026-12-25T00:00:00Z"
    };
    private static string Rev(JsonObject body) => body["revision"]!.GetValue<string>();
    private static string Name(JsonObject body) => body["profile"]!["name"]!.GetValue<string>();

    [Fact]
    public async Task Legacy_ledger_stays_readable_and_previous_version_is_created_on_first_edit()
    {
        var db = new MemoryCosmosGateway(); var store = new CosmosUserDataStore(db);
        var legacy = Ledger("alice", "Legacy");
        legacy["_rid"] = "internal-rid"; legacy["_etag"] = "internal"; legacy["unexpected"] = "private";
        db.Inject("alice","alice",legacy);
        var before = (await store.ReadAsync("alice",default))!;
        Assert.Equal("Legacy", Name(before));
        Assert.False(before.ContainsKey("_etag")); Assert.False(before.ContainsKey("unexpected"));
        Assert.Null(await store.PreviewBackupAsync("alice",default));
        var changed = await store.SaveAsync("alice",Ledger("alice","Updated"),Rev(before),default);
        Assert.Equal("Updated",Name(changed));
        Assert.NotEqual(Rev(before),Rev(changed));
        Assert.Equal("Legacy",Name((await store.PreviewBackupAsync("alice",default))!));
    }

    [Fact]
    public async Task Restore_requires_both_previewed_revisions_and_is_reversible()
    {
        var db = new MemoryCosmosGateway(); var store = new CosmosUserDataStore(db);
        var one = await store.SaveAsync("alice",Ledger("alice","One"),"new",default);
        var two = await store.SaveAsync("alice",Ledger("alice","Two"),Rev(one),default);
        var backup = (await store.PreviewBackupAsync("alice",default))!;
        await Assert.ThrowsAsync<UserDataConflictException>(()=>store.RestoreBackupAsync("alice","new@example.test",Rev(one),Rev(backup),default));
        await Assert.ThrowsAsync<UserDataConflictException>(()=>store.RestoreBackupAsync("alice","new@example.test",Rev(two),"stale",default));
        var restored = await store.RestoreBackupAsync("alice","new@example.test",Rev(two),Rev(backup),default);
        Assert.Equal("One",Name(restored)); Assert.Equal("new@example.test",restored["email"]!.GetValue<string>());
        Assert.NotEqual(Rev(two),Rev(restored));
        Assert.Equal("Two",Name((await store.PreviewBackupAsync("alice",default))!));
    }

    [Fact]
    public async Task Rejected_transaction_leaves_current_and_previous_version_unchanged()
    {
        var db = new MemoryCosmosGateway(); var store = new CosmosUserDataStore(db);
        var one = await store.SaveAsync("alice",Ledger("alice","One"),"new",default);
        var two = await store.SaveAsync("alice",Ledger("alice","Two"),Rev(one),default);
        var backup = (await store.PreviewBackupAsync("alice",default))!;
        db.RejectNextBatch = true;
        await Assert.ThrowsAsync<UserDataConflictException>(() => store.SaveAsync("alice",Ledger("alice","Three"),Rev(two),default));
        Assert.Equal(Rev(two), Rev((await store.ReadAsync("alice",default))!));
        Assert.Equal(Rev(backup), Rev((await store.PreviewBackupAsync("alice",default))!));
        db.RejectNextBatch = true;
        await Assert.ThrowsAsync<UserDataConflictException>(()=> store.RestoreBackupAsync("alice","alice@example.test",Rev(two),Rev(backup),default));
        Assert.Equal("Two",Name((await store.ReadAsync("alice",default))!));
        Assert.Equal("One",Name((await store.PreviewBackupAsync("alice",default))!));
    }

    [Fact]
    public async Task Oversized_atomic_pair_is_rejected_without_replacing_current_or_backup()
    {
        var db = new MemoryCosmosGateway(); var store = new CosmosUserDataStore(db);
        var large = Ledger("alice", new string('a', 950_000));
        var first = await store.SaveAsync("alice",large,"new",default);
        await Assert.ThrowsAsync<InvalidDataException>(()=>store.SaveAsync("alice",large,Rev(first),default));
        Assert.Equal(Rev(first),Rev((await store.ReadAsync("alice",default))!));
        Assert.Null(await store.PreviewBackupAsync("alice",default));
    }

    [Fact]
    public async Task Auxiliary_documents_do_not_collide_with_ledger_or_other_accounts()
    {
        var db = new MemoryCosmosGateway(); var store = new CosmosUserDataStore(db);
        var user = "__bullioniq-v1-alert-preferences";
        var ledger = await store.SaveAsync(user,Ledger(user,"Collision"),"new",default);
        var p = AlertPreferences.Defaults(); p["gold"]!["enabled"] = true;
        var saved = await store.SavePreferencesAsync(user,p,null,"new",default);
        Assert.True(saved["preferences"]!["gold"]!["enabled"]!.GetValue<bool>());
        Assert.Equal(Rev(ledger),Rev((await store.ReadAsync(user,default))!));
        Assert.Null(await store.ReadPreferencesAsync("bob",default));
        Assert.Null(await store.PreviewBackupAsync("bob",default));
        Assert.Empty(await store.ReadHistoryAsync("bob",default));
        Assert.Equal(user+"-aux",CosmosAccountDocuments.AuxiliaryId(user,CosmosAccountDocuments.Preferences));
    }

    [Fact]
    public async Task Preferences_enforce_revision_and_keep_delivery_binding_private()
    {
        var db = new MemoryCosmosGateway(); var store = new CosmosUserDataStore(db);
        var p = AlertPreferences.Defaults(); p["emailDelivery"] = true;
        var saved = await store.SavePreferencesAsync("alice",p,"verified@example.test","new",default);
        Assert.DoesNotContain("verified@example.test",saved.ToJsonString());
        var id = CosmosAccountDocuments.AuxiliaryId("alice",CosmosAccountDocuments.Preferences);
        Assert.Equal("verified@example.test",(await db.ReadAsync("alice",id,default))!.Body["verifiedDeliveryEmail"]!.GetValue<string>());
        await Assert.ThrowsAsync<UserDataConflictException>(()=>store.SavePreferencesAsync("alice",p,null,"new",default));
        p["emailDelivery"] = false;
        await store.SavePreferencesAsync("alice",p,null,Rev(saved),default);
        Assert.Null((await db.ReadAsync("alice",id,default))!.Body["verifiedDeliveryEmail"]);
    }

    [Fact]
    public async Task History_is_reverse_bounded_and_internal_fields_are_not_returned()
    {
        var db = new MemoryCosmosGateway(); var store = new CosmosUserDataStore(db);
        var history = CosmosAccountDocuments.Envelope("alice",CosmosAccountDocuments.History);
        var events = new JsonArray();
        for (var i=0;i<220;i++) events.Add(new JsonObject {["id"]="event-"+i,["deliveryStatus"]="simulated",["recipient"]="secret@example.test"});
        history["events"] = events;
        db.Inject("alice",history["id"]!.GetValue<string>(),history);
        var result = await store.ReadHistoryAsync("alice",default);
        Assert.Equal(200,result.Count); Assert.Equal("event-219", result[0]!["id"]!.GetValue<string>());
        Assert.Equal("event-20",result[^1]!["id"]!.GetValue<string>());
        Assert.DoesNotContain("secret@example.test",result.ToJsonString());
        Assert.Empty(await store.ReadHistoryAsync("bob",default));
    }

    [Fact]
    public async Task Malformed_owner_and_orphan_backup_fail_closed()
    {
        var db = new MemoryCosmosGateway(); var store = new CosmosUserDataStore(db);
        db.Inject("alice","alice",Ledger("bob","Wrong owner"));
        await Assert.ThrowsAsync<InvalidDataException>(()=>store.ReadAsync("alice",default));
        db.Remove("alice","alice");
        var backup = CosmosAccountDocuments.Envelope("alice",CosmosAccountDocuments.Backup);
        backup["content"]=Ledger("alice","Orphan");
        db.Inject("alice",backup["id"]!.GetValue<string>(),backup);
        await Assert.ThrowsAsync<InvalidDataException>(()=>store.SaveAsync("alice",Ledger("alice","New"),"new",default));
    }
}

[Collection("Startup configuration")]
public sealed class UnifiedParityHttpTests
{
    private sealed class IdentityHandler : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            if (request.RequestUri?.AbsolutePath == "/health") return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK));
            var token = request.Headers.Authorization?.Parameter;
            if (token is not ("alice" or "bob")) return Task.FromResult(new HttpResponseMessage(HttpStatusCode.Unauthorized));
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = JsonContent.Create(new { userId=token, email=token+"@example.test",appId="bullioniq",role="BullionIQ",emailVerified=token=="alice" })
            });
        }
    }
    private sealed class Factory : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Development");
            builder.ConfigureServices(services =>
            {
                services.AddHttpClient("trisend").ConfigurePrimaryHttpMessageHandler(()=>new IdentityHandler());
            });
        }
    }
    private static async Task Run(Func<HttpClient,string,Task> test)
    {
        var directory = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N"));
        var settings = new Dictionary<string,string>
        {
            ["Storage__Provider"]="UnifiedJson",["Storage__JsonDirectory"]=directory,
            ["TriSend__BaseUrl"]="https://identity.example.test",["Cors__AllowedOrigins__0"]="https://app.example.test"
        };
        var prior=settings.Keys.ToDictionary(k=>k,Environment.GetEnvironmentVariable);
        try
        {
            foreach(var pair in settings) Environment.SetEnvironmentVariable(pair.Key,pair.Value);
            if (!OperatingSystem.IsLinux()) throw new PlatformNotSupportedException();
            Directory.CreateDirectory(directory, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
            var marker = Path.Combine(directory, UnifiedAccountStore.Marker);
            await File.WriteAllTextAsync(marker, UnifiedAccountStore.Format);
            File.SetUnixFileMode(marker, UnixFileMode.UserRead | UnixFileMode.UserWrite);
            using var factory=new Factory();
            using var client=factory.CreateClient(new WebApplicationFactoryClientOptions{BaseAddress=new Uri("https://localhost"),AllowAutoRedirect=false});
            await test(client,directory);
        }
        finally {foreach(var pair in prior) Environment.SetEnvironmentVariable(pair.Key,pair.Value);if(Directory.Exists(directory))Directory.Delete(directory,true);}
    }
    private static async Task<JsonObject> Save(HttpClient client,string route,JsonObject body)
    {
        using var response=await client.PutAsJsonAsync(route,body);
        Assert.Equal(HttpStatusCode.OK,response.StatusCode);Assert.True(response.Headers.CacheControl?.NoStore == true);
        return (await response.Content.ReadFromJsonAsync<JsonObject>())!;
    }
    private static string Revision(JsonObject body)=>body["revision"]!.GetValue<string>();

    [Fact]
    public Task Unified_http_ledger_backup_and_alerts_are_authorized_and_isolated()=>Run(async(client,directory)=>
    {
        const string data="/api/me/data",backup="/api/me/backup",preferences="/api/me/alerts/preferences",history="/api/me/alerts/history";
        foreach(var route in new[]{data,backup,preferences,history})
            Assert.Equal(HttpStatusCode.Unauthorized,(await client.GetAsync(route)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await client.GetAsync("/health/ready")).StatusCode);
        client.DefaultRequestHeaders.Authorization=new("Bearer","alice");
        var one=CosmosParityTests.Ledger("bob","One");one["revision"]="new";
        var first=await Save(client,data,one);Assert.Equal("alice",first["userId"]!.GetValue<string>());
        Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(backup)).StatusCode);
        var two=CosmosParityTests.Ledger("bob","Two");two["revision"]=Revision(first);
        var second=await Save(client,data,two);
        var previous=(await client.GetFromJsonAsync<JsonObject>(backup))!;
        Assert.Equal("One",previous["profile"]!["name"]!.GetValue<string>());
        var restored=await Save(client,backup,new JsonObject{["revision"]=Revision(second),["backupRevision"]=Revision(previous)});
        Assert.Equal("One",restored["profile"]!["name"]!.GetValue<string>());
        var p=AlertPreferences.Defaults();p["emailDelivery"]=true;
        var saved=await Save(client,preferences,new JsonObject{["revision"]="new",["preferences"]=p});
        Assert.DoesNotContain("alice@example.test",saved.ToJsonString());
        Assert.True(saved["emailDeliveryAvailable"]!.GetValue<bool>());
        var file=Assert.Single(Directory.GetFiles(directory,"*.json"));
        var envelope=JsonNode.Parse(await File.ReadAllTextAsync(file))!.AsObject();
        envelope["events"]=new JsonArray(new JsonObject{["id"]="monthly:2026-12",["deliveryStatus"]="simulated"});
        await File.WriteAllTextAsync(file,envelope.ToJsonString());
        Assert.Single((await client.GetFromJsonAsync<JsonArray>(history))!);
        client.DefaultRequestHeaders.Authorization=new("Bearer","bob");
        Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(backup)).StatusCode);
        Assert.Empty((await client.GetFromJsonAsync<JsonArray>(history))!);
        var other=(await client.GetFromJsonAsync<JsonObject>(preferences))!;
        Assert.Equal("new",Revision(other));Assert.False(other["emailDeliveryAvailable"]!.GetValue<bool>());
        using var denied=await client.PutAsJsonAsync(preferences,new{revision="new",preferences=p});
        Assert.Equal(HttpStatusCode.BadRequest,denied.StatusCode);
        File.Delete(Path.Combine(directory,UnifiedAccountStore.Marker));
        Assert.Equal(HttpStatusCode.ServiceUnavailable,(await client.GetAsync("/health/ready")).StatusCode);
        Assert.Equal(HttpStatusCode.ServiceUnavailable,(await client.GetAsync(history)).StatusCode);
    });
}
