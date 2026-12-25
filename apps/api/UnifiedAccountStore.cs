using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;

namespace BullionIQ.Api;

public sealed class UserDataConflictException : Exception { }

// One authoritative envelope per account, shared with the private Node worker.
// Both writers must use the same exclusive create lock and durable rename protocol.
public sealed class UnifiedAccountStore
{
    public const string Format = "bullioniq-unified-v1\n";
    public const string Marker = ".unified-format";
    private const long MaxBytes = 32 * 1024 * 1024;
    private const UnixFileMode Owner = UnixFileMode.UserRead | UnixFileMode.UserWrite;
    private readonly string root;
    private static readonly string[] Fields = ["version", "accountId", "ledger", "ledgerBackup", "preferences", "preferencesBackup", "events", "claims", "recoveryHold"];

    public UnifiedAccountStore(string directory)
    {
        // This provider intentionally supports the existing Linux durable-host profile.
        if (!OperatingSystem.IsLinux() || !Path.IsPathFullyQualified(directory))
            throw new InvalidOperationException("Unified JSON requires an absolute private Linux storage root.");
        root = Path.TrimEndingDirectorySeparator(Path.GetFullPath(directory));
        CheckRoot();
    }

    private void CheckRoot()
    {
        if (!OperatingSystem.IsLinux()) throw new PlatformNotSupportedException();
        for (var dir = new DirectoryInfo(root); dir is not null; dir = dir.Parent)
            if (!dir.Exists || (dir.Attributes & FileAttributes.ReparsePoint) != 0)
                throw new IOException("Invalid private storage directory.");
        CheckPrivateEntry(root, directory: true);
        var marker = Path.Combine(root, Marker);
        CheckFile(marker);
        if (!File.ReadAllBytes(marker).AsSpan().SequenceEqual(Encoding.UTF8.GetBytes(Format)))
            throw new InvalidDataException("Unified storage format not initialized.");
        if (new[] { "alert-preferences", "alert-history", "alert-claims" }.Any(name => Directory.Exists(Path.Combine(root, name))) ||
            Directory.EnumerateFileSystemEntries(root, "*.json.backup").Any())
            throw new InvalidDataException("Legacy storage layout requires offline migration.");
    }

    // Linux statx has a fixed ABI on x64 and arm64; inspect path metadata without
    // following symlinks. Require the same effective service UID as the Node writer.
    [StructLayout(LayoutKind.Explicit, Size = 256)]
    private struct LinuxStatx
    {
        [FieldOffset(0)] public uint Mask;
        [FieldOffset(16)] public uint Links;
        [FieldOffset(20)] public uint Uid;
        [FieldOffset(28)] public ushort Mode;
        [FieldOffset(40)] public ulong Size;
    }
    [DllImport("libc", EntryPoint = "statx", SetLastError = true)]
    private static extern int Statx(int dirfd, [MarshalAs(UnmanagedType.LPUTF8Str)] string path,
        int flags, uint mask, out LinuxStatx value);
    [DllImport("libc", EntryPoint = "geteuid")]
    private static extern uint EffectiveUid();

    private static void CheckPrivateEntry(string path, bool directory)
    {
        if (!OperatingSystem.IsLinux()) throw new PlatformNotSupportedException();
        const uint required = 0x20F; // type, mode, nlink, uid, size
        if (Statx(-100, path, 0x100, required, out var stat) != 0)
        {
            if (Marshal.GetLastPInvokeError() == 2) throw new FileNotFoundException("Private entry missing.");
            throw new IOException("Private storage metadata unavailable.");
        }
        if ((stat.Mask & required) != required || stat.Uid != EffectiveUid() ||
            (stat.Mode & 0x3F) != 0 || (stat.Mode & 0xF000) != (directory ? 0x4000 : 0x8000) ||
            (!directory && (stat.Links != 1 || stat.Size > MaxBytes)))
            throw new InvalidDataException("Invalid private storage entry.");
    }
    private static void CheckFile(string file) => CheckPrivateEntry(file, directory: false);

    private static readonly UTF8Encoding StrictUtf8 = new(false, true);
    private static async Task<string> ReadBoundedAsync(string path, CancellationToken ct)
    {
        CheckFile(path);
        await using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        if (stream.Length > MaxBytes) throw new InvalidDataException("Account storage size limit exceeded.");
        var bytes = new byte[checked((int)stream.Length)];
        await stream.ReadExactlyAsync(bytes, ct);
        if (stream.ReadByte() != -1) throw new InvalidDataException("Account storage size changed.");
        try { return StrictUtf8.GetString(bytes); }
        catch (DecoderFallbackException) { throw new InvalidDataException("Invalid account encoding."); }
    }

    private string PathFor(string id) => Path.Combine(root, Convert.ToHexString(SHA256.HashData(
        Encoding.UTF8.GetBytes(UserDataPartition.ForUser(id)))) + ".json");

