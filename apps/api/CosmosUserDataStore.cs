using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.Azure.Cosmos;

namespace BullionIQ.Api;

// The existing item ID (verified user ID) remains unchanged. Auxiliary items are
// in that same /userId partition and cannot collide with its legacy ledger.
public static class CosmosAccountDocuments
{
    public const string Backup = "ledger-backup";
    public const string Preferences = "alert-preferences";
    public const string History = "alert-history";
    public static string AuxiliaryId(string userId, string kind)
    {
        UserDataPartition.ForUser(userId);
        if (kind is not (Backup or Preferences or History))
            throw new ArgumentException("Unsupported auxiliary document type.", nameof(kind));
        var id = "__bullioniq-v1-" + kind;
        return id == userId ? id + "-aux" : id;
    }

    public static JsonObject Envelope(string userId, string kind) => new()
    {
        ["id"] = AuxiliaryId(userId, kind), ["userId"] = userId, ["kind"] = kind, ["ttl"] = -1
    };

    private static bool IsString(JsonNode? node, string value) =>
        node is JsonValue v && v.TryGetValue<string>(out var actual) && actual == value;

    public static void RequireIdentity(JsonObject body, string userId, string id, string? kind = null)
    {
        if (!IsString(body["id"], id) || !IsString(body["userId"], userId) ||
            (kind is not null && !IsString(body["kind"], kind)))
            throw new InvalidDataException("Invalid Cosmos document identity.");
    }

    public static void RequireBatchSize(JsonObject ledger, JsonObject backup)
    {
        // Margin for Cosmos transactional batch request overhead below its 2 MB limit.
        if (Encoding.UTF8.GetByteCount(ledger.ToJsonString()) + Encoding.UTF8.GetByteCount(backup.ToJsonString()) > 1_800_000)
            throw new InvalidDataException("Ledger and backup exceed the atomic transaction size limit.");
    }

    public static JsonObject Ledger(JsonObject source, string userId)
    {
        RequireIdentity(source, userId, userId);
        if (source["profile"] is not JsonObject || source["targets"] is not JsonObject ||
            source["purchases"] is not JsonArray)
            throw new InvalidDataException("Invalid account document.");
        // An explicit allowlist keeps SDK metadata, sibling state and internal fields private.
        var document = new JsonObject();
        foreach (var key in new[] { "id", "userId", "email", "profile", "targets", "purchases", "updatedAt", "schemaVersion" })
            if (source.ContainsKey(key)) document[key] = source[key]?.DeepClone();
        return document;
    }
}

public sealed record CosmosStoredDocument(JsonObject Body, string Revision);

// A narrow point-operation boundary allows state-machine tests without a real
// Cosmos account, secrets, paid RUs or a production emulator.
public interface ICosmosAccountGateway
{
    Task ProbeAsync(CancellationToken ct);
    Task<CosmosStoredDocument?> ReadAsync(string userId, string id, CancellationToken ct);
    Task<CosmosStoredDocument> CreateAsync(string userId, JsonObject body, CancellationToken ct);
    Task<CosmosStoredDocument> ReplaceAsync(string userId, string id, JsonObject body, string revision, CancellationToken ct);
    Task<CosmosStoredDocument> ReplaceWithBackupAsync(string userId, JsonObject ledger, string revision,
        JsonObject backup, string? expectedBackupRevision, CancellationToken ct);
}

public sealed class CosmosAccountGateway(Container container) : ICosmosAccountGateway
{
    private static PartitionKey Partition(string userId) => new(UserDataPartition.ForUser(userId));
    private static bool IsConflict(HttpStatusCode code) =>
        code is HttpStatusCode.Conflict or HttpStatusCode.PreconditionFailed or HttpStatusCode.NotFound;
    private static CosmosStoredDocument Result(JsonObject body, string? etag) =>
        !string.IsNullOrWhiteSpace(etag) && etag != "new"
            ? new(body, etag) : throw new InvalidDataException("Cosmos response is missing a revision.");

    public async Task ProbeAsync(CancellationToken ct)
    {
        var metadata = await container.ReadContainerAsync(cancellationToken: ct);
        UserDataPartition.ValidateContainerPath(metadata.Resource.PartitionKeyPath);
        if (metadata.Resource.DefaultTimeToLive is > 0)
            throw new InvalidOperationException("A private account container cannot have a default expiration.");
    }

    public async Task<CosmosStoredDocument?> ReadAsync(string userId, string id, CancellationToken ct)
    {
        try
        {
            var response = await container.ReadItemAsync<JsonObject>(id, Partition(userId), cancellationToken: ct);
            return Result(response.Resource, response.ETag);
        }
        catch (CosmosException ex) when (ex.StatusCode == HttpStatusCode.NotFound) { return null; }
    }

