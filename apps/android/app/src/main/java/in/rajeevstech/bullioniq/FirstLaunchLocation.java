package in.rajeevstech.bullioniq;

import android.Manifest;
import android.app.Activity;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

/** One-time setup: request foreground GPS permission, store only a market city ID. */
final class FirstLaunchLocation {
    static final int PERMISSION_REQUEST = 104;
    private final Activity host;
    private final SharedPreferences prefs;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private LocationManager manager;
    private LocationListener listener;
    interface Result { void accept(String city); }
    private Result reply;
    private final Runnable timedOut = () -> finish(MarketCity.DEFAULT);
    private boolean pending;

    FirstLaunchLocation(Activity host) {
        this.host = host;
        prefs = host.getSharedPreferences("market-city", Activity.MODE_PRIVATE);
    }

    boolean attempted() { return prefs.getBoolean("attempted", false); }
    String savedCity() { return prefs.getString("city", MarketCity.DEFAULT); }

    private boolean permitted(String permission) {
        return host.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    void initialCity(Result callback) {
        if (pending) return;
        if (attempted()) {
            callback.accept(savedCity());
            return;
        }
        // Persist before the OS prompt, even if the user cancels or the process is killed.
        if (!prefs.edit().putBoolean("attempted", true).commit()) {
            callback.accept(MarketCity.DEFAULT);
            return;
        }
        pending = true;
        reply = callback;
        if (permitted(Manifest.permission.ACCESS_FINE_LOCATION) ||
                permitted(Manifest.permission.ACCESS_COARSE_LOCATION)) {
            locate();
        } else {
            // Android 12+ requires both declarations in a precise-location request.
            try {
                host.requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION}, PERMISSION_REQUEST);
            } catch (RuntimeException failure) { finish(MarketCity.DEFAULT); }
        }
    }

    void permissionResult() { if (pending) locate(); }

    @SuppressWarnings("deprecation")
    private void locate() {
        if (host.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED &&
                host.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            finish(MarketCity.DEFAULT); return;
        }
        boolean precise = permitted(Manifest.permission.ACCESS_FINE_LOCATION);
        try {
            manager = host.getSystemService(LocationManager.class);
            String provider = precise ? LocationManager.GPS_PROVIDER : LocationManager.NETWORK_PROVIDER;
            if (manager == null || !manager.isProviderEnabled(provider)) {
                finish(MarketCity.DEFAULT); return;
            }
            Location last = manager.getLastKnownLocation(provider);
            if (last != null && SystemClock.elapsedRealtimeNanos() - last.getElapsedRealtimeNanos() >= 0 &&
                    SystemClock.elapsedRealtimeNanos() - last.getElapsedRealtimeNanos() < 300_000_000_000L) {
                resolved(last); return;
            }
            listener = new LocationListener() {
                @Override public void onLocationChanged(Location location) { resolved(location); }
                @Override public void onProviderDisabled(String name) { finish(MarketCity.DEFAULT); }
                @Override public void onProviderEnabled(String name) {}
                @Override public void onStatusChanged(String name, int status, Bundle extras) {}
            };
            handler.postDelayed(timedOut, 25000);
            manager.requestSingleUpdate(provider, listener, Looper.getMainLooper());
        } catch (SecurityException revoked) { finish(MarketCity.DEFAULT); }
          catch (RuntimeException failure) { finish(MarketCity.DEFAULT); }
    }

    private void resolved(Location location) {
        if (!pending || location == null) return;
        // Exact GPS coordinates are never sent to the web workspace or written to storage.
        finish(MarketCity.nearest(location.getLatitude(), location.getLongitude()));
    }

    private void stopListening() {
        handler.removeCallbacks(timedOut);
        if (manager != null && listener != null) {
            try { manager.removeUpdates(listener); } catch (RuntimeException ignored) {}
        }
        manager = null; listener = null;
    }

    private void finish(String city) {
        if (!pending) return;
        pending = false;
        stopListening();
        prefs.edit().putString("city", city).apply();
        Result callback = reply;
        reply = null;
        if (callback != null) callback.accept(city);
    }

    // Permission UI may pause the host; only cancel an active provider request if it stops.
    void stop() { if (pending && manager != null) finish(MarketCity.DEFAULT); }

    void destroy() {
        pending = false;
        reply = null;
        stopListening();
    }
}
