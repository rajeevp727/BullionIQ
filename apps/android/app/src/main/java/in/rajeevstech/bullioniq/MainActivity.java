package in.rajeevstech.bullioniq;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.io.ByteArrayInputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String SITE = BuildConfig.SITE_URL;
    private static final int PICK_JSON = 101, SAVE_EXPORT = 102;
    private static final int MAX_TEXT = 64_000_000, MAX_CHUNK = 24_000;
    private WebView web;
    private ProgressBar progress;
    private LinearLayout errorPanel;
    private TextView errorMessage;
    private Button retry;
    private ValueCallback<Uri[]> fileCallback;
    private StringBuilder exportText;
    private String exportName;
    private byte[] pendingExport;
    private boolean failed;
    private WorkspaceLock privacy;
    private FirstLaunchLocation initialLocation;
    private LaunchIntro launchIntro;
    private boolean firstLaunchGate, introElapsed, locationStarted, locationResolved, resumed;
    private long captureGeneration;
    private void resetCapture() { captureGeneration++; privacy.capture(false); }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        initialLocation = new FirstLaunchLocation(this);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(24, 40, 28));
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            applyInsets(view, insets);
            return insets;
        });
        web = new WebView(this);
        web.setId(R.id.bullion_workspace);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        root.addView(progress, new FrameLayout.LayoutParams(-1, 8, Gravity.TOP));
        errorPanel = new LinearLayout(this);
        errorPanel.setOrientation(LinearLayout.VERTICAL);
        errorPanel.setGravity(Gravity.CENTER);
        errorPanel.setBackgroundColor(Color.rgb(24, 40, 28));
        int padding = (int) (24 * getResources().getDisplayMetrics().density);
        errorPanel.setPadding(padding, padding, padding, padding);
        errorMessage = new TextView(this);
        errorMessage.setTextColor(Color.WHITE);
        errorMessage.setGravity(Gravity.CENTER);
        errorMessage.setTextSize(18);
        errorPanel.addView(errorMessage);
        retry = new Button(this);
        retry.setText(R.string.retry);
        retry.setOnClickListener(view -> loadWorkspace());
        errorPanel.addView(retry);
        errorPanel.setVisibility(View.GONE);
        root.addView(errorPanel, new FrameLayout.LayoutParams(-1, -1));
        FrameLayout container = new FrameLayout(this);
        container.addView(root);
        privacy = new WorkspaceLock(this, container, root);
        setContentView(container);
        root.requestApplyInsets();
        if (!SiteUrl.isValid(SITE)) {
            showError(getString(R.string.pending_status));
            retry.setVisibility(View.GONE);
            return;
        }
        configureWorkspace();
        // A fresh installation must finish the native permission step before loading the workspace.
        firstLaunchGate = !initialLocation.attempted() && !privacy.locked();
        if (firstLaunchGate || (state == null && !privacy.locked())) {
            launchIntro = LaunchIntro.show(container, () -> {
                introElapsed = true;
                advanceLaunch();
            });
        }
        // Subsequent launches retain the faster preloaded workspace behind the splash.
        if (!firstLaunchGate) loadWorkspace();
    }

    private void advanceLaunch() {
        if (!introElapsed || !resumed || isFinishing() || launchIntro == null) return;
        if (firstLaunchGate && !locationResolved) {
            if (!locationStarted && !privacy.locked()) {
                locationStarted = true;
                launchIntro.locating();
                initialLocation.initialCity(city -> {
                    locationResolved = true;
                    advanceLaunch();
                });
            }
            return;
        }
        LaunchIntro completed = launchIntro;
        launchIntro = null;
        completed.complete();
        if (firstLaunchGate) {
            firstLaunchGate = false;
            loadWorkspace();
        }
    }

    @android.annotation.SuppressLint("SetJavaScriptEnabled")
    @SuppressWarnings("deprecation")
    private void configureWorkspace() {
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        // Respect the responsive viewport while enabling native two-finger zoom.
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setUserAgentString(settings.getUserAgentString() + " BullionIQAndroid/1 BullionCapture/1 BullionBuild/" + BuildConfig.VERSION_CODE);
        WebView.setWebContentsDebuggingEnabled(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return true;
                return blockNavigation(request.getUrl().toString());
            }
            @SuppressWarnings("deprecation")
            @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return blockNavigation(url);
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (request.isForMainFrame() && !NavigationPolicy.allows(SITE, request.getUrl().toString())) {
                    return new WebResourceResponse("text/plain", "UTF-8", 403, "Blocked",
                        Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
                }
                return null;
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                resetCapture();
                if (!NavigationPolicy.allows(SITE, url)) {
                    view.stopLoading();
                    showError(getString(R.string.navigation_blocked));
                }
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showError(getString(R.string.network_error));
            }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame()) showError(getString(R.string.network_error));
            }
            @android.annotation.TargetApi(26)
            @Override public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                view.destroy();
                web = null;
                showError(getString(R.string.network_error));
                retry.setOnClickListener(button -> recreate());
                return true;
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (!failed && NavigationPolicy.allows(SITE, url)) progress.setVisibility(View.GONE);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView view, int value) {
                progress.setProgress(value);
                if (!failed) progress.setVisibility(value == 100 ? View.GONE : View.VISIBLE);
            }
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                    FileChooserParams params) {
                if (!NavigationPolicy.allows(SITE, view.getUrl()) || params.getMode() != FileChooserParams.MODE_OPEN) {
                    callback.onReceiveValue(null);
                    return true;
                }
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("application/json");
                try { startActivityForResult(intent, PICK_JSON); }
                catch (ActivityNotFoundException ex) { fileCallback.onReceiveValue(null); fileCallback = null; }
                return true;
            }
        });
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, "BullionIQFiles",
                Collections.singleton(NavigationPolicy.origin(SITE)),
                (view, message, sourceOrigin, isMainFrame, reply) -> {
                    if (!isMainFrame || !NavigationPolicy.allows(SITE, sourceOrigin.toString()) ||
                            !NavigationPolicy.allows(SITE, view.getUrl())) return;
                    String command = message.getData();
                    if (command != null && command.matches("capture:(public|private):[0-9]{1,12}")) {
                        if (failed) return;
                        resetCapture();
                        long generation = captureGeneration;
                        // Wait for the committed public DOM / secure window traversal before replying.
                        view.postVisualStateCallback(generation, new WebView.VisualStateCallback() {
                            @Override public void onComplete(long requestId) {
                                view.postOnAnimation(() -> view.postOnAnimation(() -> {
                                    if (requestId == captureGeneration && !failed && web == view) {
                                        privacy.capture(command.startsWith("capture:public:"));
                                        reply.postMessage(command);
                                        if (command.startsWith("capture:public:") && !privacy.locked())
                                            reply.postMessage("market-city:" + initialLocation.savedCity());
                                    }
                                }));
                            }
                        });
                        return;
                    }
                    if (privacy.locked()) return;
                    if ("initial-city".equals(command)) {
                        // Web requests can only read the city; they can never trigger OS permission UI.
                        reply.postMessage("market-city:" + initialLocation.savedCity());
                        return;
                    }
                    if ("configure-lock".equals(message.getData())) { privacy.settings(); return; }
                    if ("open-verified-releases".equals(message.getData())) {
                        new AlertDialog.Builder(this)
                            .setMessage(R.string.release_confirmation)
                            .setNegativeButton(android.R.string.cancel, null)
                            .setPositiveButton(android.R.string.ok, (dialog, which) -> {
                                try {
                                    startActivity(new Intent(Intent.ACTION_VIEW,
                                        Uri.parse("https://github.com/rajeevp727/BullionIQ/releases/latest")));
                                } catch (ActivityNotFoundException error) {
                                    Toast.makeText(this, R.string.download_unavailable, Toast.LENGTH_LONG).show();
                                }
                            }).show();
                        return;
                    }
                    receiveExport(message.getData());
                });
        }
        web.setDownloadListener((url, agent, disposition, mime, length) ->
            Toast.makeText(this, R.string.download_unavailable, Toast.LENGTH_LONG).show());
    }

    private boolean blockNavigation(String url) {
        if (NavigationPolicy.allows(SITE, url)) return false;
        Toast.makeText(this, R.string.navigation_blocked, Toast.LENGTH_LONG).show();
        return true;
    }

    private void loadWorkspace() {
        resetCapture();
        failed = false;
        errorPanel.setVisibility(View.GONE);
        web.setVisibility(View.VISIBLE);
        progress.setVisibility(View.VISIBLE);
        web.loadUrl(SITE);
    }

    private void showError(String text) {
        resetCapture();
        failed = true;
        progress.setVisibility(View.GONE);
        if (web != null) web.setVisibility(View.INVISIBLE);
        errorMessage.setText(text);
        errorPanel.setVisibility(View.VISIBLE);
    }

    private void resetExport() {
        exportText = null;
        exportName = null;
    }

    private void receiveExport(String raw) {
        if (raw == null || raw.length() > MAX_CHUNK * 6 + 256) { resetExport(); return; }
        try {
            JSONObject message = new JSONObject(raw);
            String action = message.getString("action");
            if ("begin".equals(action)) {
                resetExport();
                if (pendingExport != null) throw new IllegalStateException();
                String name = message.getString("name");
                if (!name.equals("bullioniq-purchases.pdf") && !name.equals("bullioniq-purchases.xlsx") &&
                    !name.equals("bullioniq-purchases.csv") && !name.equals("bullioniq-private-account.json") &&
                    !name.equals("bullioniq-private-cache-recovery.json")) throw new IllegalArgumentException();
                exportName = name;
                exportText = new StringBuilder();
            } else if ("chunk".equals(action) && exportText != null) {
                String chunk = message.getString("text");
                if (chunk.length() > MAX_CHUNK || exportText.length() > MAX_TEXT - chunk.length())
                    throw new IllegalArgumentException();
                exportText.append(chunk);
            } else if ("finish".equals(action) && exportText != null && pendingExport == null) {
                String name = exportName;
                boolean binary = name.endsWith(".pdf") || name.endsWith(".xlsx");
                pendingExport = binary ? android.util.Base64.decode(exportText.toString(), android.util.Base64.NO_WRAP)
                    : exportText.toString().getBytes(StandardCharsets.UTF_8);
                resetExport();
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType(name.endsWith(".pdf") ? "application/pdf" :
                    name.endsWith(".xlsx") ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" :
                    name.endsWith(".csv") ? "text/csv" : "application/json");
                intent.putExtra(Intent.EXTRA_TITLE, name);
                try { startActivityForResult(intent, SAVE_EXPORT); }
                catch (ActivityNotFoundException error) { pendingExport = null; throw error; }
            } else throw new IllegalArgumentException();
        } catch (Exception error) {
            resetExport();
            Toast.makeText(this, R.string.download_unavailable, Toast.LENGTH_LONG).show();
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == WorkspaceLock.CONFIRM) { privacy.result(result); return; }
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (request == PICK_JSON && fileCallback != null) {
            fileCallback.onReceiveValue(uri != null && "content".equals(uri.getScheme()) ? new Uri[]{uri} : null);
            fileCallback = null;
        } else if (request == SAVE_EXPORT) {
            byte[] bytes = pendingExport;
            pendingExport = null;
            if (bytes == null || uri == null || !"content".equals(uri.getScheme())) return;
            // Only the user-selected SAF document receives the export. No storage permissions, logs or shared cache.
            try (OutputStream stream = getContentResolver().openOutputStream(uri, "w")) {
                if (stream == null) throw new java.io.IOException();
                stream.write(bytes);
                Toast.makeText(this, R.string.export_saved, Toast.LENGTH_SHORT).show();
            } catch (Exception error) {
                Toast.makeText(this, R.string.download_unavailable, Toast.LENGTH_LONG).show();
            }
        }
    }

    @SuppressWarnings("deprecation")
    private static void applyInsets(View root, WindowInsets insets) {
        if (Build.VERSION.SDK_INT >= 30) {
            Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            root.setPadding(bars.left, bars.top, bars.right, bars.bottom);
        } else root.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
            insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        if (privacy.locked()) { finish(); return; }
        if (!failed && web != null && web.canGoBack() && NavigationPolicy.allows(SITE, web.getUrl())) web.goBack();
        else new AlertDialog.Builder(this).setMessage(R.string.close_app)
            .setPositiveButton(android.R.string.ok, (dialog, which) -> finish())
            .setNegativeButton(android.R.string.cancel, null).show();
    }

    @Override protected void onStart() { super.onStart(); privacy.start(); }
    @Override protected void onResume() { super.onResume(); resumed = true; privacy.resumeCapture(); advanceLaunch(); }
    @Override protected void onPause() { resumed = false; privacy.pauseCapture(); super.onPause(); }
    @Override protected void onStop() { resumed = false; initialLocation.stop(); privacy.stop(); super.onStop(); }

    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request == FirstLaunchLocation.PERMISSION_REQUEST) initialLocation.permissionResult();
    }

    @Override protected void onDestroy() {
        initialLocation.destroy();
        resetExport();
        pendingExport = null;
        if (fileCallback != null) { fileCallback.onReceiveValue(null); fileCallback = null; }
        if (web != null) { web.stopLoading(); web.destroy(); }
        super.onDestroy();
    }
}
