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
import android.media.AudioAttributes;
import android.media.SoundPool;
import android.view.View;

/** Shared, local animation for startup and the native privacy curtain. */
final class BullionIntroArt extends View {
    private final Drawable gold;
    private final Drawable silver;
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final float density;
    private final float scaledDensity;
    private long started;
    private SoundPool collisionPool;
    private int collisionSample;
    private int collisionStream;
    private boolean collisionReady;
    private boolean impactPlayed;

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
        if (collisionPool != null && collisionStream != 0) collisionPool.stop(collisionStream);
        collisionStream = 0;
        impactPlayed = false;
        started = SystemClock.uptimeMillis();
        invalidate();
    }

    @Override protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        prepareCollision();
        restart();
    }

    private void prepareCollision() {
        try {
            collisionPool = new SoundPool.Builder()
                    .setMaxStreams(1)
                    .setAudioAttributes(new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                    .build();
            collisionPool.setOnLoadCompleteListener((pool, id, status) -> {
                if (pool == collisionPool && id == collisionSample) collisionReady = status == 0;
            });
            collisionSample = collisionPool.load(getContext(), R.raw.bullion_collision, 1);
        } catch (RuntimeException ignored) {
            releaseCollision();
        }
    }

    private void releaseCollision() {
        if (collisionPool != null) {
            collisionPool.setOnLoadCompleteListener(null);
            collisionPool.release();
        }
        collisionPool = null;
        collisionReady = false;
        collisionSample = 0;
        collisionStream = 0;
    }

    @Override protected void onDetachedFromWindow() {
        releaseCollision();
        super.onDetachedFromWindow();
    }

    private void playImpact(long elapsed, boolean animate) {
        if (impactPlayed || elapsed < BullionMotion.IMPACT_MS) return;
        if (!animate || !BullionMotion.isImpactFrame(elapsed)) {
            impactPlayed = true;
            return;
        }
        if (!collisionReady || collisionPool == null || !isShown() ||
                getWindowVisibility() != VISIBLE) return;
        // This is a short media effect, not a system notification or touch sound.
        // Follow the user's media volume (including zero); do not change it or
        // require the ringtone to be enabled. Retry only during the impact pulse
        // if decoding or the audio service is not ready on the first frame.
        collisionStream = collisionPool.play(collisionSample, 1f, 1f, 1, 0, 1f);
        impactPlayed = collisionStream != 0;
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
        playImpact(elapsed, animate);
        // The impact expands a translucent copy of the assembled brand mark,
        // not a generic ring. Keep it behind the original moving pieces.
        int echoAlpha = animate ? BullionMotion.echoAlpha(elapsed) : 0;
        if (echoAlpha > 0) {
            float echoSize = size * BullionMotion.echoScale(elapsed);
            int layer = canvas.saveLayerAlpha(cx - echoSize / 2, cy - echoSize / 2,
                    cx + echoSize / 2, cy + echoSize / 2, echoAlpha);
            drawPiece(canvas, gold, cx, cy, echoSize);
            drawPiece(canvas, silver, cx, cy, echoSize);
            canvas.restoreToCount(layer);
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
