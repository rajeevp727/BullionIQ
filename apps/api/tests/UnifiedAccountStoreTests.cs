using System.Text.Json.Nodes;
using BullionIQ.Api;
using Xunit;

namespace BullionIQ.Api.Tests;

public sealed class UnifiedAccountStoreTests : IDisposable
{
    private readonly string root = Path.Combine(Path.GetTempPath(), "bullion-unified-" + Guid.NewGuid().ToString("N"));
    private UnifiedAccountStore Init()
    {
        if (!OperatingSystem.IsLinux()) throw new PlatformNotSupportedException();
        Directory.CreateDirectory(root, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        var marker = Path.Combine(root, UnifiedAccountStore.Marker);
        File.WriteAllText(marker, UnifiedAccountStore.Format);
        File.SetUnixFileMode(marker, UnixFileMode.UserRead | UnixFileMode.UserWrite);
        return new UnifiedAccountStore(root);
    }
    private static JsonObject Payload(string name) => new()
    {
        ["profile"] = new JsonObject { ["name"] = name },
        ["purchases"] = new JsonArray(new JsonObject { ["weightGrams"] = 1.125m, ["totalPaid"] = 1234.1234567890123456789012345m })
    };
    private static string Rev(JsonObject doc) => doc["revision"]!.GetValue<string>();

    [Fact]
    public async Task Concurrent_ledger_and_preferences_writes_share_one_atomic_account()
    {
        var store = Init();
        var first = await store.SaveAsync("alice", Payload("First"), "new");
        var prefs = AlertPreferences.Defaults();
        var secondStore = new UnifiedAccountStore(root);
        var ledgerTask = store.SaveAsync("alice", Payload("Second"), Rev(first));
        var prefTask = secondStore.SavePreferencesAsync("alice", prefs, null, "new");
        await Task.WhenAll(ledgerTask, prefTask);
        var restarted = new UnifiedAccountStore(root);
        Assert.Equal(Rev(await ledgerTask), Rev((await restarted.ReadAsync("alice"))!));
        Assert.Equal(Rev(await prefTask), Rev((await restarted.ReadPreferencesAsync("alice"))!));
        Assert.Equal(Rev(first), Rev((await restarted.PreviewBackupAsync("alice"))!));
        Assert.Single(Directory.GetFiles(root, "*.json"));
        Assert.Empty(Directory.GetFiles(root, "*.lock"));
        Assert.Empty(Directory.GetFiles(root, "*.tmp"));
        Assert.Equal(1234.1234567890123456789012345m,
            (await restarted.ReadAsync("alice"))!["purchases"]![0]!["totalPaid"]!.GetValue<decimal>());
    }

    [Fact]
    public async Task Concurrent_stale_ledger_updates_do_not_replace_backup_or_preferences()
    {
        var store = Init();
        var first = await store.SaveAsync("alice", Payload("First"), "new");
        await store.SavePreferencesAsync("alice", AlertPreferences.Defaults(), null, "new");
        async Task<bool> Update(string name)
        {
            try { await new UnifiedAccountStore(root).SaveAsync("alice", Payload(name), Rev(first)); return true; }
            catch (UserDataConflictException) { return false; }
        }
        var outcomes = await Task.WhenAll(Update("Second"), Update("Third"));
        Assert.Single(outcomes.Where(x => x));
        Assert.Equal(Rev(first), Rev((await store.PreviewBackupAsync("alice"))!));
        Assert.NotNull(await store.ReadPreferencesAsync("alice"));
        Assert.Null(await store.ReadAsync("bob"));
        Assert.Null(await store.ReadPreferencesAsync("bob"));
    }

    [Fact]
    public async Task Cancel_and_corruption_do_not_reinitialize_or_overwrite_saved_account()
    {
        var store = Init();
        var first = await store.SaveAsync("alice", Payload("First"), "new");
        using var cancelled = new CancellationTokenSource();
        cancelled.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => store.SaveAsync("alice", Payload("Wrong"), Rev(first), cancelled.Token));
        Assert.Equal(Rev(first), Rev((await store.ReadAsync("alice"))!));
        var file = Assert.Single(Directory.GetFiles(root, "*.json"));
        var original = await File.ReadAllTextAsync(file);
        var envelope = JsonNode.Parse(original)!.AsObject();
        envelope["accountId"] = "bob";
        var invalid = envelope.ToJsonString();
        await File.WriteAllTextAsync(file, invalid);
        await Assert.ThrowsAsync<InvalidDataException>(() => store.SaveAsync("alice", Payload("Wrong"), Rev(first)));
        Assert.Equal(invalid, await File.ReadAllTextAsync(file));
    }

