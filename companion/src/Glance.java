package app.cadence.partner;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

/** What is happening right now, for the widgets. assets/status.js follows the same rules, and status-cases.tsv checks both. */
public final class Glance {
    /** One missed update is normal, three quiet minutes are not. */
    static final long STALE = 180000L;

    public static final class Input {
        public boolean jaanu, ended, inShift;
        public long now, seen, start, idle, next, nextShift;
        public double low, high;
        public int left = -1;
        public String off = "", shiftStart = "18:30";
    }

    public final String key, label;
    public long up, down;
    public String word = "", unit = "", when = "";

    private Glance(String key, String label) { this.key = key; this.label = label; }

    private static String format(String pattern, long ms) {
        SimpleDateFormat f = new SimpleDateFormat(pattern, Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("Asia/Kolkata"));
        return f.format(new Date(ms));
    }
    static String time(long ms) { return format("h:mm a", ms); }
    static String weekday(long ms) { return format("EEEE", ms); }
    private static long istDay(long ms) { return Math.floorDiv(ms + 19800000L, 86400000L); }
    private static long shiftDay(long ms) { return Math.floorDiv(ms + 1800000L, 86400000L); }
    private static String ago(long ms) {
        long m = Math.max(1, ms / 60000);
        return m < 60 ? m + " min ago" : m / 60 + "h " + m % 60 + "m ago";
    }
    private static String shiftClock(String hhmm) {
        int h = Integer.parseInt(hhmm.substring(0, 2));
        return (h % 12 == 0 ? 12 : h % 12) + hhmm.substring(2) + (h < 12 ? " AM" : " PM");
    }

    public static Glance of(Input i) {
        long age = i.now - i.seen;
        boolean j = i.jaanu, fresh = i.seen > 0 && age < STALE;
        Glance g;
        if (fresh && i.start > 0) {
            if (i.ended && i.low > 0 && i.high > 0) { // half an estimate is none
                int lo = (int) Math.ceil(i.low / 60), hi = (int) Math.ceil(i.high / 60);
                String from = time(i.seen + (long) (i.low * 1000)), to = time(i.seen + (long) (i.high * 1000));
                String half = from.endsWith(to.substring(to.length() - 3)) ? from.substring(0, from.length() - 3) : from;
                g = new Glance("fin", j ? "Vadu is done in" : "Stream ended, finishing in");
                g.word = lo == hi ? "" + hi : lo + "–" + hi;
                g.unit = "min";
                g.when = !j ? "Done by " + to + " IST" : lo == hi ? "By " + time(i.seen + hi * 60000L) + " IST" : half + " to " + to + " IST";
                return g;
            }
            g = new Glance("call", j ? "Vadu is on a call" : "On a call");
            g.up = i.start;
            g.when = i.left < 0 ? "Checking files" : i.left + (i.left == 1 ? " file left" : " files left");
            return g;
        }
        if (!i.off.isEmpty()) {
            g = new Glance("off", j ? "Vadu is off" : "Day off");
            g.word = i.off;
            g.when = "Back " + weekday(i.nextShift) + ", " + time(i.nextShift);
            return g;
        }
        if (!i.inShift && !(fresh && i.next > i.now)) {
            g = new Glance("rest", j ? "Vadu starts at" : "Next shift");
            g.word = time(i.nextShift);
            g.when = istDay(i.nextShift) == istDay(i.now) ? (j ? "Today" : "Today, until then you’re off") : weekday(i.nextShift);
            return g;
        }
        if (!fresh) {
            if (i.seen <= 0 || shiftDay(i.seen) != shiftDay(i.now)) {
                g = new Glance("lost", j ? "Vadu’s shift began" : "Shift began");
                g.word = shiftClock(i.shiftStart);
                g.when = j ? "Waiting for Vadu’s Mac" : "Waiting for your Mac";
            } else if (i.start > 0) {
                g = new Glance("lost", "On a call at");
                g.word = time(i.seen);
                g.when = "Last update " + ago(age);
            } else if (i.next > i.now) {
                g = new Glance("lost", j ? "Vadu is free for" : "Next call in");
                g.down = i.next;
                g.when = "Last update " + ago(age);
            } else {
                g = new Glance("lost", "Last update");
                g.word = time(i.seen);
                g.when = ago(age);
            }
            return g;
        }
        if (i.next > i.now) {
            g = new Glance("next", j ? "Vadu is free for" : "Next call in");
            g.down = i.next;
            g.when = (j ? "Until " : "") + time(i.next) + " IST";
            return g;
        }
        g = new Glance("idle", j ? "Vadu has been free for" : "Idle for");
        g.up = i.idle > 0 ? i.idle : i.seen;
        g.when = "Since " + time(g.up) + " IST";
        return g;
    }

    /** How long to wait between looks at the relay. Every 5 s while the app is open, during the shift or a call, and for
        half an hour around a shift's start, its end and the next call; once a minute otherwise, to spare battery and data. */
    public static long pollGap(boolean foreground, boolean inShift, boolean onCall, long now, long nextShift, long nextCall, long lastEnd) {
        long near = 30 * 60_000L;
        boolean soon = nextShift > now && nextShift - now <= near || nextCall > now && nextCall - now <= near || lastEnd > 0 && lastEnd <= now && now - lastEnd <= near;
        return foreground || inShift || onCall || soon ? 5_000L : 60_000L;
    }

    @Override public String toString() { return String.join("|", key, label, "" + up, "" + down, word, unit, when); }
}
