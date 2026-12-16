using System.Text.Json;
using System.Text.Json.Nodes;
using BullionIQ.Api;
using Xunit;

namespace BullionIQ.Api.Tests;

public sealed class JsonUserDataStoreTests : IDisposable
{
    private readonly string directory = Path.Combine(Path.GetTempPath(), "bullioniq-tests-" + Guid.NewGuid().ToString("N"));
    private static JsonObject Payload(string name) => new() { ["profile"] = new JsonObject { ["name"] = name }, ["purchases"] = new JsonArray() };
    private static string Revision(JsonObject document) => document["revision"]!.GetValue<string>();

    [Fact]
    public async Task Creates_and_updates_account_across_store_restart()
    {
        var store = new JsonUserDataStore(directory);
        Assert.Null(await store.ReadAsync("a"));
        var first = await store.SaveAsync("a", Payload("First"), "new");
        var restarted = new JsonUserDataStore(directory);
        Assert.Equal(Revision(first), Revision((await restarted.ReadAsync("a"))!));
        var second = await restarted.SaveAsync("a", Payload("Second"), Revision(first));
        Assert.NotEqual(Revision(first), Revision(second));
        Assert.Equal("Second", (await store.ReadAsync("a"))!["profile"]!["name"]!.GetValue<string>());
        Assert.Single(Directory.GetFiles(directory, "*.json"));
        Assert.Single(Directory.GetFiles(directory, "*.backup"));
    }

    [Fact]
    public async Task Isolates_accounts_and_overrides_spoofed_identity()
    {
        var store = new JsonUserDataStore(directory);
        var payload = Payload("A");
        payload["id"] = "b";
        payload["userId"] = "b";
        var saved = await store.SaveAsync("../a", payload, "new");
        Assert.Equal("../a", saved["id"]!.GetValue<string>());
        Assert.Equal("../a", saved["userId"]!.GetValue<string>());
        Assert.Null(await store.ReadAsync("b"));
        await store.SaveAsync("b", Payload("B"), "new");
        Assert.Equal("A", (await store.ReadAsync("../a"))!["profile"]!["name"]!.GetValue<string>());
        Assert.Equal(2, Directory.GetFiles(directory, "*.json").Length);
    }

    [Fact]
    public async Task Rejects_stale_duplicate_and_missing_revisions_without_overwriting()
    {
        var store = new JsonUserDataStore(directory);
        var first = await store.SaveAsync("a", Payload("First"), "new");
        foreach (var revision in new[] { "new", "", "stale" })
            await Assert.ThrowsAsync<UserDataConflictException>(() => store.SaveAsync("a", Payload("Wrong"), revision));
        await Assert.ThrowsAsync<UserDataConflictException>(() => store.SaveAsync("b", Payload("Wrong"), Revision(first)));
        Assert.Equal(Revision(first), Revision((await store.ReadAsync("a"))!));
    }

    [Fact]
    public async Task Only_one_concurrent_writer_can_use_a_revision()
    {
        var store = new JsonUserDataStore(directory);
        var first = await store.SaveAsync("a", Payload("Initial"), "new");
        async Task<bool> Write(string name)
        {
            try { await store.SaveAsync("a", Payload(name), Revision(first)); return true; }
            catch (UserDataConflictException) { return false; }
        }
        var results = await Task.WhenAll(Write("One"), Write("Two"));
        Assert.Single(results.Where(x => x));
        Assert.Empty(Directory.GetFiles(directory, "*.tmp"));
    }

    [Fact]
    public async Task Corrupt_document_is_not_silently_replaced()
    {
        var store = new JsonUserDataStore(directory);
        await store.SaveAsync("a", Payload("A"), "new");
        var file = Assert.Single(Directory.GetFiles(directory));
        await File.WriteAllTextAsync(file, "{");
        await Assert.ThrowsAnyAsync<JsonException>(() => store.ReadAsync("a"));
        await Assert.ThrowsAnyAsync<JsonException>(() => store.SaveAsync("a", Payload("New"), "new"));
        Assert.Equal("{", await File.ReadAllTextAsync(file));
    }

