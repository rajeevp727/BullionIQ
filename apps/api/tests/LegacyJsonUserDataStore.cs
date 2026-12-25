// Test-only historical split JSON reference; not compiled into the API.
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;

namespace BullionIQ.Api;

public sealed class JsonUserDataStore
{
    private readonly string directory;
    // Process-wide bounded striped locks: serialize the same account even across adapter instances.
    // Collisions (including other directories) are conservative; this is not a cross-process lock.
    private static readonly SemaphoreSlim[] gates = Enumerable.Range(0, 64).Select(_ => new SemaphoreSlim(1, 1)).ToArray();
    private SemaphoreSlim Gate(string userId) => gates[(int)((uint)StringComparer.Ordinal.GetHashCode(UserDataPartition.ForUser(userId)) % (uint)gates.Length)];

    public JsonUserDataStore(string directory)
    {
        if (string.IsNullOrWhiteSpace(directory) || !Path.IsPathFullyQualified(directory))
            throw new ArgumentException("An absolute private storage path is required.", nameof(directory));
        this.directory = Path.GetFullPath(directory);
        if (OperatingSystem.IsWindows()) Directory.CreateDirectory(this.directory);
        else Directory.CreateDirectory(this.directory, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        EnsurePrivateDirectory();
    }

    private const UnixFileMode NonOwnerAccess = UnixFileMode.GroupRead | UnixFileMode.GroupWrite | UnixFileMode.GroupExecute |
        UnixFileMode.OtherRead | UnixFileMode.OtherWrite | UnixFileMode.OtherExecute;

    private void EnsurePrivateDirectory()
    {
        var attributes = File.GetAttributes(directory);
        if ((attributes & FileAttributes.Directory) == 0 || (attributes & FileAttributes.ReparsePoint) != 0)
            throw new IOException("Storage root must be a real directory.");
        if (!OperatingSystem.IsWindows() && (File.GetUnixFileMode(directory) & NonOwnerAccess) != 0)
            throw new UnauthorizedAccessException("Storage directory must not grant group or other access.");
    }

    private void EnsureRegularDestination(string file)
    {
        EnsurePrivateDirectory();
        try
        {
            var attributes = File.GetAttributes(file);
            if ((attributes & (FileAttributes.Directory | FileAttributes.ReparsePoint)) != 0)
                throw new IOException("Storage entry cannot be a directory or symbolic link.");
        }
        catch (FileNotFoundException) { } // A new account or its first backup need not exist.
    }

    private static FileStream CreatePrivateFile(string path, FileAccess access, FileOptions options)
    {
        var settings = new FileStreamOptions
        {
            Mode = FileMode.CreateNew, Access = access, Share = FileShare.None, BufferSize = 4096, Options = options
        };
        if (!OperatingSystem.IsWindows()) settings.UnixCreateMode = UnixFileMode.UserRead | UnixFileMode.UserWrite;
        return new FileStream(path, settings);
    }

    public async Task ProbeAsync(CancellationToken ct)
    {
        EnsurePrivateDirectory();
        var probe = Path.Combine(directory, ".ready-" + Guid.NewGuid().ToString("N"));
        await using var stream = CreatePrivateFile(probe, FileAccess.ReadWrite, FileOptions.Asynchronous | FileOptions.DeleteOnClose);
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
        EnsureRegularDestination(file);
        var temporary = file + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            await using (var stream = CreatePrivateFile(temporary, FileAccess.Write, FileOptions.Asynchronous))
            {
                await stream.WriteAsync(Encoding.UTF8.GetBytes(content), ct);
                stream.Flush(flushToDisk: true);
            }
            ct.ThrowIfCancellationRequested();
            EnsureRegularDestination(file);
            File.Move(temporary, file, overwrite: true);
        }
        finally { if (File.Exists(temporary)) File.Delete(temporary); }
    }

    private async Task<JsonObject?> ReadBackupCoreAsync(string userId, CancellationToken ct)
    {
        var file = BackupPath(userId);
        EnsureRegularDestination(file);
        string raw;
        try { raw = await File.ReadAllTextAsync(file, ct); }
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
        EnsureRegularDestination(AccountPath(userId));
        EnsureRegularDestination(BackupPath(userId));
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
        EnsureRegularDestination(file);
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
