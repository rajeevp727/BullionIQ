using System.Globalization;
using System.Text.Json.Nodes;

namespace BullionIQ.Api;

public static class PurchasePayloadValidator
{
    public const int MaximumPurchases = 5000;
    public const int MaximumIdLength = 100;

    public static bool TryValidate(JsonArray? purchases, out JsonArray validated, out string error)
    {
        validated = new JsonArray();
        error = string.Empty;

        if (purchases is null)
        {
            error = "Purchases must be an array.";
            return false;
        }

        if (purchases.Count > MaximumPurchases)
        {
            error = $"Purchases cannot contain more than {MaximumPurchases} records.";
            return false;
        }

        var ids = new HashSet<string>(StringComparer.Ordinal);
        foreach (var item in purchases)
        {
            if (item is not JsonObject purchase)
                return Fail("Every purchase must be an object.", out validated, out error);

            var id = purchase["id"]?.ToString()?.Trim();
            var metal = purchase["metal"]?.ToString();
            var date = purchase["date"]?.ToString();
            if (string.IsNullOrWhiteSpace(id) || id.Length > MaximumIdLength)
                return Fail("Each purchase needs an ID of 1 to 100 characters.", out validated, out error);
            if (!ids.Add(id))
                return Fail($"Duplicate purchase ID: {id}.", out validated, out error);
            if (metal is not ("gold" or "silver"))
                return Fail($"Purchase {id} has an unsupported metal.", out validated, out error);
            if (!DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _))
                return Fail($"Purchase {id} must have a valid date in yyyy-MM-dd format.", out validated, out error);
            if (!decimal.TryParse(purchase["weightGrams"]?.ToString(), NumberStyles.Number, CultureInfo.InvariantCulture, out var weight) ||
                weight < 0.001m || weight > 100000 || decimal.Round(weight, 3) != weight)
                return Fail($"Purchase {id} must have a weight between 0.001 and 100,000 grams with at most three decimal places.", out validated, out error);
            if (!decimal.TryParse(purchase["totalPaid"]?.ToString(), NumberStyles.Number, CultureInfo.InvariantCulture, out var paid) ||
                paid < 0 || paid > 1_000_000_000)
                return Fail($"Purchase {id} must have a total paid amount between 0 and 1,000,000,000 INR.", out validated, out error);

            validated.Add(purchase.DeepClone());
        }

        return true;
    }

    private static bool Fail(string message, out JsonArray validated, out string error)
    {
        validated = new JsonArray();
        error = message;
        return false;
    }
}
