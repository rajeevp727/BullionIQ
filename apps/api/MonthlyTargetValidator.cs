using System.Text.Json;
using System.Text.Json.Nodes;
namespace BullionIQ.Api;
public static class MonthlyTargetValidator
{
    public static bool IsValid(JsonNode? value) =>
        value is JsonValue number && number.GetValueKind() == JsonValueKind.Number &&
        decimal.TryParse(number.ToJsonString(), System.Globalization.NumberStyles.Float,
            System.Globalization.CultureInfo.InvariantCulture, out var target) &&
        target >= 0 && target <= 100000;
}
