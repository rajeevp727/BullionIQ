package in.rajeevstech.bullioniq;

import android.Manifest;
import android.app.UiAutomation;
import android.content.Context;
import android.content.pm.PackageManager;
import android.view.accessibility.AccessibilityNodeInfo;
import androidx.test.platform.app.InstrumentationRegistry;
import android.content.Intent;
import android.net.Uri;
import android.os.SystemClock;
import android.webkit.WebView;
import androidx.test.core.app.ActivityScenario;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public class LauncherInstrumentedTest {
    private static String js(ActivityScenario<MainActivity> scenario, String expression) throws Exception {
        AtomicReference<String> result = new AtomicReference<>();
        CountDownLatch latch = new CountDownLatch(1);
        scenario.onActivity(activity -> {
            WebView view = activity.findViewById(R.id.bullion_workspace);
            assertNotNull(view);
            view.evaluateJavascript(expression, value -> { result.set(value); latch.countDown(); });
        });
        assertTrue("WebView evaluation timed out", latch.await(10, TimeUnit.SECONDS));
        return result.get();
    }

    private static void awaitExpression(ActivityScenario<MainActivity> scenario, String expression, long timeout) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + timeout;
        while (SystemClock.elapsedRealtime() < deadline) {
            if ("true".equals(js(scenario, expression))) return;
            SystemClock.sleep(500);
        }
        fail("Expected BullionIQ workspace view did not render inside the activity");
    }
    private static void awaitDashboard(ActivityScenario<MainActivity> scenario) throws Exception {
        awaitExpression(scenario, "Boolean(document.body && (document.body.innerText.includes('Metal watchlist') || document.querySelector('.overview-summary')))", 90_000);
    }

    private static void markExistingLaunch() {
        Context context = ApplicationProvider.getApplicationContext();
        context.getSharedPreferences("market-city", 0).edit()
            .putBoolean("attempted", true).putString("city", "hyderabad").commit();
    }

    private static boolean denyLocationPrompt() {
        UiAutomation automation = InstrumentationRegistry.getInstrumentation().getUiAutomation();
        long deadline = SystemClock.elapsedRealtime() + 15000;
        while (SystemClock.elapsedRealtime() < deadline) {
            AccessibilityNodeInfo root = automation.getRootInActiveWindow();
            if (root != null) {
                for (String id : new String[]{"com.android.permissioncontroller:id/permission_deny_button",
                        "com.google.android.permissioncontroller:id/permission_deny_button"}) {
                    for (AccessibilityNodeInfo node : root.findAccessibilityNodeInfosByViewId(id)) {
                        if (node.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true;
                    }
                }
                for (AccessibilityNodeInfo node : root.findAccessibilityNodeInfosByText("Don't allow")) {
                    if (node.isClickable() && node.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true;
                }
            }
            SystemClock.sleep(250);
        }
        return false;
    }

    @Test public void freshLaunchKeepsWorkspaceUnloadedUntilLocationSetupCompletes() throws Exception {
        if (!SiteUrl.isValid(BuildConfig.SITE_URL)) return;
        Context context = ApplicationProvider.getApplicationContext();
        context.getSharedPreferences("market-city", 0).edit().clear().commit();
        boolean alreadyGranted = context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            scenario.onActivity(activity -> {
                assertNotNull(activity.findViewById(R.id.bullion_intro_view));
                WebView view = activity.findViewById(R.id.bullion_workspace);
                assertNull("Workspace loaded before first-launch permission", view.getUrl());
                assertFalse(context.getSharedPreferences("market-city", 0).getBoolean("attempted", false));
            });
            if (!alreadyGranted) assertTrue("Expected native location permission after splash", denyLocationPrompt());
            awaitDashboard(scenario);
            scenario.onActivity(activity -> {
                assertNull(activity.findViewById(R.id.bullion_intro_view));
                assertTrue(context.getSharedPreferences("market-city", 0).getBoolean("attempted", false));
                if (!alreadyGranted)
                    assertEquals("hyderabad", context.getSharedPreferences("market-city", 0).getString("city", ""));
            });
        }
    }

    @Test public void workspaceOpensDirectlyWithDashboardAndSecureSettings() throws Exception {
        markExistingLaunch();
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            scenario.onActivity(activity -> {
                WebView view = activity.findViewById(R.id.bullion_workspace);
                assertNotNull(view);
                assertEquals(android.media.AudioManager.STREAM_MUSIC, activity.getVolumeControlStream());
                assertTrue(view.getSettings().getJavaScriptEnabled());
                assertTrue(view.getSettings().getDomStorageEnabled());
                assertTrue(view.getSettings().supportZoom());
                assertTrue(view.getSettings().getBuiltInZoomControls());
                assertTrue(view.getSettings().getUseWideViewPort());
                assertFalse(view.getSettings().getDisplayZoomControls());
                assertFalse(view.getSettings().getAllowFileAccess());
                assertFalse(view.getSettings().getAllowContentAccess());
                assertFalse(view.getSettings().getAllowUniversalAccessFromFileURLs());
                assertFalse(view.getSettings().getAllowFileAccessFromFileURLs());
                assertEquals(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW, view.getSettings().getMixedContentMode());
            });
            if (!SiteUrl.isValid(BuildConfig.SITE_URL)) return;
            scenario.onActivity(activity -> assertNotNull(activity.findViewById(R.id.bullion_intro_view)));
            SystemClock.sleep(5500);
            scenario.onActivity(activity -> assertNull(activity.findViewById(R.id.bullion_intro_view)));
            awaitDashboard(scenario);
            assertEquals("true", js(scenario, "navigator.userAgent.includes('BullionIQAndroid/1')"));
            assertEquals("true", js(scenario, "typeof window.BullionIQFiles?.postMessage === 'function'"));
            scenario.onActivity(activity -> {
                WebView view = activity.findViewById(R.id.bullion_workspace);
                assertTrue(NavigationPolicy.allows(BuildConfig.SITE_URL, view.getUrl()));
                assertFalse(activity.isFinishing());
            });
            js(scenario, "(document.querySelector('.workspace-nav [href=\"#settings\"]') || document.querySelector('.workspace-nav [href=\"#more\"]'))?.click()");
            awaitExpression(scenario, "Boolean([...document.querySelectorAll('button')].find(b=>b.textContent.includes('Sign in / account')))", 10_000);
            assertEquals("true", js(scenario, "(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Sign in / account'));if(!b)return false;b.click();return true;})()"));
            awaitExpression(scenario, "Boolean(document.querySelector('#auth-email'))", 10_000);
            js(scenario, "document.querySelector('.auth-modal .modal-close').click()");
            awaitExpression(scenario, "!document.querySelector('#auth-email')", 10_000);
            assertEquals("true", js(scenario, "(()=>{const b=document.querySelector('.workspace-nav [aria-label=\"Portfolio\"]')||document.querySelector('.workspace-nav [aria-label=\"Purchase tracker\"]')||[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Purchase tracker'));if(!b)return false;b.click();return true;})()"));
            awaitExpression(scenario, "Boolean(document.querySelector('.purchase-workspace, .purchase-overlay'))", 20_000);
        }
    }

    @Test public void workspaceZoomIsAvailableAcrossTabs() throws Exception {
        markExistingLaunch();
        if (!SiteUrl.isValid(BuildConfig.SITE_URL)) return;
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            awaitDashboard(scenario);
            for (String page : new String[]{"home", "prices", "portfolio", "settings"}) {
                js(scenario, "location.hash='" + page + "'");
                awaitExpression(scenario, "location.hash==='#" + page + "' && !!document.querySelector('.main')", 10_000);
                String initial = js(scenario, "window.visualViewport.scale");
                scenario.onActivity(activity -> {
                    WebView view = activity.findViewById(R.id.bullion_workspace);
                    view.zoomBy(1.5f);
                });
                awaitExpression(scenario, "window.visualViewport.scale > (" + initial + " * 1.1)", 10_000);
                scenario.onActivity(activity -> {
                    WebView view = activity.findViewById(R.id.bullion_workspace);
                    view.zoomBy(1f / 1.5f);
                });
                awaitExpression(scenario, "window.visualViewport.scale < (" + initial + " * 1.1)", 10_000);
            }
        }
    }

    @Test public void callerIntentCannotReplaceTrustedOrigin() throws Exception {
        markExistingLaunch();
        Context context = ApplicationProvider.getApplicationContext();
        Intent intent = new Intent(context, MainActivity.class);
        intent.setData(Uri.parse("https://untrusted.example.test"));
        intent.putExtra("SITE_URL", "https://untrusted.example.test");
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(intent)) {
            if (!SiteUrl.isValid(BuildConfig.SITE_URL)) return;
            awaitDashboard(scenario);
            scenario.onActivity(activity -> {
                WebView view = activity.findViewById(R.id.bullion_workspace);
                assertTrue(NavigationPolicy.allows(BuildConfig.SITE_URL, view.getUrl()));
            });
        }
    }
}
