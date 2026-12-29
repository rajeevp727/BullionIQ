package in.rajeevstech.bullioniq;

/** Time-based, screen-size-independent collision choreography. */
final class BullionMotion {
    static final int IMPACT_MS = 1200;
    static final int END_MS = 2050;
    private BullionMotion() {}

    static float offset(long elapsed, float outside, float size) {
        if (elapsed < IMPACT_MS) {
            float p = clamp(elapsed / (float) IMPACT_MS);
            return outside * (1 - p * p);
        }
        float p = clamp((elapsed - IMPACT_MS) / 400f);
        return -(float) Math.sin(p * Math.PI * 2) * (1 - p) * size * .055f;
    }

    static float nameOpacity(long elapsed) {
        return clamp((elapsed - IMPACT_MS) / 450f);
    }

    static boolean isImpactFrame(long elapsed) { return elapsed >= IMPACT_MS && elapsed < IMPACT_MS + 500; }

    private static float pulse(long elapsed) { return clamp((elapsed - IMPACT_MS) / 600f); }

    static float echoScale(long elapsed) {
        float p = pulse(elapsed);
        return 1f + 1.35f * (1f - (1f - p) * (1f - p));
    }

    static int echoAlpha(long elapsed) {
        if (elapsed < IMPACT_MS) return 0;
        return Math.round(180f * (1f - pulse(elapsed)));
    }
    private static float clamp(float value) { return Math.max(0, Math.min(1, value)); }
}
