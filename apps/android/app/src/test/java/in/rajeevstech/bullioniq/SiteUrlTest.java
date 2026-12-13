package in.rajeevstech.bullioniq;
import org.junit.Test;
import static org.junit.Assert.*;
public class SiteUrlTest {
    @Test public void permitsHttpsWebsite() {
        assertTrue(SiteUrl.isValid("https://example.com/bullioniq/"));
        assertTrue(SiteUrl.isValid("https://example.com"));
    }
    @Test public void rejectsUnsafeOrIncompleteUrls() {
        for (String url : new String[]{"", "http://example.com", "javascript:alert(1)", "https://user@example.com", "https://example.com?token=x", "https://example.com/#x", "https:///path", "https://example.com:99999", "https://example.com:0"}) assertFalse(url, SiteUrl.isValid(url));
        assertFalse(SiteUrl.isValid(null));
    }
}
