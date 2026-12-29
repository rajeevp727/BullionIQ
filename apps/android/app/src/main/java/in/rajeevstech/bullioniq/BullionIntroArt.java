package in.rajeevstech.bullioniq;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.os.SystemClock;
import android.view.View;

/** Shared, local animation for startup and the native privacy curtain. */
final class BullionIntroArt extends View {
    private final Drawable gold;
    private final Drawable silver;
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final float density;
    private final float scaledDensity;
    private long started;

    BullionIntroArt(Context context) {
        super(context);
        density = getResources().getDisplayMetrics().density;
        scaledDensity = getResources().getDisplayMetrics().scaledDensity;
        gold = context.getDrawable(R.drawable.ic_bullion_gold);
        silver = context.getDrawable(R.drawable.ic_bullion_silver);
        paint.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    void restart() {
        started = SystemClock.uptimeMillis();
        invalidate();
    }

    @Override protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        restart();
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (getWidth() <= 0 || getHeight() <= 0) return;
        boolean animate = Build.VERSION.SDK_INT < 26 || ValueAnimator.areAnimatorsEnabled();
        long elapsed = animate ? Math.max(0, SystemClock.uptimeMillis() - started) : BullionMotion.END_MS;
        float size = Math.min(210 * density, Math.min(getWidth() * .69f, getHeight() * .56f));
        float cx = getWidth() / 2f;
        float cy = getHeight() / 2f - size * .10f;
        float outside = cx + size;
        float offset = BullionMotion.offset(elapsed, outside, size);
        if (elapsed >= BullionMotion.IMPACT_MS && elapsed < BullionMotion.IMPACT_MS + 600 && animate) {
            float p = BullionMotion.pulse(elapsed);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(Math.max(density, 2 * density * (1-p)));
            paint.setColor(0xFFFFDF77);
            paint.setAlpha((int) (170 * (1-p)));
            canvas.drawCircle(cx, cy, size * (.33f + .35f * p), paint);
            paint.setStyle(Paint.Style.FILL);
        }
        drawPiece(canvas, gold, cx - offset, cy, size);
        drawPiece(canvas, silver, cx + offset, cy, size);

        int alpha = (int) (255 * BullionMotion.nameOpacity(elapsed));
        if (alpha > 0) {
            paint.setTextSize(Math.min(30 * scaledDensity, size * .19f));
            float first = paint.measureText("Bullion");
            float second = paint.measureText("IQ");
            float x = cx - (first + second) / 2;
            float y = cy + size * .52f;
            paint.setColor(Color.WHITE);
            paint.setAlpha(alpha);
            canvas.drawText("Bullion", x, y, paint);
            paint.setColor(0xFFFFDF77);
            paint.setAlpha(alpha);
            canvas.drawText("IQ", x + first, y, paint);
        }
        paint.setAlpha(255);
        if (elapsed < BullionMotion.END_MS && isShown()) postInvalidateOnAnimation();
    }

    private void drawPiece(Canvas canvas, Drawable piece, float cx, float cy, float size) {
        if (piece == null) return;
        canvas.save();
        canvas.translate(cx - size / 2, cy - size / 2);
        piece.setBounds(0, 0, Math.round(size), Math.round(size));
        piece.draw(canvas);
        canvas.restore();
    }
}