    public async Task<CosmosStoredDocument> CreateAsync(string userId, JsonObject body, CancellationToken ct)
    {
        try
        {
            var response = await container.CreateItemAsync(body, Partition(userId), cancellationToken: ct);
            return Result(response.Resource, response.ETag);
        }
        catch (CosmosException ex) when (IsConflict(ex.StatusCode)) { throw new UserDataConflictException(); }
    }

    public async Task<CosmosStoredDocument> ReplaceAsync(string userId, string id, JsonObject body, string revision, CancellationToken ct)
    {
        try
        {
            var response = await container.ReplaceItemAsync(body, id, Partition(userId),
                new ItemRequestOptions { IfMatchEtag = revision }, ct);
            return Result(response.Resource, response.ETag);
        }
        catch (CosmosException ex) when (IsConflict(ex.StatusCode)) { throw new UserDataConflictException(); }
    }

    public async Task<CosmosStoredDocument> ReplaceWithBackupAsync(string userId, JsonObject ledger, string revision,
        JsonObject backup, string? expectedBackupRevision, CancellationToken ct)
    {
        // Keep a conservative margin under the 2 MB Cosmos transactional request
        // limit; never fall back to separate writes that could lose the backup.
        CosmosAccountDocuments.RequireBatchSize(ledger, backup);
        var batch = container.CreateTransactionalBatch(Partition(userId))
            .ReplaceItem(userId, ledger, new TransactionalBatchItemRequestOptions { IfMatchEtag = revision });
        if (expectedBackupRevision is null)
            batch.CreateItem(backup);
        else
            batch.ReplaceItem(CosmosAccountDocuments.AuxiliaryId(userId, CosmosAccountDocuments.Backup), backup,
                new TransactionalBatchItemRequestOptions { IfMatchEtag = expectedBackupRevision });
        using var response = await batch.ExecuteAsync(ct);
        if (!response.IsSuccessStatusCode)
        {
            if (IsConflict(response.StatusCode) || response.Any(operation => IsConflict(operation.StatusCode)))
                throw new UserDataConflictException();
            throw new IOException("Cosmos account transaction did not complete.");
        }
        var result = response.GetOperationResultAtIndex<JsonObject>(0);
        return Result(ledger, result.ETag);
    }
}

public sealed class CosmosUserDataStore(ICosmosAccountGateway gateway)
{
    public Task ProbeAsync(CancellationToken ct) => gateway.ProbeAsync(ct);

    private static JsonObject WithRevision(JsonObject body, string revision)
    {
        var copy = (JsonObject)body.DeepClone();
        copy["revision"] = revision;
        return copy;
    }

    private static JsonObject ReadLedger(CosmosStoredDocument stored, string userId) =>
        WithRevision(CosmosAccountDocuments.Ledger(stored.Body, userId), stored.Revision);

    private static JsonObject BackupBody(string userId, CosmosStoredDocument current)
    {
        var backup = CosmosAccountDocuments.Envelope(userId, CosmosAccountDocuments.Backup);
        backup["content"] = CosmosAccountDocuments.Ledger(current.Body, userId);
        return backup;
    }

    private static JsonObject ReadBackup(CosmosStoredDocument stored, string userId)
    {
        CosmosAccountDocuments.RequireIdentity(stored.Body, userId,
            CosmosAccountDocuments.AuxiliaryId(userId, CosmosAccountDocuments.Backup), CosmosAccountDocuments.Backup);
        if (stored.Body["content"] is not JsonObject content)
            throw new InvalidDataException("Invalid account backup.");
        return WithRevision(CosmosAccountDocuments.Ledger(content, userId), stored.Revision);
    }

    private static JsonObject StorageLedger(JsonObject payload, string userId)
    {
        var result = CosmosAccountDocuments.Ledger(payload, userId);
        result["ttl"] = -1;
        return result;
    }

    private static void RequireRevision(string requested, string actual)
    {
        if (!string.Equals(requested, actual, StringComparison.Ordinal)) throw new UserDataConflictException();
    }

    public async Task<JsonObject?> ReadAsync(string userId, CancellationToken ct)
    {
        var current = await gateway.ReadAsync(userId, userId, ct);
        return current is null ? null : ReadLedger(current, userId);
    }

    public async Task<JsonObject> SaveAsync(string userId, JsonObject payload, string revision, CancellationToken ct)
    {
        var document = StorageLedger(payload, userId);
        var current = await gateway.ReadAsync(userId, userId, ct);
        RequireRevision(revision, current?.Revision ?? "new");
        var prior = await gateway.ReadAsync(userId, CosmosAccountDocuments.AuxiliaryId(userId, CosmosAccountDocuments.Backup), ct);
        if (prior is not null)
        {
            if (current is null) throw new InvalidDataException("Orphan account backup requires review.");
            ReadBackup(prior, userId);
        }
        if (current is null) return ReadLedger(await gateway.CreateAsync(userId, document, ct), userId);
        var nextBackup = BackupBody(userId, current);
        CosmosAccountDocuments.RequireBatchSize(document, nextBackup);
        var stored = await gateway.ReplaceWithBackupAsync(userId, document, current.Revision, nextBackup, prior?.Revision, ct);
        return ReadLedger(stored, userId);
    }

