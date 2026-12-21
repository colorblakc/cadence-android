package app.cadence.partner;

import android.content.SharedPreferences;
import java.util.Calendar;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

final class ShiftSchedule {
    static final TimeZone IST = TimeZone.getTimeZone("Asia/Kolkata");
    final boolean inShift;
    final long lastEndMs;
    final long nextStartMs;
    final boolean isOffDay;
    final String offReason;
    final String offName;
    final String start;
    final long currentStartMs;

    private ShiftSchedule(boolean inShift, long lastEndMs, long nextStartMs, boolean isOffDay, String offReason, String offName, String start, long currentStartMs) {
        this.inShift = inShift;
        this.lastEndMs = lastEndMs;
        this.nextStartMs = nextStartMs;
        this.isOffDay = isOffDay;
        this.offReason = offReason;
        this.offName = offName;
        this.start = start;
        this.currentStartMs = currentStartMs;
    }

    static String shiftDayKey(long ms) {
        Calendar c = Calendar.getInstance(IST);
        c.setTimeInMillis(ms - 5 * 3600_000L);
        return String.format(Locale.US, "%04d-%02d-%02d",
            c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH));
    }

    static String dayScheduleType(JSONObject d, String dayKey) {
        if (d == null || dayKey == null || dayKey.isEmpty()) return "";
        JSONObject dash = d.optJSONObject("dashboard");
        JSONObject ledger = dash == null ? null : dash.optJSONObject("ledger");
        JSONObject days = ledger == null ? null : ledger.optJSONObject("days");
        JSONObject entry = days == null ? null : days.optJSONObject(dayKey);
        String type = entry == null ? "" : entry.optString("type", "").trim();
        if ("overtime".equals(type) || "paid_leave".equals(type) || "personal_leave".equals(type) || "public_holiday".equals(type)) {
            return type;
        }
        JSONObject leave = d.optJSONObject("leave");
        JSONArray entries = leave == null ? null : leave.optJSONArray("entries");
        if (entries != null) {
            for (int i = 0; i < entries.length(); i++) {
                JSONObject item = entries.optJSONObject(i);
                if (item != null && dayKey.equals(item.optString("day", ""))) {
                    String t = item.optString("type", "").trim();
                    if ("overtime".equals(t) || "paid_leave".equals(t) || "personal_leave".equals(t) || "public_holiday".equals(t)) {
                        return t;
                    }
                }
            }
        }
        return "";
    }

    /** What to call a day off: "Weekend", "On leave" or the holiday's own name. */
    static String offName(JSONObject d, String dayKey) {
        String reason = offReasonForDay(d, dayKey);
        if (reason.isEmpty()) return "";
        if (reason.equals("weekend")) return "Weekend";
        if (!reason.equals("public_holiday")) return "On leave";
        JSONObject dash = d.optJSONObject("dashboard"), ledger = dash == null ? null : dash.optJSONObject("ledger");
        JSONObject days = ledger == null ? null : ledger.optJSONObject("days"), day = days == null ? null : days.optJSONObject(dayKey);
        String label = day == null ? "" : day.optString("label", "").trim();
        return label.isEmpty() ? "Holiday" : label;
    }

    static String offReasonForDay(JSONObject d, String dayKey) {
        String type = dayScheduleType(d, dayKey);
        if ("overtime".equals(type)) return "";
        if ("paid_leave".equals(type) || "personal_leave".equals(type) || "public_holiday".equals(type)) {
            return type;
        }
        if (dayKey != null && dayKey.matches("\\d{4}-\\d{2}-\\d{2}")) {
            Calendar c = Calendar.getInstance(IST);
            c.clear();
            c.set(Integer.parseInt(dayKey.substring(0, 4)),
                Integer.parseInt(dayKey.substring(5, 7)) - 1,
                Integer.parseInt(dayKey.substring(8, 10)), 12, 0, 0);
            int dow = c.get(Calendar.DAY_OF_WEEK);
            if (dow == Calendar.SATURDAY || dow == Calendar.SUNDAY) {
                return "weekend";
            }
        }
        return "";
    }

    static boolean isWorkday(JSONObject d, String dayKey) {
        return offReasonForDay(d, dayKey).isEmpty();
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

        Calendar shiftStartCal = (Calendar) now.clone();
        shiftStartCal.set(Calendar.HOUR_OF_DAY, sh);
        shiftStartCal.set(Calendar.MINUTE, sm);
        shiftStartCal.set(Calendar.SECOND, 0);
        shiftStartCal.set(Calendar.MILLISECOND, 0);
        if (endMin < startMin && nowMin < endMin) {
            shiftStartCal.add(Calendar.DAY_OF_MONTH, -1);
        }

        String currentShiftDayKey = inShift
            ? shiftDayKey(shiftStartCal.getTimeInMillis() + 6 * 3600_000L)
            : shiftDayKey(nowMs);
        String offReason = offReasonForDay(d, currentShiftDayKey);
        boolean isOffDay = !offReason.isEmpty();
        if (isOffDay) inShift = false;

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
        for (int i = 0; i < 14; i++) {
            if (isWorkday(d, shiftDayKey(nextStart.getTimeInMillis() + 6 * 3600_000L))) break;
            nextStart.add(Calendar.DAY_OF_MONTH, 1);
        }

        return new ShiftSchedule(inShift, endCal.getTimeInMillis(), nextStart.getTimeInMillis(), isOffDay, offReason, offName(d, currentShiftDayKey), start, shiftStartCal.getTimeInMillis());
    }
}
