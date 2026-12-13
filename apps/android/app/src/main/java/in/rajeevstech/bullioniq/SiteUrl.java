package in.rajeevstech.bullioniq;
import java.net.URI;

final class SiteUrl {
    private SiteUrl() {}
    static boolean isValid(String value) {
        if (value == null || value.isEmpty()) return false;
        try {
            URI uri = URI.create(value);
            return "https".equals(uri.getScheme()) && uri.getHost() != null
                && uri.getRawUserInfo() == null && uri.getRawQuery() == null
                && uri.getRawFragment() == null && uri.getPort() <= 65535
                && uri.getPort() != 0;
        } catch (IllegalArgumentException ex) { return false; }
    }
}
