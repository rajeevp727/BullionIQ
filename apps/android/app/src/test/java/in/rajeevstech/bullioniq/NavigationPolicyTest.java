package in.rajeevstech.bullioniq;
import org.junit.Test;
import static org.junit.Assert.*;

public class NavigationPolicyTest {
    private static final String SITE = "https://example.test/";
    @Test public void permitsOnlyExactHttpsOrigin() {
        assertTrue(NavigationPolicy.allows(SITE, "https://example.test/dashboard?tab=market#now"));
        assertTrue(NavigationPolicy.allows(SITE, "https://example.test:443/"));
        for (String url : new String[]{"http://example.test/", "https://example.test.evil.test/", "https://example.test@evil.test/",
                "https://evil.test/", "https://example.test:8443/", "file:///data/private", "content://data/x",
                "javascript:alert(1)", "https://example.test:/", "about:blank", "https://auth.trisend.rajeevstech.in/auth/google/login"}) {
            assertFalse(url, NavigationPolicy.allows(SITE, url));
        }
        assertFalse(NavigationPolicy.allows("", SITE));
    }
}
