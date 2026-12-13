using BullionIQ.Api;
using Xunit;

namespace BullionIQ.Api.Tests;

public class ApiSecurityPolicyTests
{
    [Theory]
    [InlineData("https://bullioniq.example", false, true)]
    [InlineData("https://bullioniq.example:8443", false, true)]
    [InlineData("http://localhost:5173", true, true)]
    [InlineData("http://127.0.0.1:5173", true, true)]
    [InlineData("http://localhost:5173", false, false)]
    [InlineData("http://example.com", true, false)]
    [InlineData("https://example.com/path", false, false)]
    [InlineData("https://example.com/", false, false)]
    [InlineData("https://example.com?x=1", false, false)]
    [InlineData("https://example.com#fragment", false, false)]
    [InlineData("https://user@example.com", false, false)]
    [InlineData("*", false, false)]
    [InlineData("file:///tmp", false, false)]
    [InlineData(null, false, false)]
    public void Origin_policy(string? origin, bool dev, bool expected) =>
        Assert.Equal(expected, ApiSecurityPolicy.IsOrigin(origin, dev));

    [Fact]
    public async Task Successful_probe_is_ready() =>
        Assert.True(await ApiSecurityPolicy.CheckReadyAsync(_ => Task.CompletedTask, CancellationToken.None));

    [Fact]
    public async Task Failed_probe_is_unavailable() =>
        Assert.False(await ApiSecurityPolicy.CheckReadyAsync(_ => throw new IOException("private details"), CancellationToken.None));

    [Fact]
    public async Task Timeout_is_unavailable() =>
        Assert.False(await ApiSecurityPolicy.CheckReadyAsync(ct => Task.Delay(Timeout.Infinite, ct), CancellationToken.None));

    [Fact]
    public async Task Request_cancellation_is_propagated()
    {
        using var cts = new CancellationTokenSource();
        cts.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            ApiSecurityPolicy.CheckReadyAsync(ct => Task.Delay(Timeout.Infinite, ct), cts.Token));
    }
}
