package in.rajeevstech.bullioniq;

import android.graphics.Canvas;
import android.graphics.Movie;
import android.os.SystemClock;
import android.view.View;
import android.widget.FrameLayout;
import java.io.BufferedInputStream;
import java.io.IOException;

// Movie supports local GIFs down to our minimum API 23. Only this short-lived
// overlay uses software drawing. The workspace keeps hardware acceleration.
@SuppressWarnings("deprecation")
final class LaunchIntro extends View {
    private static final int DURATION_MS = 5000;
    private final Movie logo;
    private final FrameLayout root;
    private long started;
    private final Runnable dismiss = this::dismiss;

    static void show(FrameLayout root) {
        try (BufferedInputStream input = new BufferedInputStream(
                root.getResources().openRawResource(R.raw.bullion_intro))) {
            Movie logo = Movie.decodeStream(input);
            if (logo == null || logo.width() == 0 || logo.height() == 0) return;
            root.addView(new LaunchIntro(root, logo), new FrameLayout.LayoutParams(-1, -1));
        } catch (IOException ignored) {
            // A failed intro must never prevent access to the workspace.
        }
    }

    private LaunchIntro(FrameLayout root, Movie logo) {
        super(root.getContext());
        this.root = root;
        this.logo = logo;
        setId(R.id.bullion_intro_view);
        setBackgroundResource(R.color.brand_green);
        setContentDescription(getResources().getString(R.string.app_name));
        setLayerType(LAYER_TYPE_SOFTWARE, null);
        setClickable(true);
        setFocusableInTouchMode(true);
    }

    @Override protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        for (int i = 0; i < root.getChildCount() - 1; i++) {
            root.getChildAt(i).setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        }
        requestFocus();
        started = SystemClock.uptimeMillis();
        postDelayed(dismiss, DURATION_MS);
    }

    private void dismiss() {
        root.removeView(this);
        for (int i = 0; i < root.getChildCount(); i++) {
            root.getChildAt(i).setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_AUTO);
        }
    }

    @Override protected void onDetachedFromWindow() {
        removeCallbacks(dismiss);
        super.onDetachedFromWindow();
    }

    @Override protected void onDraw(Canvas canvas) {
        int elapsed = (int) (SystemClock.uptimeMillis() - started);
        float size = Math.min(180 * getResources().getDisplayMetrics().density,
                Math.min(getWidth(), getHeight()) * 0.52f);
        canvas.save();
        canvas.translate((getWidth() - size) / 2, (getHeight() - size) / 2);
        canvas.scale(size / logo.width(), size / logo.height());
        logo.setTime(Math.min(elapsed, DURATION_MS - 1));
        logo.draw(canvas, 0, 0);
        canvas.restore();
        if (elapsed < DURATION_MS) postInvalidateDelayed(50);
    }
}