    private static JsonObject Empty(string id) => new()
    {
        ["version"] = 1, ["accountId"] = id, ["ledger"] = null, ["ledgerBackup"] = null,
        ["preferences"] = null, ["preferencesBackup"] = null,
        ["events"] = new JsonArray(), ["claims"] = new JsonArray(), ["recoveryHold"] = false
    };
    private static string? Revision(JsonObject? doc) => doc?["revision"]?.GetValue<string>();
    private static string Digest(string content) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(content)));
    private static JsonObject? Document(JsonNode? node, string id)
    {
        if (node is null) return null;
        if (node is not JsonObject doc || doc["id"]?.GetValue<string>() != id ||
            doc["userId"]?.GetValue<string>() != id || string.IsNullOrWhiteSpace(Revision(doc)) || Revision(doc) == "new")
            throw new InvalidDataException("Account document identity or revision mismatch.");
        return doc;
    }
    private static JsonObject? Backup(JsonNode? node, string id)
    {
        if (node is null) return null;
        if (node is not JsonObject wrapper || wrapper.Count != 2 ||
            wrapper["content"]?.GetValue<string>() is not string content ||
            wrapper["sha256"]?.GetValue<string>() != Digest(content))
            throw new InvalidDataException("Previous version integrity check failed.");
        return Document(JsonNode.Parse(content), id) ?? throw new InvalidDataException("Invalid previous version.");
    }

    private static void Validate(JsonObject data, string id)
    {
        if (data.Count != Fields.Length || Fields.Any(field => !data.ContainsKey(field)) ||
            data["version"]?.GetValue<int>() != 1 || data["accountId"]?.GetValue<string>() != id ||
            data["events"] is not JsonArray events || data["claims"] is not JsonArray claims ||
            data["recoveryHold"] is not JsonValue hold || !hold.TryGetValue<bool>(out _))
            throw new InvalidDataException("Invalid unified account envelope.");
        var ledger = Document(data["ledger"], id);
        var prefs = Document(data["preferences"], id);
        if (prefs is not null && !AlertPreferences.TryNormalize(prefs["preferences"], out _))
            throw new InvalidDataException("Invalid private alert preferences.");
        if ((Backup(data["ledgerBackup"], id) is not null && ledger is null) ||
            (Backup(data["preferencesBackup"], id) is not null && prefs is null))
            throw new InvalidDataException("Orphan private backup.");
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var claim in claims)
            if (claim is not JsonObject c || c["eventId"]?.GetValue<string>() is not string key ||
                string.IsNullOrWhiteSpace(key) || !seen.Add(key))
                throw new InvalidDataException("Invalid delivery claim.");
        var eventIds = new HashSet<string>(StringComparer.Ordinal);
        foreach (var item in events)
            if (item is not JsonObject e || e["id"]?.GetValue<string>() is not string key ||
                string.IsNullOrWhiteSpace(key) || !eventIds.Add(key) ||
                e["deliveryStatus"]?.GetValue<string>() is not ("pending" or "simulated" or "cancelled" or "expired" or "delivery-uncertain" or "provider-accepted") ||
                (e["deliveryStatus"]?.GetValue<string>() is ("delivery-uncertain" or "provider-accepted") && !seen.Contains(key)))
                throw new InvalidDataException("Invalid account alert history.");
    }

    private async Task<JsonObject> ReadEnvelopeAsync(string id, CancellationToken ct)
    {
        CheckRoot();
        var file = PathFor(id);
        try
        {
            var raw = await ReadBoundedAsync(file, ct);
            var data = JsonNode.Parse(raw) as JsonObject ?? throw new InvalidDataException("Invalid account JSON.");
            Validate(data, id);
            return data;
        }
        catch (FileNotFoundException)
        {
            // Missing marker/root is never a fresh account.
            CheckRoot();
            return Empty(id);
        }
    }

    private static FileStream Create(string file)
    {
        if (!OperatingSystem.IsLinux()) throw new PlatformNotSupportedException();
        return new FileStream(file, new FileStreamOptions
        {
            Mode = FileMode.CreateNew, Access = FileAccess.Write, Share = FileShare.None,
            UnixCreateMode = Owner, Options = FileOptions.Asynchronous
        });
    }

    private async Task<FileStream> AcquireAsync(string file, CancellationToken ct)
    {
        var deadline = System.Diagnostics.Stopwatch.StartNew();
        while (true)
        {
            ct.ThrowIfCancellationRequested();
            CheckRoot();
            try { return Create(file); }
            catch (IOException) when (File.Exists(file) && deadline.Elapsed < TimeSpan.FromSeconds(5))
            { await Task.Delay(30, ct); }
        }
    }

    // Linux directory fsync makes the rename durable before acknowledging success.
    [DllImport("libc", EntryPoint = "open", SetLastError = true)]
    private static extern int OpenDirectory(string path, int flags);
    [DllImport("libc", EntryPoint = "fsync", SetLastError = true)]
    private static extern int Sync(int fd);
    [DllImport("libc", EntryPoint = "close", SetLastError = true)]
    private static extern int Close(int fd);
    private void SyncDirectory()
    {
        var fd = OpenDirectory(root, 0);
        if (fd < 0) throw new IOException("Could not open storage directory for sync.");
        try { if (Sync(fd) != 0) throw new IOException("Could not sync storage directory."); }
        finally { _ = Close(fd); }
    }

    private async Task WriteAsync(string id, JsonObject envelope, CancellationToken ct)
    {
        Validate(envelope, id);
        var content = Encoding.UTF8.GetBytes(envelope.ToJsonString());
        if (content.LongLength > MaxBytes) throw new IOException("Account storage size limit exceeded.");
        var file = PathFor(id);
        var temp = file + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            await using (var stream = Create(temp))
            {
                await stream.WriteAsync(content, ct);
                stream.Flush(flushToDisk: true);
            }
            ct.ThrowIfCancellationRequested();
            CheckRoot();
            if (File.Exists(file)) CheckFile(file);
            File.Move(temp, file, overwrite: true);
            SyncDirectory();
        }
        finally { if (File.Exists(temp)) File.Delete(temp); }
    }

    private async Task<JsonObject> MutateAsync(string id, Func<JsonObject, JsonObject> mutation, CancellationToken ct)
    {
        var lockPath = PathFor(id) + ".lock";
        var mutex = await AcquireAsync(lockPath, ct);
        try
        {
            var data = await ReadEnvelopeAsync(id, ct);
            var result = mutation(data);
            await WriteAsync(id, data, ct);
            return (JsonObject)result.DeepClone();
        }
        finally
        {
            await mutex.DisposeAsync();
            File.Delete(lockPath);
        }
    }

    public async Task ProbeAsync(CancellationToken ct)
    {
        CheckRoot();
        var file = Path.Combine(root, ".probe-" + Guid.NewGuid().ToString("N"));
        try
        {
            await using var stream = Create(file);
            await stream.WriteAsync(new byte[] { 42 }, ct);
            stream.Flush(true);
            SyncDirectory();
        }
        finally { if (File.Exists(file)) File.Delete(file); }
    }
    public async Task<JsonObject?> ReadAsync(string id, CancellationToken ct = default) =>
        (await ReadEnvelopeAsync(id, ct))["ledger"] as JsonObject;
    public async Task<JsonObject?> ReadPreferencesAsync(string id, CancellationToken ct = default) =>
        (await ReadEnvelopeAsync(id, ct))["preferences"] as JsonObject;
    public async Task<JsonObject?> PreviewBackupAsync(string id, CancellationToken ct = default) =>
        Backup((await ReadEnvelopeAsync(id, ct))["ledgerBackup"], id);
    public async Task<JsonArray> ReadHistoryAsync(string id, CancellationToken ct = default) =>
        new(((JsonArray)(await ReadEnvelopeAsync(id, ct))["events"]!).Reverse().Take(200).Select(e =>
        {
            var result = new JsonObject();
            var source = e!.AsObject();
            foreach (var key in new[] { "id", "type", "metal", "observationDate", "priceInrPerGram", "dipPct", "createdDate", "deliveryStatus" })
                if (source.ContainsKey(key)) result[key] = source[key]?.DeepClone();
            return (JsonNode?)result;
        }).ToArray());

    private static JsonObject Replace(JsonObject envelope, string section, string id, JsonObject payload, string revision)
    {
        var previous = envelope[section] as JsonObject;
        if ((Revision(previous) ?? "new") != revision) throw new UserDataConflictException();
        var document = (JsonObject)payload.DeepClone();
        document["id"] = id;
        document["userId"] = id;
        document["revision"] = Guid.NewGuid().ToString("N");
        if (previous is not null)
        {
            var content = previous.ToJsonString();
            envelope[section + "Backup"] = new JsonObject { ["content"] = content, ["sha256"] = Digest(content) };
        }
        envelope[section] = document;
        return document;
    }
    public Task<JsonObject> SaveAsync(string id, JsonObject payload, string revision, CancellationToken ct = default) =>
        MutateAsync(id, data => Replace(data, "ledger", id, payload, revision), ct);
    public Task<JsonObject> SavePreferencesAsync(string id, JsonObject prefs, string? recipient, string revision, CancellationToken ct = default) =>
        MutateAsync(id, data => Replace(data, "preferences", id, new JsonObject
        {
            ["preferences"] = prefs.DeepClone(), ["verifiedDeliveryEmail"] = recipient
        }, revision), ct);
    public Task<JsonObject> RestoreBackupAsync(string id, string expected, string backupRevision, CancellationToken ct = default) =>
        MutateAsync(id, data =>
        {
            if ((Revision(data["ledger"] as JsonObject) ?? "new") != expected) throw new UserDataConflictException();
            var backup = Backup(data["ledgerBackup"], id) ?? throw new FileNotFoundException("No account backup exists.");
            if (Revision(backup) != backupRevision) throw new UserDataConflictException();
            return Replace(data, "ledger", id, backup, expected);
        }, ct);
}
