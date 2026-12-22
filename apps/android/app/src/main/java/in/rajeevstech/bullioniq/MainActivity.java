package in.rajeevstech.bullioniq;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import androidx.browser.customtabs.CustomTabsIntent;

public final class MainActivity extends Activity {
    private static final String SITE = BuildConfig.SITE_URL;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        // Use only the compiled configuration. Launcher intents never select a website.
        boolean configured = SiteUrl.isValid(SITE);
        ScrollView scroll = new ScrollView(this);
        scroll.setId(R.id.launcher_scroll);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(Color.rgb(24, 40, 28));
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        int padding = (int) (32 * getResources().getDisplayMetrics().density);
        layout.setPadding(padding, padding, padding, padding);
        scroll.setOnApplyWindowInsetsListener((view, insets) -> {
            applyInsets(view, insets);
            return insets;
        });
        TextView title = new TextView(this);
        title.setId(R.id.launcher_title);
        title.setText(R.string.app_name);
        title.setTextSize(32);
        title.setTextColor(Color.rgb(217, 231, 181));
        title.setGravity(Gravity.CENTER);
        if (Build.VERSION.SDK_INT >= 28) title.setAccessibilityHeading(true);
        layout.addView(title);
        TextView status = new TextView(this);
        status.setId(R.id.launcher_status);
        status.setText(configured ? R.string.configured_status : R.string.pending_status);
        status.setTextColor(Color.WHITE);
        status.setGravity(Gravity.CENTER);
        status.setPadding(0, padding / 2, 0, padding / 2);
        layout.addView(status);
        Button open = new Button(this);
        open.setId(R.id.open_bullioniq);
        open.setText(R.string.open_bullioniq);
        open.setEnabled(configured);
        open.setOnClickListener(v -> openWebsite());
        layout.addView(open, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        scroll.addView(layout, new ScrollView.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        setContentView(scroll);
        scroll.requestApplyInsets();
        // Explicit tap avoids reopening a different browser tab on recreation/return from OAuth.
    }

    @SuppressWarnings("deprecation")
    private static void applyInsets(View root, WindowInsets insets) {
        if (Build.VERSION.SDK_INT >= 30) {
            Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            root.setPadding(bars.left, bars.top, bars.right, bars.bottom);
        } else {
            root.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
        }
    }

    private void openWebsite() {
        BrowserLaunch.Result result = BrowserLaunch.open(SITE, url -> {
            try {
                new CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(this, Uri.parse(url));
                return true;
            } catch (ActivityNotFoundException | SecurityException ex) { return false; }
        }, url -> {
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                intent.addCategory(Intent.CATEGORY_BROWSABLE);
                startActivity(intent);
                return true;
            } catch (ActivityNotFoundException | SecurityException ex) { return false; }
        });
        if (result == BrowserLaunch.Result.UNAVAILABLE)
            Toast.makeText(this, R.string.no_browser, Toast.LENGTH_LONG).show();
    }
}
