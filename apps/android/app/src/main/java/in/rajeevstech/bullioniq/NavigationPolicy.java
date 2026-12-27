package in.rajeevstech.bullioniq;

import java.net.URI;

final class NavigationPolicy {
    private NavigationPolicy() {}

    static String origin(String value) {
        try {
            URI uri = URI.create(value);
            if (!"https".equals(uri.getScheme()) || uri.getHost() == null ||
                    uri.getRawUserInfo() != null || uri.getPort() == 0 || uri.getPort() > 65535 ||
                    !uri.getRawAuthority().equals(uri.getHost() + (uri.getPort() == -1 ? "" : ":" + uri.getPort()))) return "";
            return "https://" + uri.getHost().toLowerCase(java.util.Locale.ROOT) +
                    (uri.getPort() == -1 || uri.getPort() == 443 ? "" : ":" + uri.getPort());
        } catch (IllegalArgumentException | NullPointerException error) { return ""; }
    }

    static boolean allows(String configured, String destination) {
        String trusted = origin(configured);
        return SiteUrl.isValid(configured) && !trusted.isEmpty() && trusted.equals(origin(destination));
    }
}