    [Fact]
    public async Task Uninitialized_or_missing_root_does_not_look_like_empty_account()
    {
        Assert.ThrowsAny<IOException>(() => new UnifiedAccountStore(root));
        var store = Init();
        File.Delete(Path.Combine(root, UnifiedAccountStore.Marker));
        await Assert.ThrowsAnyAsync<IOException>(() => store.ReadAsync("alice"));
    }

    [Fact]
    public async Task History_is_reverse_bounded_and_never_returns_private_fields()
    {
        var store = Init();
        await store.SaveAsync("alice", Payload("A"), "new");
        var file = Assert.Single(Directory.GetFiles(root, "*.json"));
        var doc = JsonNode.Parse(await File.ReadAllTextAsync(file))!.AsObject();
        var events = new JsonArray();
        for (var i = 0; i < 205; i++)
            events.Add(new JsonObject { ["id"] = "event-" + i, ["deliveryStatus"] = "simulated", ["private"] = "not-public" });
        doc["events"] = events;
        await File.WriteAllTextAsync(file, doc.ToJsonString());
        var history = await store.ReadHistoryAsync("alice");
        Assert.Equal(200, history.Count);
        Assert.Equal("event-204", history[0]!["id"]!.GetValue<string>());
        Assert.Null(history[0]!["private"]);
        Assert.Empty(await store.ReadHistoryAsync("bob"));
    }

    [Fact]
    public async Task Rejects_legacy_split_root_even_if_someone_adds_format_marker()
    {
        var store = Init();
        Directory.CreateDirectory(Path.Combine(root, "alert-preferences"));
        await Assert.ThrowsAsync<InvalidDataException>(() => store.ReadAsync("alice"));
        Assert.Throws<InvalidDataException>(() => new UnifiedAccountStore(root));
    }

    [Fact]
    public async Task Symlink_account_never_reads_or_replaces_another_accounts_file()
    {
        var store = Init();
        var original = await store.SaveAsync("alice", Payload("A"), "new");
        var path = Assert.Single(Directory.GetFiles(root, "*.json"));
        var bob = Path.Combine(root, Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(
            System.Text.Encoding.UTF8.GetBytes("bob"))) + ".json");
        File.CreateSymbolicLink(bob, path);
        await Assert.ThrowsAsync<InvalidDataException>(() => store.ReadAsync("bob"));
        await Assert.ThrowsAsync<InvalidDataException>(() => store.SaveAsync("bob", Payload("Wrong"), "new"));
        Assert.Equal(Rev(original), Rev((await store.ReadAsync("alice"))!));
    }

    [Fact]
    public async Task Invalid_utf8_cannot_silently_replace_financial_data()
    {
        var store = Init();
        var original = await store.SaveAsync("alice", Payload("A"), "new");
        var path = Assert.Single(Directory.GetFiles(root, "*.json"));
        var raw = await File.ReadAllBytesAsync(path);
        var marker = System.Text.Encoding.UTF8.GetBytes("\"name\":\"A\"");
        var offset = raw.AsSpan().IndexOf(marker);
        Assert.True(offset >= 0);
        raw[offset + marker.Length - 2] = 0xff;
        await File.WriteAllBytesAsync(path, raw);
        await Assert.ThrowsAsync<InvalidDataException>(() => store.ReadAsync("alice"));
        await Assert.ThrowsAsync<InvalidDataException>(() => store.SaveAsync("alice", Payload("Wrong"), Rev(original)));
        Assert.Equal(raw, await File.ReadAllBytesAsync(path));
    }

    public void Dispose()
    {
        if (Directory.Exists(root)) Directory.Delete(root, true);
    }
}
