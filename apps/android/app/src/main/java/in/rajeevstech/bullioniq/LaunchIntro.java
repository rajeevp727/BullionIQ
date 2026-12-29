package in.rajeevstech.bullioniq;

import android.view.View;
import android.widget.FrameLayout;

/** Short-lived startup overlay. The trusted workspace loads behind it. */
final class LaunchIntro extends FrameLayout {
    private static final int DURATION_MS = 5000;
    private final FrameLayout root;
    private final Runnable dismiss = this::dismiss;

    static void show(FrameLayout root) {
        root.addView(new LaunchIntro(root), new FrameLayout.LayoutParams(-1, -1));
    }

    private LaunchIntro(FrameLayout root) {
        super(root.getContext());
        this.root = root;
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
}
