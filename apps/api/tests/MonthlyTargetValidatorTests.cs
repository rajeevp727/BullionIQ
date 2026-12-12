using System.Text.Json.Nodes;
using BullionIQ.Api;
using Xunit;
namespace BullionIQ.Api.Tests;
public class MonthlyTargetValidatorTests
{
    [Theory]
    [InlineData("0")]
    [InlineData("2.5")]
    [InlineData("100000")]
    [InlineData("200")]
    public void AcceptsValidTargets(string json) =>
        Assert.True(MonthlyTargetValidator.IsValid(JsonNode.Parse(json)));

    [Theory]
    [InlineData("-1")]
    [InlineData("100000.1")]
    [InlineData("null")]
    [InlineData("true")]
    [InlineData("\"200\"")]
    [InlineData("{}")]
    [InlineData("[]")]
    [InlineData("1e100")]
    public void RejectsInvalidTargets(string json) =>
        Assert.False(MonthlyTargetValidator.IsValid(JsonNode.Parse(json)));
}
