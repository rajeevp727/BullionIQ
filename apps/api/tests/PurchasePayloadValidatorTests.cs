using System.Text.Json.Nodes;
using BullionIQ.Api;
using Xunit;

namespace BullionIQ.Api.Tests;

public class PurchasePayloadValidatorTests
{
    private static JsonObject Purchase(string id = "p1") => new()
    {
        ["id"] = id,
        ["metal"] = "gold",
        ["date"] = "2026-11-28",
        ["weightGrams"] = 1,
        ["totalPaid"] = 10000
    };

    [Fact]
    public void Accepts_valid_purchase_and_preserves_record()
    {
        var input = new JsonArray(Purchase());
        var valid = PurchasePayloadValidator.TryValidate(input, out var output, out var error);
        Assert.True(valid, error);
        Assert.Single(output);
        Assert.Equal("p1", output[0]?["id"]?.ToString());
    }

    [Theory]
    [InlineData("metal")]
    [InlineData("date")]
    [InlineData("weight")]
    [InlineData("paid")]
    [InlineData("id")]
    public void Rejects_invalid_purchase_without_silently_dropping_it(string field)
    {
        var purchase = Purchase();
        switch (field)
        {
            case "metal": purchase["metal"] = "platinum"; break;
            case "date": purchase["date"] = "28-11-2026"; break;
            case "weight": purchase["weightGrams"] = 0; break;
            case "paid": purchase["totalPaid"] = -1; break;
            case "id": purchase["id"] = ""; break;
        }

        var valid = PurchasePayloadValidator.TryValidate(new JsonArray(purchase), out var output, out var error);
        Assert.False(valid);
        Assert.Empty(output);
        Assert.NotEmpty(error);
    }

    [Fact]
    public void Rejects_duplicate_ids()
    {
        var valid = PurchasePayloadValidator.TryValidate(new JsonArray(Purchase(), Purchase()), out _, out var error);
        Assert.False(valid);
        Assert.Contains("Duplicate", error);
    }

    [Fact]
    public void Rejects_non_object_entries_and_too_many_records()
    {
        Assert.False(PurchasePayloadValidator.TryValidate(new JsonArray(JsonValue.Create("bad")), out _, out _));
        var oversized = new JsonArray();
        for (var i = 0; i <= PurchasePayloadValidator.MaximumPurchases; i++)
            oversized.Add(Purchase($"p{i}"));
        Assert.False(PurchasePayloadValidator.TryValidate(oversized, out _, out _));
    }

    [Theory]
    [InlineData("0.001", true)]
    [InlineData("100000", true)]
    [InlineData("0.0001", false)]
    [InlineData("0.0011", false)]
    [InlineData("100001", false)]
    public void Validates_weight_boundary(string weight, bool expected)
    {
        var purchase = Purchase();
        purchase["weightGrams"] = JsonNode.Parse(weight);
        Assert.Equal(expected, PurchasePayloadValidator.TryValidate(new JsonArray(purchase), out _, out _));
    }
}
