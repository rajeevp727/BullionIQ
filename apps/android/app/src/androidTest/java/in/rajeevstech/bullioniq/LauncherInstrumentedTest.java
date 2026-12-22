package in.rajeevstech.bullioniq;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.Button;
import android.widget.ScrollView;
import android.widget.TextView;
import androidx.test.core.app.ActivityScenario;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public class LauncherInstrumentedTest {
    private static void assertLauncher(MainActivity activity) {
        boolean configured = SiteUrl.isValid(BuildConfig.SITE_URL);
        TextView title = activity.findViewById(R.id.launcher_title);
        TextView status = activity.findViewById(R.id.launcher_status);
        Button button = activity.findViewById(R.id.open_bullioniq);
        ScrollView scroll = activity.findViewById(R.id.launcher_scroll);
        assertEquals(activity.getString(R.string.app_name), title.getText().toString());
        assertEquals(activity.getString(configured ? R.string.configured_status : R.string.pending_status), status.getText().toString());
        assertEquals(configured, button.isEnabled());
        assertEquals(activity.getString(R.string.open_bullioniq), button.getText().toString());
        assertTrue(scroll.isFillViewport());
        assertFalse(activity.isFinishing());
    }

    @Test public void launcherInstallsOpensAndRecreatesWithoutAutomaticBrowserNavigation() {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            scenario.onActivity(LauncherInstrumentedTest::assertLauncher);
            scenario.recreate();
            scenario.onActivity(LauncherInstrumentedTest::assertLauncher);
        }
    }

    @Test public void callerSuppliedIntentCannotReplaceBuildTimeConfiguration() {
        Context context = ApplicationProvider.getApplicationContext();
        Intent malicious = new Intent(context, MainActivity.class);
        malicious.setData(Uri.parse("https://untrusted.example.test"));
        malicious.putExtra("SITE_URL", "https://untrusted.example.test");
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(malicious)) {
            scenario.onActivity(LauncherInstrumentedTest::assertLauncher);
        }
    }
}
