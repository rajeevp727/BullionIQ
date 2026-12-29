package in.rajeevstech.bullioniq;

import android.view.Gravity;
import android.view.View;
import android.widget.TextView;
import android.widget.FrameLayout;

/** Startup overlay retained until one-time setup finishes. */
final class LaunchIntro extends FrameLayout {
    private static final int DURATION_MS = 5000;
    private final FrameLayout root;
    private final Runnable done;
    private final Runnable dismiss = this::animationFinished;
    private boolean finished;

    static LaunchIntro show(FrameLayout root, Runnable done) {
        LaunchIntro intro = new LaunchIntro(root, done);
        root.addView(intro, new FrameLayout.LayoutParams(-1, -1));
        return intro;
    }

    private LaunchIntro(FrameLayout root, Runnable done) {
        super(root.getContext());
        this.root = root;
        this.done = done;
        setId(R.id.bullion_intro_view);
        setBackgroundResource(R.color.brand_green);
        setContentDescription(getResources().getString(R.string.app_name));
        setClickable(true);
        setFocusableInTouchMode(true);
        addView(new BullionIntroArt(getContext()), new FrameLayout.LayoutParams(-1, -1));
    }

    @Override protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        for (int i = 0; i < root.getChildCount(); i++) {
            View child = root.getChildAt(i);
            if (child != this) child.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        }
        requestFocus();
        postDelayed(dismiss, DURATION_MS);
    }

    private void animationFinished() {
        if (finished) return;
        finished = true;
        done.run();
    }

    void locating() {
        TextView label = new TextView(getContext());
        label.setText(R.string.setting_market_city);
        label.setTextColor(0xFFEAD18A);
        label.setTextSize(15);
        label.setGravity(Gravity.CENTER);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM);
        lp.bottomMargin = Math.round(48 * getResources().getDisplayMetrics().density);
        addView(label, lp);
    }

    void complete() {
        root.removeView(this);
        for (int i = 0; i < root.getChildCount(); i++) {
            root.getChildAt(i).setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_AUTO);
        }
    }

    @Override protected void onDetachedFromWindow() {
        removeCallbacks(dismiss);
        super.onDetachedFromWindow();
    }
}
