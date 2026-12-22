package in.rajeevstech.bullioniq;

import java.net.URI;

final class SiteUrl {
    private static final String DNS_LABEL = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?";
    private SiteUrl() {}

    // One canonical HTTPS website, not an arbitrary deep link or credentials-bearing URI.
    static boolean isValid(String value) {
        if (value == null || value.isEmpty() || value.length() > 2048) return false;
        try {
            URI uri = URI.create(value);
            String host = uri.getHost();
            String path = uri.getRawPath();
            int port = uri.getPort();
            if (!"https".equals(uri.getScheme()) || host == null || host.length() > 253 ||
                !host.matches(DNS_LABEL + "(?:\\." + DNS_LABEL + ")+") ||
                host.substring(host.lastIndexOf('.') + 1).matches("[0-9]+") ||
                uri.getRawUserInfo() != null || uri.getRawQuery() != null || uri.getRawFragment() != null ||
                port == 0 || port > 65535 || port < -1 ||
                !uri.getRawAuthority().equals(host + (port == -1 ? "" : ":" + port)) ||
                path == null || !path.matches("(?:/[A-Za-z0-9._~-]*)*") || path.contains("//"))
                return false;
            for (String segment : path.split("/")) {
                if (segment.equals(".") || segment.equals("..")) return false;
            }
            return true;
        } catch (IllegalArgumentException ex) { return false; }
    }
}