    [Fact]
    public async Task Cancelled_write_preserves_existing_document()
    {
        var store = new JsonUserDataStore(directory);
        var first = await store.SaveAsync("a", Payload("A"), "new");
        using var cts = new CancellationTokenSource();
        cts.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => store.SaveAsync("a", Payload("B"), Revision(first), cts.Token));
        Assert.Equal(Revision(first), Revision((await store.ReadAsync("a"))!));
    }

    [Theory]
    [InlineData("")]
    [InlineData("relative/path")]
    public void Rejects_non_absolute_storage_directory(string path) =>
        Assert.Throws<ArgumentException>(() => new JsonUserDataStore(path));

    [Fact]
    public async Task Readiness_probe_preserves_account_and_leaves_no_files()
    {
        var store = new JsonUserDataStore(directory);
        var saved = await store.SaveAsync("a", Payload("A"), "new");
        await store.ProbeAsync(CancellationToken.None);
        Assert.Single(Directory.GetFiles(directory));
        Assert.Equal(Revision(saved), Revision((await store.ReadAsync("a"))!));
    }

    [Fact]
    public async Task Missing_directory_fails_readiness()
    {
        var store = new JsonUserDataStore(directory);
        Directory.Delete(directory);
        Assert.False(await ApiSecurityPolicy.CheckReadyAsync(store.ProbeAsync, CancellationToken.None));
    }

    [Fact]
    public async Task Preview_restore_and_rollback_preserve_account_history()
    {
        var store = new JsonUserDataStore(directory);
        var first = await store.SaveAsync("a", Payload("First"), "new");
        Assert.Null(await store.PreviewBackupAsync("a"));
        var second = await store.SaveAsync("a", Payload("Second"), Revision(first));
        var restarted = new JsonUserDataStore(directory);
        var preview = (await restarted.PreviewBackupAsync("a"))!;
        Assert.Equal(Revision(first), Revision(preview));
        Assert.Equal(Revision(second), Revision((await restarted.ReadAsync("a"))!));
        var restored = await restarted.RestoreBackupAsync("a", Revision(second), Revision(preview));
        Assert.Equal("First", restored["profile"]!["name"]!.GetValue<string>());
        Assert.NotEqual(Revision(first), Revision(restored));
        var rollback = (await restarted.PreviewBackupAsync("a"))!;
        Assert.Equal(Revision(second), Revision(rollback));
        var reverted = await restarted.RestoreBackupAsync("a", Revision(restored), Revision(rollback));
        Assert.Equal("Second", reverted["profile"]!["name"]!.GetValue<string>());
    }

    [Fact]
    public async Task Restore_rejects_stale_revisions_and_missing_backup()
    {
        var store = new JsonUserDataStore(directory);
        var first = await store.SaveAsync("a", Payload("First"), "new");
        await Assert.ThrowsAsync<FileNotFoundException>(() => store.RestoreBackupAsync("a", Revision(first), "missing"));
        var second = await store.SaveAsync("a", Payload("Second"), Revision(first));
        await Assert.ThrowsAsync<UserDataConflictException>(() => store.RestoreBackupAsync("a", Revision(first), Revision(first)));
        await Assert.ThrowsAsync<UserDataConflictException>(() => store.RestoreBackupAsync("a", Revision(second), "stale"));
        Assert.Equal(Revision(second), Revision((await store.ReadAsync("a"))!));
    }

    [Fact]
    public async Task Detects_modified_backup_and_preserves_current_record()
    {
        var store = new JsonUserDataStore(directory);
        var first = await store.SaveAsync("a", Payload("First"), "new");
        var second = await store.SaveAsync("a", Payload("Second"), Revision(first));
        var file = Assert.Single(Directory.GetFiles(directory, "*.backup"));
        var envelope = JsonNode.Parse(await File.ReadAllTextAsync(file))!.AsObject();
        envelope["sha256"] = "invalid";
        await File.WriteAllTextAsync(file, envelope.ToJsonString());
        await Assert.ThrowsAsync<InvalidDataException>(() => store.PreviewBackupAsync("a"));
        await Assert.ThrowsAsync<InvalidDataException>(() => store.RestoreBackupAsync("a", Revision(second), Revision(first)));
        Assert.Equal(Revision(second), Revision((await store.ReadAsync("a"))!));
    }

    [Fact]
    public async Task Backup_isolation_rejects_copied_account_backup()
    {
        var store = new JsonUserDataStore(directory);
        var first = await store.SaveAsync("a", Payload("A"), "new");
        await store.SaveAsync("a", Payload("A2"), Revision(first));
        Assert.Null(await store.PreviewBackupAsync("b"));
        var source = Assert.Single(Directory.GetFiles(directory, "*.backup"));
        var other = await store.SaveAsync("b", Payload("B"), "new");
        var target = Directory.GetFiles(directory, "*.json").Single(path => path + ".backup" != source);
        File.Copy(source, target + ".backup");
        await Assert.ThrowsAsync<InvalidDataException>(() => store.PreviewBackupAsync("b"));
        Assert.Equal(Revision(other), Revision((await store.ReadAsync("b"))!));
    }

    [Fact]
    public async Task Parallel_accounts_preserve_revisions_and_private_backups()
    {
        var store = new JsonUserDataStore(directory);
        var ids = Enumerable.Range(0, 80).Select(i => "account-" + i).ToArray();
        var initial = await Task.WhenAll(ids.Select(id => store.SaveAsync(id, Payload(id), "new")));
        await Task.WhenAll(ids.Select((id, i) => store.SaveAsync(id, Payload(id + "-updated"), Revision(initial[i]))));
        await Task.WhenAll(ids.Select(async (id, i) =>
        {
            var current = (await store.ReadAsync(id))!;
            var backup = (await store.PreviewBackupAsync(id))!;
            Assert.Equal(id, current["userId"]!.GetValue<string>());
            Assert.Equal(id + "-updated", current["profile"]!["name"]!.GetValue<string>());
            Assert.Equal(Revision(initial[i]), Revision(backup));
            Assert.Equal(id, backup["profile"]!["name"]!.GetValue<string>());
        }));
        Assert.Empty(Directory.GetFiles(directory, "*.tmp"));
    }

    [Fact]
    public async Task Two_adapter_instances_cannot_commit_the_same_revision()
    {
        var firstStore = new JsonUserDataStore(directory);
        var secondStore = new JsonUserDataStore(directory);
        var first = await firstStore.SaveAsync("a", Payload("Initial"), "new");
        async Task<JsonObject?> Write(JsonUserDataStore writer, string name)
        {
            try { return await writer.SaveAsync("a", Payload(name), Revision(first)); }
            catch (UserDataConflictException) { return null; }
        }
        // Exercise both concurrent update and concurrent create, across adapter instances.
        var results = await Task.WhenAll(Write(firstStore, "One"), Write(secondStore, "Two"));
        var winner = Assert.Single(results.OfType<JsonObject>());
        Assert.Equal(Revision(winner), Revision((await secondStore.ReadAsync("a"))!));
        Assert.Equal(Revision(first), Revision((await firstStore.PreviewBackupAsync("a"))!));
        Assert.Empty(Directory.GetFiles(directory, "*.tmp"));

        async Task<bool> Create(JsonUserDataStore writer)
        {
            try { await writer.SaveAsync("b", Payload("B"), "new"); return true; }
            catch (UserDataConflictException) { return false; }
        }
        Assert.Single((await Task.WhenAll(Create(firstStore), Create(secondStore))).Where(x => x));
        Assert.Null(await secondStore.PreviewBackupAsync("b"));
    }

    [Fact]
    public async Task Unix_new_directory_and_ledger_files_are_owner_only()
    {
        if (OperatingSystem.IsWindows()) return; // Windows ACLs are operator-managed.
        var store = new JsonUserDataStore(directory);
        var first = await store.SaveAsync("a", Payload("Initial"), "new");
        await store.SaveAsync("a", Payload("Next"), Revision(first));
        Assert.Equal(UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute,
            File.GetUnixFileMode(directory));
        foreach (var path in Directory.GetFiles(directory))
            Assert.Equal(UnixFileMode.UserRead | UnixFileMode.UserWrite, File.GetUnixFileMode(path));
        Assert.Single(Directory.GetFiles(directory, "*.backup"));
        await store.ProbeAsync(CancellationToken.None);
        Assert.Equal(2, Directory.GetFiles(directory).Length);
    }

    [Fact]
    public async Task Unix_insecure_existing_or_changed_directory_fails_closed_without_mutating_records()
    {
        if (OperatingSystem.IsWindows()) return;
        var store = new JsonUserDataStore(directory);
        var first = await store.SaveAsync("a", Payload("Initial"), "new");
        var mode = File.GetUnixFileMode(directory);
        try
        {
            File.SetUnixFileMode(directory, mode | UnixFileMode.GroupRead);
            Assert.Throws<UnauthorizedAccessException>(() => new JsonUserDataStore(directory));
            Assert.False(await ApiSecurityPolicy.CheckReadyAsync(store.ProbeAsync, CancellationToken.None));
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => store.ReadAsync("a"));
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => store.SaveAsync("a", Payload("Unsafe"), Revision(first)));
        }
        finally { File.SetUnixFileMode(directory, mode); }
        Assert.Equal(Revision(first), Revision((await store.ReadAsync("a"))!));
        Assert.Null(await store.PreviewBackupAsync("a"));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Unix_symbolic_ledger_or_backup_is_not_read_or_overwritten(bool backup)
    {
        if (OperatingSystem.IsWindows()) return;
        var store = new JsonUserDataStore(directory);
        var first = await store.SaveAsync("a", Payload("Initial"), "new");
        var second = await store.SaveAsync("a", Payload("Next"), Revision(first));
        var path = Assert.Single(Directory.GetFiles(directory, backup ? "*.backup" : "*.json"));
        var target = path + ".protected";
        File.Move(path, target);
        var contents = await File.ReadAllTextAsync(target);
        File.CreateSymbolicLink(path, target);
        if (backup)
        {
            await Assert.ThrowsAsync<IOException>(() => store.PreviewBackupAsync("a"));
            await Assert.ThrowsAsync<IOException>(() => store.RestoreBackupAsync("a", Revision(second), Revision(first)));
            Assert.Equal(Revision(second), Revision((await store.ReadAsync("a"))!));
        }
        else await Assert.ThrowsAsync<IOException>(() => store.ReadAsync("a"));
        await Assert.ThrowsAsync<IOException>(() => store.SaveAsync("a", Payload("Unsafe"), Revision(second)));
        Assert.Equal(contents, await File.ReadAllTextAsync(target));
        Assert.NotNull(new FileInfo(path).LinkTarget);
    }

    [Fact]
    public async Task Unix_dangling_ledger_link_is_not_treated_as_new_account()
    {
        if (OperatingSystem.IsWindows()) return;
        var store = new JsonUserDataStore(directory);
        await store.SaveAsync("a", Payload("Initial"), "new");
        var path = Assert.Single(Directory.GetFiles(directory, "*.json"));
        File.Delete(path);
        var target = path + ".absent";
        File.CreateSymbolicLink(path, target);
        await Assert.ThrowsAsync<IOException>(() => store.ReadAsync("a"));
        await Assert.ThrowsAsync<IOException>(() => store.SaveAsync("a", Payload("Unsafe"), "new"));
        Assert.False(File.Exists(target));
        Assert.NotNull(new FileInfo(path).LinkTarget);
    }

    public void Dispose()
    {
        if (Directory.Exists(directory)) Directory.Delete(directory, true);
    }
}
