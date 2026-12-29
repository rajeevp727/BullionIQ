package in.rajeevstech.bullioniq;

import org.junit.Test;
import static org.junit.Assert.*;

public class BullionMotionTest {
    @Test public void bothPiecesStartOffScreenMeetAndSettle() {
        assertEquals(400f, BullionMotion.offset(0, 400f, 180f), .001f);
        assertTrue(BullionMotion.offset(600, 400f, 180f) > 0f);
        assertEquals(0f, BullionMotion.offset(1200, 400f, 180f), .001f);
        assertTrue(BullionMotion.offset(1300, 400f, 180f) < 0f);
        assertEquals(0f, BullionMotion.offset(2050, 400f, 180f), .001f);
    }
    @Test public void soundRetriesOnlyDuringCollisionPulse() {
        assertFalse(BullionMotion.isImpactFrame(1199));
        assertTrue(BullionMotion.isImpactFrame(1200));
        assertTrue(BullionMotion.isImpactFrame(1250));
        assertTrue(BullionMotion.isImpactFrame(1300));
        assertTrue(BullionMotion.isImpactFrame(1699));
        assertFalse(BullionMotion.isImpactFrame(1700));
        assertFalse(BullionMotion.isImpactFrame(2050));
    }
    @Test public void brandRevealsOnlyAfterImpact() {
        assertEquals(0f, BullionMotion.nameOpacity(1199), .001f);
        assertTrue(BullionMotion.nameOpacity(1400) > 0f);
        assertEquals(1f, BullionMotion.nameOpacity(2050), .001f);
    }
    @Test public void logoEchoStartsAtImpactExpandsAndFades() {
        assertEquals(0, BullionMotion.echoAlpha(1199));
        assertEquals(1f, BullionMotion.echoScale(1200), .001f);
        assertEquals(180, BullionMotion.echoAlpha(1200));
        assertTrue(BullionMotion.echoScale(1500) > 1f);
        assertTrue(BullionMotion.echoScale(1500) < BullionMotion.echoScale(1800));
        assertTrue(BullionMotion.echoAlpha(1500) < BullionMotion.echoAlpha(1200));
        assertEquals(0, BullionMotion.echoAlpha(1800));
        assertEquals(0, BullionMotion.echoAlpha(2050));
    }
}
