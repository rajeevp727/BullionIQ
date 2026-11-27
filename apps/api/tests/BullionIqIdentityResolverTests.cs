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
}
