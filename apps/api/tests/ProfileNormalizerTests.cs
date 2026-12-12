using System.Text.Json.Nodes;
using BullionIQ.Api;
using Xunit;

namespace BullionIQ.Api.Tests;

public class ProfileNormalizerTests
{
    [Fact]
    public void PreservesValidProfile()
    {
        var result = ProfileNormalizer.Normalize(new JsonObject { ["name"] = " Test User ", ["dob"] = "2000-02-29" });
        Assert.Equal("Test User", result["name"]?.ToString());
        Assert.Equal("2000-02-29", result["dob"]?.ToString());
    }

    [Theory]
    [InlineData("2026-02-29")]
    [InlineData("0000-01-01")]
    [InlineData("2026-04-31")]
    [InlineData("")]
    public void InvalidDateBecomesNull(string dob)
    {
        Assert.Null(ProfileNormalizer.Normalize(new JsonObject { ["dob"] = dob })["dob"]);
    }

    [Fact]
    public void HandlesInvalidTypesAndNameLimit()
    {
        var result = ProfileNormalizer.Normalize(new JsonObject { ["name"] = new JsonObject(), ["dob"] = 123 });
        Assert.Equal("", result["name"]?.ToString());
        Assert.Null(result["dob"]);
        Assert.Equal(100, ProfileNormalizer.Normalize(new JsonObject { ["name"] = new string('x',101) })["name"]!.ToString().Length);
    }
}
