package in.rajeevstech.bullioniq;

import org.junit.Test;
import static org.junit.Assert.*;

public class SiteUrlTest {
    @Test public void permitsCanonicalHttpsWebsite() {
        for (String value : new String[]{"https://example.com/bullioniq/", "https://example.com", "https://site.example.test:8443/app",
            "https://example.com/", "https://xn--example-1za.test/portfolio", "https://EXAMPLE.com/app", "https://example.com:443/a_b-2.~"})
            assertTrue(value, SiteUrl.isValid(value));
    }

    @Test public void rejectsUnsafeOrIncompleteUrls() {
        for (String value : new String[]{"", "http://example.com", "javascript:alert(1)", "https://user@example.com",
            "https://example.com?token=x", "https://example.com/#x", "https:///path", "https://example.com:99999",
            "https://example.com:0", "https://example.com:", "https://example.com:0443", "https://localhost",
            "https://127.0.0.1", "https://[::1]", "https://example.com.", "https://-bad.test", "https://example.com/a/../b",
            "https://example.com/./a", "https://example.com/%2e%2e", "https://example.com//a", "https://example.com/a%20b",
            "https://example.com/a\\b", "https://example.com\n", " https://example.com", "https://example.com/" + "a".repeat(2048)})
            assertFalse(value, SiteUrl.isValid(value));
        assertFalse(SiteUrl.isValid(null));
    }
}
