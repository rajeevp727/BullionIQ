using System.Net;
using BullionIQ.Api;
using Microsoft.AspNetCore.Http;
using Xunit;

namespace BullionIQ.Api.Tests;

public class BullionIqIdentityResolverTests
{
    private sealed class Handler(Func<HttpRequestMessage, HttpResponseMessage> send) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
            => Task.FromResult(send(request));
    }

    private sealed class Factory(HttpMessageHandler handler) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(handler, disposeHandler: false);
    }

    private static DefaultHttpContext Context(string? authorization)
    {
        var context = new DefaultHttpContext();
        if (authorization is not null) context.Request.Headers.Authorization = authorization;
        return context;
    }

    private static HttpResponseMessage Json(string json, HttpStatusCode status = HttpStatusCode.OK)
        => new(status) { Content = new StringContent(json) };

    [Theory]
    [InlineData(null)]
    [InlineData("Basic abc")]
    [InlineData("Bearer ")]
    public async Task Rejects_missing_or_non_bearer_authorization(string? authorization)
    {
        var result = await BullionIqIdentityResolver.ResolveAsync(Context(authorization), new Factory(new Handler(_ => Json("{}"))), "https://trisend.example");
        Assert.Null(result);
    }

    [Theory]
    [InlineData("{\"id\":\"u1\",\"email\":\"a@b.com\",\"appId\":\"other\",\"role\":\"BullionIQ\"}")]
    [InlineData("{\"id\":\"u1\",\"email\":\"a@b.com\",\"appId\":\"bullioniq\",\"role\":\"User\"}")]
    [InlineData("{\"email\":\"a@b.com\",\"appId\":\"bullioniq\",\"role\":\"BullionIQ\"}")]
    [InlineData("not-json")]
    public async Task Rejects_wrong_application_role_missing_user_or_malformed_identity(string body)
    {
        var result = await BullionIqIdentityResolver.ResolveAsync(Context("Bearer token"), new Factory(new Handler(_ => Json(body))), "https://trisend.example");
        Assert.Null(result);
    }

    [Fact]
    public async Task Accepts_only_bullioniq_identity_and_forwards_bearer_token()
    {
        HttpRequestMessage? captured = null;
        var factory = new Factory(new Handler(request =>
        {
            captured = request;
            return Json("{\"id\":\"user-42\",\"email\":\"user@example.com\",\"appId\":\"bullioniq\",\"role\":\"BullionIQ\"}");
        }));

        var result = await BullionIqIdentityResolver.ResolveAsync(Context("Bearer secret-token"), factory, "https://trisend.example/");

        Assert.Equal(("user-42", "user@example.com"), result);
        Assert.Equal("Bearer", captured!.Headers.Authorization!.Scheme);
        Assert.Equal("secret-token", captured.Headers.Authorization.Parameter);
        Assert.Equal("https://trisend.example/auth/me", captured.RequestUri!.ToString());
    }

    [Fact]
    public async Task Rejects_upstream_unauthorized_or_server_failure()
    {
        foreach (var status in new[] { HttpStatusCode.Unauthorized, HttpStatusCode.ServiceUnavailable })
        {
            var result = await BullionIqIdentityResolver.ResolveAsync(Context("Bearer token"), new Factory(new Handler(_ => Json("{}", status))), "https://trisend.example");
            Assert.Null(result);
        }
    }

    [Fact]
    public async Task Ignores_client_supplied_user_identity_and_uses_only_validated_trisend_identity()
    {
        var context = Context("Bearer real-session-token");
        context.Request.Headers["X-User-Id"] = "attacker-selected-user";
        context.Request.QueryString = new QueryString("?userId=attacker-query-user");

        var factory = new Factory(new Handler(request =>
        {
            Assert.Equal("Bearer", request.Headers.Authorization!.Scheme);
            Assert.Equal("real-session-token", request.Headers.Authorization.Parameter);
            return Json(@"{""user"":{""userId"":""validated-user"",""email"":""verified@example.com"",""app"":""bullioniq"",""role"":""BullionIQ""}}");
        }));

        var result = await BullionIqIdentityResolver.ResolveAsync(context, factory, "https://trisend.example");

        Assert.Equal(("validated-user", "verified@example.com"), result);
    }

    [Fact]
    public async Task Accepts_supported_subject_identity_shape_from_trisend()
    {
        var factory = new Factory(new Handler(_ =>
            Json(@"{""sub"":""subject-user"",""email"":""subject@example.com"",""appId"":""bullioniq"",""role"":""BullionIQ""}")));

        var result = await BullionIqIdentityResolver.ResolveAsync(Context("Bearer token"), factory, "https://trisend.example");

        Assert.Equal(("subject-user", "subject@example.com"), result);
    }

    [Fact]
    public async Task Rejects_network_failure_and_does_not_trust_missing_identity_fields()
    {
        var networkFailure = new Factory(new Handler(_ => throw new HttpRequestException("upstream unavailable")));
        var result = await BullionIqIdentityResolver.ResolveAsync(Context("Bearer token"), networkFailure, "https://trisend.example");
        Assert.Null(result);

        var missingApplication = new Factory(new Handler(_ =>
            Json(@"{""id"":""user-1"",""email"":""user@example.com"",""role"":""BullionIQ""}")));
        result = await BullionIqIdentityResolver.ResolveAsync(Context("Bearer token"), missingApplication, "https://trisend.example");
        Assert.Null(result);
    }

    [Theory]
    [InlineData("Bearer one, Bearer two")]
    [InlineData("Bearer one two")]
    [InlineData("Basic abc")]
    [InlineData(null)]
    public async Task Malformed_authorization_never_calls_upstream(string? authorization)
    {
        var result = await BullionIqIdentityResolver.ResolveAsync(Context(authorization),
            new Factory(new Handler(_ => throw new InvalidOperationException("Unexpected upstream call"))),
            "https://trisend.example");
        Assert.Null(result);
    }

    [Fact]
    public async Task Duplicate_authorization_headers_are_rejected()
    {
        var context = Context(null);
        context.Request.Headers.Authorization = new Microsoft.Extensions.Primitives.StringValues(new[] { "Bearer one", "Bearer two" });
        var result = await BullionIqIdentityResolver.ResolveAsync(context,
            new Factory(new Handler(_ => throw new InvalidOperationException("Unexpected upstream call"))),
            "https://trisend.example");
        Assert.Null(result);
    }

    [Theory]
    [InlineData("""{"id":123,"appId":"bullioniq","role":"BullionIQ"}""")]
    [InlineData("""{"id":{},"appId":"bullioniq","role":"BullionIQ"}""")]
    [InlineData("""{"id":"u1","appId":"bullioniq","role":"BullionIQ","user":null}""")]
    [InlineData("""{"id":"u1","appId":"bullioniq","role":"BullionIQ","user":[]}""")]
    [InlineData("""{"id":"u1","appId":"bullioniq","role":["BullionIQ"]}""")]
    public async Task Malformed_identity_claims_fail_closed(string body)
    {
        var result = await BullionIqIdentityResolver.ResolveAsync(Context("Bearer token"),
            new Factory(new Handler(_ => Json(body))), "https://trisend.example");
        Assert.Null(result);
    }
    [Theory]
    [InlineData("""{"id":"u1","email":"alice@example.test","appId":"bullioniq","role":"BullionIQ","emailVerified":true}""", "alice@example.test")]
    [InlineData("""{"id":"u1","email":"alice@example.test","appId":"bullioniq","role":"BullionIQ"}""", null)]
    [InlineData("""{"id":"u1","email":"alice@example.test","appId":"bullioniq","role":"BullionIQ","emailVerified":false}""", null)]
    public async Task Resolves_delivery_identity_only_from_explicit_trisend_verification(string body, string? expected)
    {
        var context = Context("Bearer token");
        context.Request.Headers["X-Verified-Email"] = "attacker@example.test";
        var result = await BullionIqIdentityResolver.ResolveDeliveryIdentityAsync(context,
            new Factory(new Handler(_ => Json(body))), "https://trisend.example");
        Assert.NotNull(result);
        Assert.Equal(expected, result!.Value.VerifiedDeliveryEmail);
    }
}
