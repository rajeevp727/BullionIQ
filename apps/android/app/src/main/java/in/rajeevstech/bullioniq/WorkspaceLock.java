package in.rajeevstech.bullioniq;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.KeyguardManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import android.view.View;
import android.view.Gravity;
import android.content.res.ColorStateList;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.Toast;

/** Native privacy curtain. Only a system authentication result can change the lock. */
final class WorkspaceLock {
    static final int CONFIRM = 103;
    private final Activity host;
    private final SharedPreferences prefs;
    private final View content;
    private final FrameLayout curtain;
    private final BullionIntroArt art;
    private CancellationSignal pending;
    private boolean confirming;
    private boolean toggle;
    private boolean foreground;
    private boolean capturePublic;
    private boolean resumed;

    void capture(boolean publicPage) { capturePublic = publicPage; applyCapture(); }
    void resumeCapture() { resumed = true; applyCapture(); }
    void pauseCapture() { resumed = false; applyCapture(); }
    private void applyCapture() {
        if (capturePublic && foreground && resumed && !locked()) host.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        else host.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    }

    WorkspaceLock(Activity host, FrameLayout parent, View content) {
        this.host = host;
        this.content = content;
        prefs = host.getSharedPreferences("privacy", Activity.MODE_PRIVATE);
        curtain = new FrameLayout(host);
        curtain.setBackgroundResource(R.color.brand_green);
        curtain.setClickable(true);
        art = new BullionIntroArt(host);
        int densityMargin = Math.round(96 * host.getResources().getDisplayMetrics().density);
        FrameLayout.LayoutParams artwork = new FrameLayout.LayoutParams(-1, -1);
        artwork.bottomMargin = densityMargin;
        curtain.addView(art, artwork);
        Button unlock = new Button(host);
        unlock.setText(R.string.unlock);
        unlock.setTextColor(0xFF302304);
        unlock.setBackgroundTintList(ColorStateList.valueOf(0xFFFFDF77));
        unlock.setOnClickListener(v -> authenticate(false));
        FrameLayout.LayoutParams button = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        button.bottomMargin = Math.round(32 * host.getResources().getDisplayMetrics().density);
        curtain.addView(unlock, button);
        parent.addView(curtain, new FrameLayout.LayoutParams(-1, -1));
        cover(enabled());
    }

    boolean locked() { return curtain.getVisibility() == View.VISIBLE; }
    private boolean enabled() { return prefs.getBoolean("locked", false); }

    private void cover(boolean hide) {
        host.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        content.setVisibility(hide ? View.INVISIBLE : View.VISIBLE);
        curtain.setVisibility(hide ? View.VISIBLE : View.GONE);
        if (hide) {
            curtain.bringToFront();
            curtain.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
            art.restart();
        }
        applyCapture();
    }

    void start() {
        foreground = true;
        applyCapture();
        if (locked()) {
            art.restart();
            authenticate(false);
        }
    }

    void stop() {
        foreground = false;
        applyCapture();
        if (pending != null) pending.cancel();
        pending = null;
        if (enabled()) cover(true);
    }

    void settings() {
        if (!foreground || locked() || confirming || pending != null) return;
        new AlertDialog.Builder(host).setMessage(enabled() ? R.string.disable_lock : R.string.enable_lock)
            .setNegativeButton(android.R.string.cancel, null)
            .setPositiveButton(android.R.string.ok, (d,which) -> authenticate(true)).show();
    }

    private void accept() {
        if (toggle) prefs.edit().putBoolean("locked", !enabled()).apply();
        toggle = false;
        cover(false);
        if (!foreground && enabled()) cover(true);
    }

    void result(int result) {
        if (!confirming) return;
        confirming = false;
        if (result == Activity.RESULT_OK) {
            // A credential Activity can deliver its result before onStart.
            if (toggle) prefs.edit().putBoolean("locked", !enabled()).apply();
            toggle = false;
            cover(false);
        }
    }

    @SuppressWarnings("deprecation")
    private void credential() {
        KeyguardManager manager = host.getSystemService(KeyguardManager.class);
        Intent intent = manager.createConfirmDeviceCredentialIntent(host.getString(R.string.app_name), null);
        if (intent == null) {
            Toast.makeText(host, R.string.setup_lock, Toast.LENGTH_LONG).show();
            return;
        }
        confirming = true;
        try { host.startActivityForResult(intent, CONFIRM); }
        catch (android.content.ActivityNotFoundException e) { confirming = false; }
    }

    private void authenticate(boolean change) {
        if (!foreground || confirming || pending != null || (change && locked())) return;
        toggle = change;
        KeyguardManager manager=host.getSystemService(KeyguardManager.class);
        if (!manager.isDeviceSecure()) {
            Toast.makeText(host, R.string.setup_lock, Toast.LENGTH_LONG).show();
            return;
        }
        if (Build.VERSION.SDK_INT >= 28) biometric();
        else credential();
    }

    @android.annotation.TargetApi(28)
    private void biometric() {
        CancellationSignal attempt = new CancellationSignal();
        pending = attempt;
        BiometricPrompt.Builder builder = new BiometricPrompt.Builder(host)
            .setTitle(host.getString(R.string.app_name));
        if (Build.VERSION.SDK_INT >= 30) {
            builder.setAllowedAuthenticators(android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_STRONG |
                android.hardware.biometrics.BiometricManager.Authenticators.DEVICE_CREDENTIAL);
        } else {
            builder.setNegativeButton(host.getString(R.string.use_pin), host.getMainExecutor(), (d,w) -> {
                if (pending == attempt && foreground) { pending = null; credential(); }
            });
        }
        builder.build().authenticate(attempt, host.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
            @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                if (pending != attempt || !foreground) return;
                pending = null;
                accept();
            }
            @Override public void onAuthenticationError(int code, CharSequence message) {
                if (pending != attempt || !foreground) return;
                pending = null;
                if (Build.VERSION.SDK_INT < 30 && code != BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED &&
                    code != BiometricPrompt.BIOMETRIC_ERROR_CANCELED) credential();
            }
        });
    }
}
