package in.rajeevstech.bullioniq;

import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public class CapturePrivacyTest {
    private boolean secure(MainActivity activity) {
        return (activity.getWindow().getAttributes().flags & WindowManager.LayoutParams.FLAG_SECURE) != 0;
    }

    @Test public void publicCaptureRequiresForegroundAndPrivateDefaultsSecure() {
        androidx.test.core.app.ApplicationProvider.getApplicationContext()
            .getSharedPreferences("market-city", 0).edit().putBoolean("attempted", true).commit();
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            scenario.onActivity(activity -> {
                activity.getSharedPreferences("privacy", 0).edit().clear().commit();
                FrameLayout parent = new FrameLayout(activity);
                View content = new View(activity);
                parent.addView(content);
                WorkspaceLock lock = new WorkspaceLock(activity, parent, content);
                assertTrue(secure(activity));
                lock.start();
                lock.resumeCapture();
                assertTrue(secure(activity));
                lock.capture(true);
                assertFalse(secure(activity));
                lock.capture(false);
                assertTrue(secure(activity));
                lock.capture(true);
                lock.pauseCapture();
                assertTrue(secure(activity));
                lock.resumeCapture();
                assertFalse(secure(activity));
                lock.stop();
                assertTrue(secure(activity));
                activity.getSharedPreferences("privacy", 0).edit().putBoolean("locked",true).commit();
                WorkspaceLock protectedLock = new WorkspaceLock(activity,parent,new View(activity));
                protectedLock.resumeCapture();
                protectedLock.capture(true);
                assertTrue(secure(activity));
                activity.getSharedPreferences("privacy",0).edit().clear().commit();
            });
        }
    }
}
