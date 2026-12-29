package in.rajeevstech.bullioniq;
import org.junit.Test;
import static org.junit.Assert.*;

public class MarketCityTest {
    @Test public void resolvesSupportedMarkets() {
        assertEquals("hyderabad", MarketCity.nearest(17.44, 78.40));
        assertEquals("warangal", MarketCity.nearest(17.99, 79.61));
        assertEquals("bangalore", MarketCity.nearest(12.97, 77.60));
        assertEquals("mumbai", MarketCity.nearest(19.08, 72.88));
        assertEquals("delhi", MarketCity.nearest(28.61, 77.21));
    }
    @Test public void rejectsInvalidOrDistantCoordinates() {
        assertEquals("hyderabad", MarketCity.nearest(Double.NaN, 78));
        assertEquals("hyderabad", MarketCity.nearest(51.50, -0.12));
        assertEquals("hyderabad", MarketCity.nearest(8.0, 90.0));
    }
}
