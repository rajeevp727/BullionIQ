package in.rajeevstech.bullioniq;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import androidx.browser.customtabs.CustomTabsIntent;

public final class MainActivity extends Activity {
    private static final String SITE = BuildConfig.SITE_URL;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        int padding = (int) (32 * getResources().getDisplayMetrics().density);
        layout.setPadding(padding, padding, padding, padding);
        layout.setBackgroundColor(Color.rgb(24, 40, 28));
        TextView title = new TextView(this);
        title.setText("BullionIQ");
        title.setTextSize(32);
        title.setTextColor(Color.rgb(217, 231, 181));
        title.setGravity(Gravity.CENTER);
        layout.addView(title);
        TextView status = new TextView(this);
        status.setText(SiteUrl.isValid(SITE) ? "Your personal gold and silver intelligence" : "Website configuration pending. Install a build configured with the BullionIQ HTTPS address.");
        status.setTextColor(Color.WHITE);
        status.setGravity(Gravity.CENTER);
        status.setPadding(0, padding / 2, 0, padding / 2);
        layout.addView(status);
        Button open = new Button(this);
        open.setText("Open BullionIQ");
        open.setEnabled(SiteUrl.isValid(SITE));
        open.setOnClickListener(v -> openWebsite());
        layout.addView(open, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        setContentView(layout);
        if (state == null && SiteUrl.isValid(SITE)) openWebsite();
    }

    private void openWebsite() {
        if (!SiteUrl.isValid(SITE)) return;
        Uri uri = Uri.parse(SITE);
        try {
            new CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(this, uri);
        } catch (ActivityNotFoundException ex) {
            try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
            catch (ActivityNotFoundException noBrowser) {
                Toast.makeText(this, "Install a browser to open BullionIQ.", Toast.LENGTH_LONG).show();
            }
        }
    }
}
