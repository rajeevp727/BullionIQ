using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;

namespace BullionIQ.Api;

public sealed class UserDataConflictException : Exception { }

public sealed class JsonUserDataStore
{
    private readonly string directory;
    // Bounded striped locks: distinct accounts can proceed independently without an unbounded lock dictionary.
    private readonly SemaphoreSlim[] gates = Enumerable.Range(0, 64).Select(_ => new SemaphoreSlim(1, 1)).ToArray();
    private SemaphoreSlim Gate(string userId) => gates[(int)((uint)StringComparer.Ordinal.GetHashCode(UserDataPartition.ForUser(userId)) % (uint)gates.Length)];

    public JsonUserDataStore(string directory)
    {
        if (string.IsNullOrWhiteSpace(directory) || !Path.IsPathFullyQualified(directory))
            throw new ArgumentException("An absolute private storage path is required.", nameof(directory));
        this.directory = Path.GetFullPath(directory);
        Directory.CreateDirectory(this.directory);
    }

    public async Task ProbeAsync(CancellationToken ct)
    {
        var probe = Path.Combine(directory, ".ready-" + Guid.NewGuid().ToString("N"));
        await using var stream = new FileStream(probe, FileMode.CreateNew, FileAccess.ReadWrite,
            FileShare.None, 4096, FileOptions.Asynchronous | FileOptions.DeleteOnClose);
        await stream.WriteAsync(new byte[] { 42 }, ct);
        await stream.FlushAsync(ct);
        stream.Position = 0;
        var buffer = new byte[1];
        if (await stream.ReadAsync(buffer, ct) != 1 || buffer[0] != 42)
            throw new IOException("Storage probe failed.");
    }

    private string AccountPath(string userId) => Path.Combine(directory,
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(UserDataPartition.ForUser(userId)))) + ".json");

    private string BackupPath(string userId) => AccountPath(userId) + ".backup";

    private static string Digest(string content) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(content)));

    private async Task WriteAtomicAsync(string file, string content, CancellationToken ct)
    {
        var temporary = file + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            await using (var stream = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None, 4096, FileOptions.Asynchronous))
            {
                await stream.WriteAsync(Encoding.UTF8.GetBytes(content), ct);
                stream.Flush(flushToDisk: true);
            }
            ct.ThrowIfCancellationRequested();
            File.Move(temporary, file, overwrite: true);
        }
        finally { if (File.Exists(temporary)) File.Delete(temporary); }
    }

    private async Task<JsonObject?> ReadBackupCoreAsync(string userId, CancellationToken ct)
    {
        string raw;
        try { raw = await File.ReadAllTextAsync(BackupPath(userId), ct); }
        catch (FileNotFoundException) { return null; }
        var envelope = JsonNode.Parse(raw) as JsonObject ?? throw new InvalidDataException("Invalid backup.");
        var content = envelope["content"]?.GetValue<string>() ?? throw new InvalidDataException("Missing backup content.");
        if (envelope["sha256"]?.GetValue<string>() != Digest(content))
            throw new InvalidDataException("Backup integrity check failed.");
        var document = JsonNode.Parse(content) as JsonObject ?? throw new InvalidDataException("Invalid backup document.");
        if (document["id"]?.GetValue<string>() != userId || document["userId"]?.GetValue<string>() != userId ||
            string.IsNullOrWhiteSpace(document["revision"]?.GetValue<string>()))
            throw new InvalidDataException("Backup account mismatch.");
        return document;
    }

    public async Task<JsonObject?> PreviewBackupAsync(string userId, CancellationToken ct = default)
    {
        var gate = Gate(userId);
        await gate.WaitAsync(ct);
        try { return await ReadBackupCoreAsync(userId, ct); }
        finally { gate.Release(); }
    }

    public async Task<JsonObject> RestoreBackupAsync(string userId, string expectedRevision, string expectedBackupRevision, CancellationToken ct = default)
    {
        var gate = Gate(userId);
        await gate.WaitAsync(ct);
        try
        {
            var current = await ReadCoreAsync(userId, ct);
            if ((current?["revision"]?.GetValue<string>() ?? "new") != expectedRevision)
                throw new UserDataConflictException();
            var backup = await ReadBackupCoreAsync(userId, ct) ?? throw new FileNotFoundException("No account backup exists.");
            if (backup["revision"]?.GetValue<string>() != expectedBackupRevision)
                throw new UserDataConflictException();
            return await SaveCoreAsync(userId, backup, current, ct);
        }
        finally { gate.Release(); }
    }

    private async Task<JsonObject> SaveCoreAsync(string userId, JsonObject payload, JsonObject? existing, CancellationToken ct)
    {
        var document = (JsonObject)payload.DeepClone();
        document["id"] = userId;
        document["userId"] = userId;
        document["revision"] = Guid.NewGuid().ToString("N");
        if (existing is not null)
        {
            var content = existing.ToJsonString();
            var envelope = new JsonObject { ["content"] = content, ["sha256"] = Digest(content) };
            await WriteAtomicAsync(BackupPath(userId), envelope.ToJsonString(), ct);
        }
        await WriteAtomicAsync(AccountPath(userId), document.ToJsonString(), ct);
        return document;
    }

    private async Task<JsonObject?> ReadCoreAsync(string userId, CancellationToken ct)
    {
        string file = AccountPath(userId);
        string json;
        try { json = await File.ReadAllTextAsync(file, ct); }
        catch (FileNotFoundException) { return null; }
        var document = JsonNode.Parse(json) as JsonObject
            ?? throw new InvalidDataException("Invalid account document.");
        if (document["id"]?.GetValue<string>() != userId ||
            document["userId"]?.GetValue<string>() != userId ||
            string.IsNullOrWhiteSpace(document["revision"]?.GetValue<string>()))
            throw new InvalidDataException("Invalid account identity or revision.");
        return document;
    }

    public async Task<JsonObject?> ReadAsync(string userId, CancellationToken ct = default)
    {
        var gate = Gate(userId);
        await gate.WaitAsync(ct);
        try { return await ReadCoreAsync(userId, ct); }
        finally { gate.Release(); }
    }

    public async Task<JsonObject> SaveAsync(string userId, JsonObject payload, string revision, CancellationToken ct = default)
    {
        var gate = Gate(userId);
        await gate.WaitAsync(ct);
        try
        {
            var existing = await ReadCoreAsync(userId, ct);
            var currentRevision = existing?["revision"]?.GetValue<string>() ?? "new";
            if (!string.Equals(currentRevision, revision, StringComparison.Ordinal))
                throw new UserDataConflictException();
            return await SaveCoreAsync(userId, payload, existing, ct);
        }
        finally { gate.Release(); }
    }
}
