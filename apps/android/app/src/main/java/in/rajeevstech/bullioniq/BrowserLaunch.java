package in.rajeevstech.bullioniq;

final class BrowserLaunch {
    enum Result { CUSTOM_TAB, SYSTEM_BROWSER, UNAVAILABLE, INVALID }
    interface Attempt { boolean open(String url); }
    private BrowserLaunch() {}

    static Result open(String configuredSite, Attempt customTab, Attempt systemBrowser) {
        if (!SiteUrl.isValid(configuredSite)) return Result.INVALID;
        if (customTab.open(configuredSite)) return Result.CUSTOM_TAB;
        if (systemBrowser.open(configuredSite)) return Result.SYSTEM_BROWSER;
        return Result.UNAVAILABLE;
    }
}
