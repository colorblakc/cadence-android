package app.cadence.partner;

import android.content.SharedPreferences;
import java.util.Calendar;
import java.util.TimeZone;
import org.json.JSONObject;

final class ShiftSchedule {
    static final TimeZone IST = TimeZone.getTimeZone("Asia/Kolkata");
    final boolean inShift;
    final long lastEndMs;
    final long nextStartMs;

    private ShiftSchedule(boolean inShift, long lastEndMs, long nextStartMs) {
        this.inShift = inShift;
        this.lastEndMs = lastEndMs;
        this.nextStartMs = nextStartMs;
    }

    static ShiftSchedule fromPrefs(SharedPreferences prefs, long nowMs) {
        try {
            return fromData(new JSONObject(prefs.getString("data", "{}")), nowMs);
        } catch (Exception ignored) {
            return fromData(new JSONObject(), nowMs);
        }
    }

    static ShiftSchedule fromData(JSONObject d, long nowMs) {
        String start = d == null ? "18:30" : d.optString("shiftStart", "18:30");
        String end = d == null ? "04:00" : d.optString("shiftEnd", "04:00");
        if (!start.matches("([01][0-9]|2[0-3]):[0-5][0-9]")) start = "18:30";
        if (!end.matches("([01][0-9]|2[0-3]):[0-5][0-9]")) end = "04:00";

        int sh = Integer.parseInt(start.substring(0, 2)), sm = Integer.parseInt(start.substring(3, 5));
        int eh = Integer.parseInt(end.substring(0, 2)), em = Integer.parseInt(end.substring(3, 5));
        int startMin = sh * 60 + sm;
        int endMin = eh * 60 + em;

        Calendar now = Calendar.getInstance(IST);
        now.setTimeInMillis(nowMs);
        int nowMin = now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE);

        boolean inShift;
        if (startMin == endMin) inShift = true;
        else if (endMin > startMin) inShift = nowMin >= startMin && nowMin < endMin;
        else inShift = nowMin >= startMin || nowMin < endMin;

        Calendar endCal = (Calendar) now.clone();
        endCal.set(Calendar.HOUR_OF_DAY, eh);
        endCal.set(Calendar.MINUTE, em);
        endCal.set(Calendar.SECOND, 0);
        endCal.set(Calendar.MILLISECOND, 0);
        if (endMin > startMin && nowMin < startMin) endCal.add(Calendar.DAY_OF_MONTH, -1);
        else if (endMin < startMin && nowMin >= startMin) endCal.add(Calendar.DAY_OF_MONTH, 1);

        Calendar nextStart = (Calendar) now.clone();
        nextStart.set(Calendar.HOUR_OF_DAY, sh);
        nextStart.set(Calendar.MINUTE, sm);
        nextStart.set(Calendar.SECOND, 0);
        nextStart.set(Calendar.MILLISECOND, 0);
        if (nextStart.getTimeInMillis() <= nowMs) nextStart.add(Calendar.DAY_OF_MONTH, 1);

        return new ShiftSchedule(inShift, endCal.getTimeInMillis(), nextStart.getTimeInMillis());
    }
}
