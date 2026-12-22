using System.Net.Http.Headers;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http;

namespace BullionIQ.Api;

public static class BullionIqIdentityResolver
{
    public static async Task<(string UserId, string Email)?> ResolveAsync(
        HttpContext context, IHttpClientFactory clients, string triSendBase)
    {
        var identity = await ResolveDeliveryIdentityAsync(context, clients, triSendBase);
        return identity is null ? null : (identity.Value.UserId, identity.Value.Email);
    }

    public static async Task<(string UserId, string Email, string? VerifiedDeliveryEmail)?> ResolveDeliveryIdentityAsync(
        HttpContext context, IHttpClientFactory clients, string triSendBase)
    {
        var values = context.Request.Headers.Authorization;
        if (values.Count != 1) return null;
        var authorization = values.ToString();
        if (!AuthenticationHeaderValue.TryParse(authorization, out var header) ||
            !string.Equals(header.Scheme, "Bearer", StringComparison.OrdinalIgnoreCase) ||
            string.IsNullOrWhiteSpace(header.Parameter) || header.Parameter.Any(char.IsWhiteSpace) || header.Parameter.Contains(',')) return null;

        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, triSendBase.TrimEnd('/') + "/auth/me");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", header.Parameter);
            using var response = await clients.CreateClient("trisend").SendAsync(request, context.RequestAborted);
            if (!response.IsSuccessStatusCode) return null;

            var json = JsonNode.Parse(await response.Content.ReadAsStringAsync(context.RequestAborted)) as JsonObject;
            if (json is null) return null;
            if (json.ContainsKey("user") && json["user"] is not JsonObject) return null;
            var identity = json["user"] as JsonObject ?? json;
            var id = ReadString(identity["userId"]) ?? ReadString(identity["id"]) ?? ReadString(identity["sub"]);
            var email = ReadString(identity["email"]) ?? "";
            var appId = ReadString(identity["appId"]) ?? ReadString(identity["app"]);
            var role = ReadString(identity["role"]);

            if (!string.Equals(appId, "bullioniq", StringComparison.Ordinal) ||
                !string.Equals(role, "BullionIQ", StringComparison.Ordinal) ||
                string.IsNullOrWhiteSpace(id)) return null;

            return (id, email, AlertPreferences.VerifiedDeliveryEmail(identity));
        }
        catch (HttpRequestException) { return null; }
        catch (TaskCanceledException) { return null; }
        catch (System.Text.Json.JsonException) { return null; }
    }

    private static string? ReadString(JsonNode? node) =>
        node is JsonValue value && value.TryGetValue<string>(out var result) ? result : null;
}
