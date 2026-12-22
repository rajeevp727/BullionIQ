using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace BullionIQ.Api;

public static class AlertPreferences
{
    public static JsonObject Defaults() => new()
    {
        ["gold"] = new JsonObject { ["enabled"] = false, ["dipPct"] = 5d },
        ["silver"] = new JsonObject { ["enabled"] = false, ["dipPct"] = 5d },
        ["monthlyReminder"] = false,
        ["emailDelivery"] = false
    };

    public static bool TryNormalize(JsonNode? input, out JsonObject result)
    {
        result = Defaults();
        if (input is not JsonObject source ||
            source["monthlyReminder"] is not JsonValue monthly ||
            !monthly.TryGetValue<bool>(out var reminder)) return false;
        var emailDelivery = false;
        if (source.ContainsKey("emailDelivery") &&
            (source["emailDelivery"] is not JsonValue emailOptIn || !emailOptIn.TryGetValue<bool>(out emailDelivery))) return false;
        var normalized = new JsonObject { ["monthlyReminder"] = reminder, ["emailDelivery"] = emailDelivery };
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

    // A mailbox string alone does not prove ownership. Only an explicit verification
    // assertion from the authenticated TriSend /auth/me response permits delivery.
    public static string? VerifiedDeliveryEmail(JsonObject identity)
    {
        if (identity["emailVerified"] is not JsonValue verified || !verified.TryGetValue<bool>(out var value) || !value ||
            identity["email"] is not JsonValue mailbox || !mailbox.TryGetValue<string>(out var email) || email.Length > 254)
            return null;
        var parts = email.Split('@');
        if (parts.Length != 2 || parts[0].Length is < 1 or > 64 ||
            parts[0].StartsWith('.') || parts[0].EndsWith('.') || parts[0].Contains("..", StringComparison.Ordinal) ||
            !Regex.IsMatch(parts[0], @"\A[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~.]+\z") ||
            !Regex.IsMatch(parts[1], @"\A(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\z"))
            return null;
        return email;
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
