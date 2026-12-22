package in.rajeevstech.bullioniq;

import org.junit.Test;
import java.util.ArrayList;
import java.util.List;
import static org.junit.Assert.*;

public class BrowserLaunchTest {
    private static final String SITE = "https://bullioniq.example.test/app";

    @Test public void validConfigurationUsesCustomTabWithoutFallback() {
        List<String> opened = new ArrayList<>();
        assertEquals(BrowserLaunch.Result.CUSTOM_TAB, BrowserLaunch.open(SITE, url -> {
            opened.add(url); return true;
        }, url -> { fail("unexpected fallback"); return false; }));
        assertEquals(List.of(SITE), opened);
    }

    @Test public void fallbackUsesExactlyTheSameConfiguredLocation() {
        List<String> opened = new ArrayList<>();
        assertEquals(BrowserLaunch.Result.SYSTEM_BROWSER, BrowserLaunch.open(SITE, url -> {
            opened.add(url); return false;
        }, url -> { opened.add(url); return true; }));
        assertEquals(List.of(SITE, SITE), opened);
    }

    @Test public void noHandlerAndUnsafeConfigurationFailClosed() {
        assertEquals(BrowserLaunch.Result.UNAVAILABLE, BrowserLaunch.open(SITE, url -> false, url -> false));
        for (String unsafe : new String[]{"", null, "http://example.test", "https://evil.test/?token=secret"}) {
            assertEquals(BrowserLaunch.Result.INVALID, BrowserLaunch.open(unsafe,
                url -> { fail("invalid custom tab"); return false; },
                url -> { fail("invalid fallback"); return false; }));
        }
    }
}
