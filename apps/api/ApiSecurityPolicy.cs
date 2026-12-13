namespace BullionIQ.Api;

public static class ApiSecurityPolicy
{
    public static bool IsOrigin(string? value, bool allowLoopbackHttp)
    {
        if (string.IsNullOrWhiteSpace(value) || !Uri.TryCreate(value, UriKind.Absolute, out var uri))
            return false;
        if (uri.Scheme != Uri.UriSchemeHttps &&
            !(allowLoopbackHttp && uri.Scheme == Uri.UriSchemeHttp && uri.IsLoopback))
            return false;
        return string.IsNullOrEmpty(uri.UserInfo) &&
            uri.HostNameType != UriHostNameType.Unknown &&
            string.Equals(value, uri.GetLeftPart(UriPartial.Authority), StringComparison.Ordinal);
    }

    public static async Task<bool> CheckReadyAsync(Func<CancellationToken, Task> probe, CancellationToken requestAborted)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(requestAborted);
        timeout.CancelAfter(TimeSpan.FromSeconds(3));
        try
        {
            await probe(timeout.Token).WaitAsync(timeout.Token);
            return true;
        }
        catch (Exception) when (!requestAborted.IsCancellationRequested)
        {
            return false;
        }
    }
}
