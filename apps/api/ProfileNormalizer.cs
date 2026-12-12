using System.Text.Json.Nodes;
using System.Globalization;

namespace BullionIQ.Api;

public static class ProfileNormalizer
{
    public static JsonObject Normalize(JsonObject profile)
    {
        var name = ReadString(profile["name"]).Trim();
        var dob = ReadString(profile["dob"]);
        return new JsonObject
        {
            ["name"] = name[..Math.Min(name.Length, 100)],
            ["dob"] = DateOnly.TryParseExact(dob, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _) ? dob : null
        };
    }

    private static string ReadString(JsonNode? node) =>
        node is JsonValue value && value.TryGetValue<string>(out var text) ? text ?? "" : "";
}
