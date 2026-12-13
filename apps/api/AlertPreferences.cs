using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;

namespace BullionIQ.Api;

public static class AlertPreferences
{
    public static JsonObject Defaults() => new()
    {
        ["gold"] = new JsonObject { ["enabled"] = false, ["dipPct"] = 5d },
        ["silver"] = new JsonObject { ["enabled"] = false, ["dipPct"] = 5d },
        ["monthlyReminder"] = false
    };

    public static bool TryNormalize(JsonNode? input, out JsonObject result)
    {
        result = Defaults();
        if (input is not JsonObject source ||
            source["monthlyReminder"] is not JsonValue monthly ||
            !monthly.TryGetValue<bool>(out var reminder)) return false;
        var normalized = new JsonObject { ["monthlyReminder"] = reminder };
        foreach (var metal in new[] { "gold", "silver" })
        {
            if (source[metal] is not JsonObject rule ||
                rule["enabled"] is not JsonValue enabled ||
                !enabled.TryGetValue<bool>(out var active) ||
                rule["dipPct"] is not JsonValue threshold ||
                !threshold.TryGetValue<double>(out var dip) ||
                !double.IsFinite(dip) || dip <= 0 || dip > 100) return false;
            normalized[metal] = new JsonObject { ["enabled"] = active, ["dipPct"] = dip };
        }
        result = normalized;
        return true;
    }

    public static async Task<JsonArray> ReadHistoryAsync(string directory, string userId, CancellationToken ct = default)
    {
        var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(UserDataPartition.ForUser(userId)))).ToLowerInvariant();
        var file = Path.Combine(directory, hash + ".alerts.json");
        string raw;
        try { raw = await File.ReadAllTextAsync(file, ct); }
        catch (FileNotFoundException) { return new JsonArray(); }
        catch (DirectoryNotFoundException) { return new JsonArray(); }
        var envelope = JsonNode.Parse(raw) as JsonObject;
        if (envelope?["accountId"] is not JsonValue account ||
            !account.TryGetValue<string>(out var owner) || owner != userId ||
            envelope["events"] is not JsonArray events)
            throw new InvalidDataException("Invalid alert history.");
        return new JsonArray(events.Reverse().Take(200).Select(x => x?.DeepClone()).ToArray());
    }
}
