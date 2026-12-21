package app.cadence.partner;

import java.text.SimpleDateFormat;
import java.util.*;
import org.json.*;

/** Tonight's and last week's numbers for the large widget. */
final class Nights {
    /** Workdays turn over at 5 AM IST. */
    static long day(long ms) { return Math.floorDiv(ms + 1800000L, 86400000L); }

    static String hour(long ms) { return format("h:mm a", ms).replace(":00", ""); }
    static String format(String pattern, long ms) {
        SimpleDateFormat f = new SimpleDateFormat(pattern, Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("Asia/Kolkata"));
        return f.format(new Date(ms));
    }
    static String length(long seconds) {
        long m = seconds / 60;
        return m < 60 ? m + "m" : m / 60 + "h " + m % 60 + "m";
    }

    /** Start and end of each call on one workday, with a running call reaching until now. */
    static List<long[]> calls(JSONObject d, long now, long day) {
        List<long[]> out = new ArrayList<>();
        long start = Monitor.activeCall(d, now) ? Monitor.fields(d).optLong("start") : 0;
        boolean running = false;
        JSONArray calls = d.optJSONArray("calls");
        for (int i = 0; calls != null && i < calls.length(); i++) {
            JSONArray call = calls.optJSONArray(i);
            if (call == null || day(call.optLong(0)) != day) continue;
            long a = call.optLong(0), z = call.optLong(1);
            if (start > 0 && a <= start + 1000 && z >= start) { z = now; running = true; }
            out.add(new long[]{a, z});
        }
        if (start > 0 && !running && day(start) == day) out.add(new long[]{start, now});
        return out;
    }

    /** Up to three label and value pairs. Jaanu's never include sets, audio or pace. */
    static String[] facts(JSONObject d, long now, String key, boolean jaanu) {
        JSONObject f = Monitor.fields(d);
        boolean off = key.equals("off") || key.equals("rest");
        long idle = f.optLong("idle");
        if (jaanu) {
            String tonight = "" + calls(d, now, day(now)).size();
            if (off) {
                JSONArray calls = d.optJSONArray("calls");
                JSONArray last = calls == null ? null : calls.optJSONArray(0);
                return last == null ? new String[0] : new String[]{"Last call", format("EEE h:mm a", last.optLong(1))};
            }
            if (key.equals("call") || key.equals("fin"))
                return f.has("left") ? new String[]{"Files left", "" + f.optInt("left"), "Calls tonight", tonight} : new String[]{"Calls tonight", tonight};
            return key.equals("lost") || idle <= 0 ? new String[]{"Calls tonight", tonight}
                : new String[]{"Free so far", length((now - idle) / 1000), "Calls tonight", tonight};
        }
        double[] tonight = sums(d, day(now), day(now));
        if (!off && tonight[0] > 0) return worked("Sets", tonight);
        if (off) {
            long monday = day(now) - Math.floorMod(day(now) + 3, 7);
            double[] week = sums(d, monday, day(now));
            if (week[0] == 0) week = sums(d, monday - 7, monday - 1);
            return week[0] == 0 ? new String[0] : worked("Sets this week", week);
        }
        return idle > 0 && !key.equals("lost") ? new String[]{"Idle", length((now - idle) / 1000), "Sets tonight", "0"} : new String[]{"Sets tonight", "0"};
    }

    private static String[] worked(String name, double[] s) {
        return new String[]{name, "" + (int) s[0], "Audio", length((long) s[1]), "Average", String.format(Locale.US, "%.2f×", s[2] / s[1])};
    }

    /** Sets, audio seconds and work seconds between two workdays. */
    private static double[] sums(JSONObject d, long from, long to) {
        double[] out = new double[3];
        JSONObject dash = d.optJSONObject("dashboard");
        JSONArray history = dash == null ? null : dash.optJSONArray("history");
        for (int i = 0; history != null && i < history.length(); i++) {
            JSONObject r = history.optJSONObject(i);
            if (r == null || r.optDouble("audioSec", 0) <= 0) continue;
            long day = day(r.optLong("start"));
            if (day < from || day > to) continue;
            out[0]++;
            out[1] += r.optDouble("audioSec");
            out[2] += r.optDouble("workSec", 0);
        }
        return out;
    }
}
