package in.rajeevstech.bullioniq;

/** Approximate reference centres of supported market cities; no network geocoder. */
final class MarketCity {
    static final String DEFAULT = "hyderabad";
    private static final String[] CENTRES = {
        "visakhapatnam,17.69,83.22",
        "vijayawada,16.51,80.65",
        "itanagar,27.10,93.62",
        "guwahati,26.14,91.74",
        "dibrugarh,27.47,94.91",
        "patna,25.61,85.14",
        "gaya,24.80,85.00",
        "raipur,21.25,81.63",
        "bilaspur,22.08,82.14",
        "panaji,15.49,73.83",
        "margao,15.27,73.96",
        "ahmedabad,23.02,72.57",
        "surat,21.17,72.83",
        "gurgaon,28.46,77.03",
        "faridabad,28.41,77.31",
        "shimla,31.10,77.17",
        "dharamshala,32.22,76.32",
        "ranchi,23.34,85.31",
        "jamshedpur,22.80,86.20",
        "bangalore,12.97,77.59",
        "mysore,12.30,76.65",
        "kochi,9.93,76.27",
        "thiruvananthapuram,8.52,76.94",
        "bhopal,23.26,77.41",
        "indore,22.72,75.86",
        "mumbai,19.08,72.88",
        "pune,18.52,73.86",
        "imphal,24.82,93.95",
        "shillong,25.58,91.88",
        "tura,25.51,90.20",
        "aizawl,23.73,92.72",
        "kohima,25.67,94.11",
        "dimapur,25.91,93.73",
        "bhubaneswar,20.30,85.82",
        "cuttack,20.46,85.88",
        "amritsar,31.63,74.87",
        "ludhiana,30.90,75.86",
        "jaipur,26.91,75.79",
        "jodhpur,26.24,73.02",
        "gangtok,27.33,88.61",
        "chennai,13.08,80.27",
        "coimbatore,11.02,76.96",
        "hyderabad,17.39,78.49",
        "warangal,17.98,79.60",
        "agartala,23.83,91.28",
        "lucknow,26.85,80.95",
        "noida,28.54,77.39",
        "dehradun,30.32,78.03",
        "kolkata,22.57,88.36",
        "siliguri,26.73,88.40",
        "delhi,28.61,77.21"
    };
    private MarketCity() {}

    static String nearest(double latitude, double longitude) {
        if (Double.isNaN(latitude) || Double.isInfinite(latitude) || Double.isNaN(longitude) || Double.isInfinite(longitude) ||
                latitude < 6 || latitude > 37 || longitude < 68 || longitude > 98) return DEFAULT;
        String city = DEFAULT;
        double best = 180; // kilometres; otherwise use Hyderabad rather than a distant market
        for (String centre : CENTRES) {
            String[] parts = centre.split(",");
            double lat2 = Double.parseDouble(parts[1]), lon2 = Double.parseDouble(parts[2]);
            double dLat = Math.toRadians(lat2 - latitude), dLon = Math.toRadians(lon2 - longitude);
            double h = Math.pow(Math.sin(dLat / 2), 2) + Math.cos(Math.toRadians(latitude)) *
                    Math.cos(Math.toRadians(lat2)) * Math.pow(Math.sin(dLon / 2), 2);
            double distance = 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
            if (distance < best) { best = distance; city = parts[0]; }
        }
        return city;
    }
}
