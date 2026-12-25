using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using Xunit;

namespace BullionIQ.Api.Tests;

public sealed class RequestMonitoringTests
{
    private sealed class CaptureLogger : ILogger
    {
        public List<(LogLevel Level, string Message, Exception? Exception)> Entries { get; } = new();
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel level) => true;
        public void Log<TState>(LogLevel level, EventId eventId, TState state, Exception? exception,
            Func<TState, Exception?, string> formatter) => Entries.Add((level, formatter(state, exception), exception));
    }

    private static DefaultHttpContext Context()
    {
        var context = new DefaultHttpContext();
        context.Request.Method = "GET";
        context.Request.Scheme = "https";
        context.Request.Path = "/api/private-person@example.test";
        context.Request.QueryString = new QueryString("?token=private-query");
        context.Request.Headers.Authorization = "Bearer private-token";
        context.Request.Headers[RequestMonitoring.HeaderName] = "untrusted-id";
        context.Response.Body = new MemoryStream();
        return context;
    }

    [Theory]
    [InlineData(200, LogLevel.Information)]
    [InlineData(401, LogLevel.Warning)]
    [InlineData(503, LogLevel.Error)]
    public async Task Request_event_is_bounded_and_correlated(int status, LogLevel level)
    {
        var context = Context();
        var logger = new CaptureLogger();
        context.Request.Method = "PRIVATE-METHOD";
        await RequestMonitoring.InvokeAsync(context, ctx => { ctx.Response.StatusCode = status; return Task.CompletedTask; }, logger);
        var id = context.Response.Headers[RequestMonitoring.HeaderName].ToString();
        Assert.True(Guid.TryParseExact(id, "N", out _));
        Assert.Equal(id, context.TraceIdentifier);
        var entry = Assert.Single(logger.Entries);
        Assert.Equal(level, entry.Level);
        Assert.Null(entry.Exception);
        Assert.Contains(id, entry.Message);
        Assert.Contains("OTHER unmatched", entry.Message);
        Assert.Contains($"status {status}", entry.Message);
        Assert.DoesNotContain("private", entry.Message, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("untrusted-id", entry.Message);
    }

    [Fact]
    public async Task Unhandled_error_is_generic_correlated_and_preserves_security_headers()
    {
        var context = Context();
        var logger = new CaptureLogger();
        var calls = 0;
        await RequestMonitoring.InvokeAsync(context, ctx =>
        {
            calls++;
            ctx.Response.Headers["X-Unsafe"] = "private-token";
            throw new InvalidOperationException("private-token\nprivate-path");
        }, logger);
        Assert.Equal(1, calls);
        Assert.Equal(500, context.Response.StatusCode);
        Assert.Equal("application/problem+json", context.Response.ContentType);
        Assert.Equal("no-store", context.Response.Headers.CacheControl.ToString());
        Assert.Equal("DENY", context.Response.Headers["X-Frame-Options"].ToString());
        Assert.False(context.Response.Headers.ContainsKey("X-Unsafe"));
        context.Response.Body.Position = 0;
        using var body = await JsonDocument.ParseAsync(context.Response.Body);
        Assert.Equal(500, body.RootElement.GetProperty("status").GetInt32());
        Assert.Equal(context.TraceIdentifier, body.RootElement.GetProperty("correlationId").GetString());
        Assert.DoesNotContain("private", body.RootElement.GetRawText());
        var entry = Assert.Single(logger.Entries);
        Assert.Equal(LogLevel.Error, entry.Level);
        Assert.Null(entry.Exception);
        Assert.Contains("unhandled_error", entry.Message);
        Assert.DoesNotContain("private", entry.Message);
    }

    [Fact]
    public async Task Client_cancellation_is_not_server_failure()
    {
        var context = Context();
        using var cancellation = new CancellationTokenSource();
        context.RequestAborted = cancellation.Token;
        cancellation.Cancel();
        var logger = new CaptureLogger();
        await RequestMonitoring.InvokeAsync(context, _ => Task.FromCanceled(cancellation.Token), logger);
        var entry = Assert.Single(logger.Entries);
        Assert.Equal(LogLevel.Information, entry.Level);
        Assert.Contains("status 499", entry.Message);
        Assert.Contains("client_cancelled", entry.Message);
        Assert.Null(entry.Exception);
        Assert.Equal(0, context.Response.Body.Length);
    }
}
