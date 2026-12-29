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
    @Test public void brandRevealsOnlyAfterImpact() {
        assertEquals(0f, BullionMotion.nameOpacity(1199), .001f);
        assertTrue(BullionMotion.nameOpacity(1400) > 0f);
        assertEquals(1f, BullionMotion.nameOpacity(2050), .001f);
    }
}
