using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;

namespace BullionIQ.Api;

public sealed class UserDataConflictException : Exception { }

public sealed class JsonUserDataStore
{
    private readonly string directory;
    private readonly SemaphoreSlim gate = new(1, 1);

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
        await gate.WaitAsync(ct);
        try { return await ReadCoreAsync(userId, ct); }
        finally { gate.Release(); }
    }

    public async Task<JsonObject> SaveAsync(string userId, JsonObject payload, string revision, CancellationToken ct = default)
    {
        await gate.WaitAsync(ct);
        string? temporary = null;
        try
        {
            var existing = await ReadCoreAsync(userId, ct);
            var currentRevision = existing?["revision"]?.GetValue<string>() ?? "new";
            if (!string.Equals(currentRevision, revision, StringComparison.Ordinal))
                throw new UserDataConflictException();
            var document = (JsonObject)payload.DeepClone();
            document["id"] = userId;
            document["userId"] = userId;
            document["revision"] = Guid.NewGuid().ToString("N");
            var file = AccountPath(userId);
            temporary = file + "." + Guid.NewGuid().ToString("N") + ".tmp";
            await using (var stream = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                await stream.WriteAsync(Encoding.UTF8.GetBytes(document.ToJsonString()), ct);
                stream.Flush(flushToDisk: true);
            }
            ct.ThrowIfCancellationRequested();
            File.Move(temporary, file, overwrite: true);
            return document;
        }
        finally
        {
            try { if (temporary is not null && File.Exists(temporary)) File.Delete(temporary); }
            finally { gate.Release(); }
        }
    }
}
