using System.Net.Http.Headers;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http;

namespace BullionIQ.Api;

public static class BullionIqIdentityResolver
{
    public static async Task<(string UserId, string Email)?> ResolveAsync(
        HttpContext context, IHttpClientFactory clients, string triSendBase)
    {
        var authorization = context.Request.Headers.Authorization.ToString();
        if (!AuthenticationHeaderValue.TryParse(authorization, out var header) ||
            !string.Equals(header.Scheme, "Bearer", StringComparison.OrdinalIgnoreCase) ||
            string.IsNullOrWhiteSpace(header.Parameter)) return null;

        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, triSendBase.TrimEnd('/') + "/auth/me");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", header.Parameter);
            using var response = await clients.CreateClient("trisend").SendAsync(request, context.RequestAborted);
            if (!response.IsSuccessStatusCode) return null;

            var json = JsonNode.Parse(await response.Content.ReadAsStringAsync(context.RequestAborted)) as JsonObject;
            var identity = json?["user"] as JsonObject ?? json;
            var id = identity?["userId"]?.ToString() ?? identity?["id"]?.ToString() ?? identity?["sub"]?.ToString();
            var email = identity?["email"]?.ToString() ?? "";
            var appId = identity?["appId"]?.ToString() ?? identity?["app"]?.ToString();
            var role = identity?["role"]?.ToString();

            if (!string.Equals(appId, "bullioniq", StringComparison.Ordinal) ||
                !string.Equals(role, "BullionIQ", StringComparison.Ordinal) ||
                string.IsNullOrWhiteSpace(id)) return null;

            return (id, email);
        }
        catch (HttpRequestException) { return null; }
        catch (TaskCanceledException) { return null; }
        catch (System.Text.Json.JsonException) { return null; }
    }
}