    public async Task<JsonObject?> PreviewBackupAsync(string userId, CancellationToken ct)
    {
        var backup = await gateway.ReadAsync(userId, CosmosAccountDocuments.AuxiliaryId(userId, CosmosAccountDocuments.Backup), ct);
        return backup is null ? null : ReadBackup(backup, userId);
    }

    public async Task<JsonObject> RestoreBackupAsync(string userId, string email, string revision, string backupRevision, CancellationToken ct)
    {
        var current = await gateway.ReadAsync(userId, userId, ct);
        RequireRevision(revision, current?.Revision ?? "new");
        if (current is null) throw new FileNotFoundException("No current ledger exists.");
        var backup = await gateway.ReadAsync(userId, CosmosAccountDocuments.AuxiliaryId(userId, CosmosAccountDocuments.Backup), ct)
            ?? throw new FileNotFoundException("No account backup exists.");
        RequireRevision(backupRevision, backup.Revision);
        var document = StorageLedger(ReadBackup(backup, userId), userId);
        document["email"] = email;
        document["updatedAt"] = DateTimeOffset.UtcNow.ToString("O");
        var nextBackup = BackupBody(userId, current);
        CosmosAccountDocuments.RequireBatchSize(document, nextBackup);
        var stored = await gateway.ReplaceWithBackupAsync(userId, document, current.Revision, nextBackup, backup.Revision, ct);
        return ReadLedger(stored, userId);
    }

    private static JsonObject ReadPreferences(CosmosStoredDocument stored, string userId)
    {
        CosmosAccountDocuments.RequireIdentity(stored.Body, userId,
            CosmosAccountDocuments.AuxiliaryId(userId, CosmosAccountDocuments.Preferences), CosmosAccountDocuments.Preferences);
        if (!AlertPreferences.TryNormalize(stored.Body["preferences"], out var preferences))
            throw new InvalidDataException("Invalid alert preferences.");
        return new JsonObject { ["revision"] = stored.Revision, ["preferences"] = preferences };
    }

    public async Task<JsonObject?> ReadPreferencesAsync(string userId, CancellationToken ct)
    {
        var stored = await gateway.ReadAsync(userId, CosmosAccountDocuments.AuxiliaryId(userId, CosmosAccountDocuments.Preferences), ct);
        return stored is null ? null : ReadPreferences(stored, userId);
    }

    public async Task<JsonObject> SavePreferencesAsync(string userId, JsonObject preferences, string? verifiedDeliveryEmail,
        string revision, CancellationToken ct)
    {
        var id = CosmosAccountDocuments.AuxiliaryId(userId, CosmosAccountDocuments.Preferences);
        var document = CosmosAccountDocuments.Envelope(userId, CosmosAccountDocuments.Preferences);
        document["preferences"] = preferences.DeepClone();
        document["verifiedDeliveryEmail"] = verifiedDeliveryEmail;
        var current = await gateway.ReadAsync(userId, id, ct);
        RequireRevision(revision, current?.Revision ?? "new");
        if (current is not null) ReadPreferences(current, userId);
        var saved = current is null
            ? await gateway.CreateAsync(userId, document, ct)
            : await gateway.ReplaceAsync(userId, id, document, current.Revision, ct);
        return ReadPreferences(saved, userId);
    }

    public async Task<JsonArray> ReadHistoryAsync(string userId, CancellationToken ct)
    {
        var id = CosmosAccountDocuments.AuxiliaryId(userId, CosmosAccountDocuments.History);
        var stored = await gateway.ReadAsync(userId, id, ct);
        if (stored is null) return new JsonArray();
        CosmosAccountDocuments.RequireIdentity(stored.Body, userId, id, CosmosAccountDocuments.History);
        if (stored.Body["events"] is not JsonArray events) throw new InvalidDataException("Invalid alert history.");
        var result = new JsonArray();
        foreach (var entry in events.Reverse().Take(200))
        {
            if (entry is not JsonObject item || item["id"] is not JsonValue idValue ||
                !idValue.TryGetValue<string>(out var eventId) || string.IsNullOrWhiteSpace(eventId))
                throw new InvalidDataException("Invalid alert event.");
            var safe = new JsonObject();
            foreach (var key in new[] { "id", "type", "metal", "observationDate", "priceInrPerGram", "dipPct", "createdDate", "deliveryStatus" })
            {
                if (!item.ContainsKey(key)) continue;
                if (item[key] is not JsonValue) throw new InvalidDataException("Invalid alert event.");
                safe[key] = item[key]!.DeepClone();
            }
            result.Add(safe);
        }
        return result;
    }
}
