using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using BullionIQ.Api;
using Xunit;

namespace BullionIQ.Api.Tests;

public sealed class AlertPreferencesTests
{
    [Theory]
    [InlineData(0, false)]
    [InlineData(-1, false)]
    [InlineData(0.1, true)]
    [InlineData(100, true)]
    [InlineData(100.1, false)]
    public void Validates_threshold_boundaries(double threshold, bool expected)
    {
        var prefs = AlertPreferences.Defaults();
        prefs["gold"]!["dipPct"] = threshold;
        Assert.Equal(expected, AlertPreferences.TryNormalize(prefs, out _));
    }

    [Fact]
    public void Defaults_are_opt_in_and_untrusted_fields_are_removed()
    {
        var prefs = AlertPreferences.Defaults();
        Assert.False(prefs["gold"]!["enabled"]!.GetValue<bool>());
        Assert.False(prefs["silver"]!["enabled"]!.GetValue<bool>());
        Assert.False(prefs["monthlyReminder"]!.GetValue<bool>());
        prefs["userId"] = "other-account";
        Assert.True(AlertPreferences.TryNormalize(prefs, out var normalized));
        Assert.False(normalized.ContainsKey("userId"));
        prefs["monthlyReminder"] = "true";
        Assert.False(AlertPreferences.TryNormalize(prefs, out _));
        Assert.False(AlertPreferences.TryNormalize(null, out _));
    }

    [Fact]
    public void Delivery_consent_is_explicit_and_untrusted_recipient_is_removed()
    {
        var prefs = AlertPreferences.Defaults();
        Assert.False(prefs["emailDelivery"]!.GetValue<bool>());
        prefs.Remove("emailDelivery");
        Assert.True(AlertPreferences.TryNormalize(prefs, out var legacy));
        Assert.False(legacy["emailDelivery"]!.GetValue<bool>());
        prefs["emailDelivery"] = true;
        prefs["verifiedDeliveryEmail"] = "attacker@example.test";
        Assert.True(AlertPreferences.TryNormalize(prefs, out var saved));
        Assert.True(saved["emailDelivery"]!.GetValue<bool>());
        Assert.False(saved.ContainsKey("verifiedDeliveryEmail"));
        prefs["emailDelivery"] = "true";
        Assert.False(AlertPreferences.TryNormalize(prefs, out _));
    }

    [Theory]
    [InlineData("alice@example.test", true, true)]
    [InlineData("alice@example.test", false, false)]
    [InlineData("alice@example.test,bob@example.test", true, false)]
    [InlineData("a@example.test\n", true, false)]
    [InlineData("Alice <alice@example.test>", true, false)]
    [InlineData("", true, false)]
    public void Verified_identity_must_be_explicit_and_valid(string email, bool verified, bool expected)
    {
        var identity = new JsonObject { ["email"] = email, ["emailVerified"] = verified };
        Assert.Equal(expected ? email : null, AlertPreferences.VerifiedDeliveryEmail(identity));
        identity.Remove("emailVerified");
        Assert.Null(AlertPreferences.VerifiedDeliveryEmail(identity));
        identity["emailVerified"] = "true";
        Assert.Null(AlertPreferences.VerifiedDeliveryEmail(identity));
    }

    [Fact]
    public async Task History_is_isolated_and_bounded()
    {
        var directory = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(directory);
        try
        {
            var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes("alice"))).ToLowerInvariant();
            var path = Path.Combine(directory, hash + ".alerts.json");
            var events = new JsonArray();
            for (var i = 0; i < 205; i++) events.Add(new JsonObject { ["id"] = i });
            var doc = new JsonObject { ["accountId"] = "alice", ["events"] = events };
            await File.WriteAllTextAsync(path, doc.ToJsonString());
            Assert.Empty(await AlertPreferences.ReadHistoryAsync(directory, "bob"));
            var result = await AlertPreferences.ReadHistoryAsync(directory, "alice");
            Assert.Equal(200, result.Count);
            Assert.Equal(204, result[0]!["id"]!.GetValue<int>());
            doc["accountId"] = "bob";
            await File.WriteAllTextAsync(path, doc.ToJsonString());
            await Assert.ThrowsAsync<InvalidDataException>(() => AlertPreferences.ReadHistoryAsync(directory, "alice"));
        }
        finally { Directory.Delete(directory, true); }
    }
}
