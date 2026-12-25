using System.Diagnostics;
using System.Text.Json;
using Microsoft.AspNetCore.Routing;

namespace BullionIQ.Api;

// Only server-generated IDs, fixed route templates/methods, status and duration
// enter the request log. Never pass exception objects, URLs, bodies or credentials.
public static class RequestMonitoring
{
    public const string HeaderName = "X-Correlation-ID";

    public static async Task InvokeAsync(HttpContext context, RequestDelegate next, ILogger logger)
    {
        var id = Guid.NewGuid().ToString("N");
        context.TraceIdentifier = id;
        var started = Stopwatch.GetTimestamp();
        var method = context.Request.Method switch
        {
            "GET" => "GET", "PUT" => "PUT", "POST" => "POST", "DELETE" => "DELETE",
            "HEAD" => "HEAD", "OPTIONS" => "OPTIONS", "PATCH" => "PATCH", _ => "OTHER"
        };
        // OnStarting also survives a response clear during error recovery.
        context.Response.Headers[HeaderName] = id;
        context.Response.OnStarting(() =>
        {
            context.Response.Headers[HeaderName] = id;
            return Task.CompletedTask;
        });

        string outcome = "completed";
        int? statusOverride = null;
        try
        {
            await next(context);
        }
        catch (OperationCanceledException) when (context.RequestAborted.IsCancellationRequested)
        {
            // Client disconnect is not a dependency/server failure.
            outcome = "client_cancelled";
            statusOverride = 499; // Log-only classification, not an HTTP response.
            context.Abort();
        }
        catch (Exception)
        {
            statusOverride = 500;
            outcome = "unhandled_error";
            if (context.Response.HasStarted)
            {
                outcome = "response_aborted";
                context.Abort();
            }
            else
            {
                // Do not re-execute the request or emit exception details.
                context.Response.Clear();
                WriteSecurityHeaders(context);
                context.Response.Headers[HeaderName] = id;
                context.Response.StatusCode = 500;
                context.Response.ContentType = "application/problem+json";
                try
                {
                    await context.Response.WriteAsync(JsonSerializer.Serialize(new
                    {
                        title = "An unexpected error occurred.",
                        status = 500,
                        correlationId = id
                    }), context.RequestAborted);
                }
                catch (Exception) // Response delivery failure; never log the thrown object.
                {
                    outcome = "response_aborted";
                    context.Abort();
                }
            }
        }
        finally
        {
            var route = (context.GetEndpoint() as RouteEndpoint)?.RoutePattern.RawText ?? "unmatched";
            var status = statusOverride ?? context.Response.StatusCode;
            var level = status >= 500 ? LogLevel.Error : status >= 400 && status != 499 ? LogLevel.Warning : LogLevel.Information;
            logger.Log(level, new EventId(7701, "ApiRequest"),
                "API request {CorrelationId} {Method} {Route} status {StatusCode} outcome {Outcome} elapsed {ElapsedMs}ms",
                id, method, route, status, outcome, Stopwatch.GetElapsedTime(started).TotalMilliseconds);
        }
    }

    public static void WriteSecurityHeaders(HttpContext context)
    {
        if (context.Request.Path.StartsWithSegments("/api") || context.Request.Path.StartsWithSegments("/health"))
            context.Response.Headers["Cache-Control"] = "no-store";
        context.Response.Headers["X-Content-Type-Options"] = "nosniff";
        context.Response.Headers["Referrer-Policy"] = "no-referrer";
        context.Response.Headers["X-Frame-Options"] = "DENY";
        context.Response.Headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
        context.Response.Headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'";
        if (context.Request.IsHttps)
            context.Response.Headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
    }
}
