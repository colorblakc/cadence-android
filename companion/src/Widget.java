package app.cadence.partner;

import android.appwidget.*;
import android.content.*;
import android.graphics.*;
import android.os.*;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;
import org.json.*;

/** Draws every widget size. What it says comes from Glance, so the widgets always agree with the app. */
public class Widget extends AppWidgetProvider {
    private static final int SMALL = WidgetLook.SMALL, MEDIUM = WidgetLook.MEDIUM, LARGE = WidgetLook.LARGE;
    private static final Class<?>[] PROVIDERS = {WidgetSmall.class, Widget.class, WidgetLarge.class};

    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        refresh(c);
        // With the timer service stopped, Android's half-hourly update is the only chance to look for news.
        if (!Monitor.running) Monitor.refreshOnce(c);
    }
    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle b) { refresh(c); }

    static void refresh(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        if (m == null) return;
        SharedPreferences prefs = c.getSharedPreferences("live", 0);
        JSONObject d = Monitor.readSavedData(prefs);
        long now = System.currentTimeMillis();
        Bitmap[] strip = new Bitmap[1]; // drawn once, the medium and large widgets share it
        for (int size = SMALL; size <= LARGE; size++)
            for (int id : m.getAppWidgetIds(new ComponentName(c, PROVIDERS[size])))
                try {
                    m.updateAppWidget(id, draw(c, prefs, d, now, dims(m.getAppWidgetOptions(id), size), strip));
                } catch (RuntimeException e) {
                    android.util.Log.e("Cadence", "Unable to draw the widget", e);
                }
    }

    /** Size class, width and height in dp. A resized widget switches to the layout that fits it; some launchers
     *  report nothing, then the widget keeps the size it was placed at. Portrait pairs MIN_WIDTH with MAX_HEIGHT.
     *  Landscape home screens are not handled: this app can't tell the launcher's rotation from the display's. */
    private static int[] dims(Bundle options, int placed) {
        int width = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH);
        int height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
        if (width <= 0 || height <= 0) return new int[]{placed, 110 + 140 * Math.min(placed, 1), placed == LARGE ? 250 : 110};
        return new int[]{width < 230 ? SMALL : height < 270 ? MEDIUM : LARGE, width, height};
    }

    private static String widgetTheme(SharedPreferences p, boolean jaanu) {
        if (!jaanu) return p.getString("theme", "spectrum");
        String classic = p.getString("jaanuClassic", "");
        return classic.isEmpty() ? p.getString("jaanuTheme", "lavender") : classic;
    }
    /** The glow of the state's card. WidgetLook has the table; the free colour follows the Appearance setting. */
    static int glow(String key, SharedPreferences p, boolean jaanu) {
        return WidgetLook.glow(key, widgetTheme(p, jaanu));
    }
    /** Label text: 45% glow and 55% white. */
    static int tint(int glow) { return WidgetLook.tint(glow); }

    private static RemoteViews draw(Context c, SharedPreferences p, JSONObject d, long now, int[] dim, Bitmap[] strip) {
        int size = dim[0], w = dim[1], h = dim[2];
        RemoteViews v = new RemoteViews(c.getPackageName(),
            size == SMALL ? R.layout.widget_small : size == MEDIUM ? R.layout.widget_medium : R.layout.widget_large);
        v.setOnClickPendingIntent(android.R.id.background, Monitor.open(c));
        boolean jaanu = "jaanu".equals(p.getString("mode", "jaanu")), paired = p.contains("code");
        Glance g = Monitor.glance(p, d, now);
        String key = g.key, label = g.label, word = g.word, when = g.when, unit = g.unit;
        long clock = g.up > 0 ? g.up : g.down;
        if (!paired || (!p.getBoolean("run", false) && !key.equals("off") && !key.equals("rest"))) {
            key = "lost"; label = "Cadence"; word = paired ? "Paused" : "Not paired"; when = "Open to connect"; unit = ""; clock = 0;
        }
        boolean quiet = key.equals("lost") && label.equals("Cadence");
        int glow = glow(key, p, jaanu);
        v.setInt(R.id.glow, "setColorFilter", glow);
        v.setInt(R.id.edge, "setColorFilter", glow);
        v.setTextColor(R.id.label, tint(glow));
        // A narrow medium widget uses the small wording so nothing is cut.
        boolean narrow = size == MEDIUM && w < 300;
        String text = WidgetLook.shorten(label, key, narrow ? SMALL : size);
        if (narrow || size == SMALL) when = WidgetLook.shortWhen(when, key);
        float labelSp = WidgetLook.fitDp(text, WidgetLook.textWidth(size, w), size == LARGE ? 16 : 14, 10);
        if (size == MEDIUM) { // label and when share the top row and shrink together
            float[] row = WidgetLook.topRow(text, when, WidgetLook.textWidth(size, w) - 10);
            labelSp = row[0];
            v.setTextViewTextSize(R.id.when, TypedValue.COMPLEX_UNIT_DIP, row[1]);
        }
        v.setTextViewText(R.id.label, text);
        v.setTextViewTextSize(R.id.label, TypedValue.COMPLEX_UNIT_DIP, labelSp);
        v.setTextViewText(R.id.when, when);

        boolean off = key.equals("off") || key.equals("rest");
        String[] facts = size == LARGE && !quiet ? Nights.facts(d, now, key, jaanu) : new String[0];
        boolean night = size != SMALL && !off && !quiet, tiles = facts.length > 0;
        int lines = WidgetLook.whenLines(when, size, w);
        boolean running = clock > 0, roomy = size == LARGE && !night; // roomy: the word sits on its "when"
        long absMs = Math.abs(now - clock);
        boolean hours = WidgetLook.hours(now - clock);
        float frameH = WidgetLook.frameHeight(size, h, lines, night, tiles);
        float wordPad = 0, heroSp, heroW;
        int heroLines = 1;
        v.setViewVisibility(R.id.clock, running ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.word, running ? View.GONE : View.VISIBLE);
        if (running) {
            boolean down = g.down > 0;
            heroSp = WidgetLook.clockDp(size, hours, w, h, lines, night, tiles);
            heroW = WidgetLook.clockWidth(absMs >= 10 * 3600000L ? "10:59:59" : hours ? "9:59:59" : "59:59", heroSp);
            v.setTextViewTextSize(R.id.clock, TypedValue.COMPLEX_UNIT_DIP, heroSp);
            v.setChronometerCountDown(R.id.clock, down);
            v.setChronometer(R.id.clock, SystemClock.elapsedRealtime() - now + clock, null, true);
        } else {
            v.setChronometer(R.id.clock, SystemClock.elapsedRealtime(), null, false);
            String shown = WidgetLook.nobreak(unit.isEmpty() || size == SMALL ? word : word + " " + unit);
            heroSp = WidgetLook.wordDp(shown, size, w, h, lines, night, tiles, roomy);
            float availW = WidgetLook.textWidth(size, w);
            heroLines = WidgetLook.wrapLines(shown, heroSp, availW);
            heroW = WidgetLook.maxLineWidth(shown, heroSp, availW);
            v.setTextViewText(R.id.word, shown);
            v.setTextViewTextSize(R.id.word, TypedValue.COMPLEX_UNIT_DIP, heroSp);
            wordPad = WidgetLook.topPad(frameH, heroLines, heroSp, roomy);
        }
        String pose = WidgetLook.pose(key, quiet, hours, running);
        float[] lay = WidgetLook.emoteLayout(pose, jaanu, size, w, frameH, heroW, heroSp, heroLines, running, wordPad);
        float dpx = dp(c);
        v.setViewPadding(running ? R.id.clock : R.id.word, Math.round(lay[2] * dpx), Math.round(lay[3] * dpx), 0, Math.round(lay[4] * dpx)); // every draw: updates reapply to the same view
        applyEmote(c, v, jaanu, pose, frameH, lay, dpx);
        v.setContentDescription(android.R.id.background, (label + " " + (running
            ? Math.abs(now - clock) / 60000 + " minutes" : word + " " + unit).trim() + ". " + when).trim());
        if (size == SMALL) return v;
        // A day off, an unpaired or a paused app has no night to show: the strip goes and the clock takes its room.
        v.setViewVisibility(R.id.strip, night ? View.VISIBLE : View.GONE);
        if (size == LARGE) {
            v.setViewVisibility(R.id.night, night ? View.VISIBLE : View.GONE);
            facts(v, facts, w);
        }
        if (night) {
            if (strip[0] == null) strip[0] = night(d, now, WidgetLook.free(widgetTheme(p, jaanu)));
            v.setImageViewBitmap(R.id.strip, strip[0]);
            if (size == LARGE) hours(v, d, now);
        }
        return v;
    }
    private static float dp(Context c) { return c.getResources().getDisplayMetrics().density; }

    /** Places the transparent character cutout in front of the clock/word inside the hero frame for depth. */
    private static void applyEmote(Context c, RemoteViews v, boolean jaanu, String pose, float frameH, float[] lay, float dpx) {
        int[] slots = {R.id.emote_right, R.id.emote_left, R.id.emote_bottom, R.id.emote_top};
        for (int id : slots) v.setViewVisibility(id, View.GONE);
        if (pose.isEmpty() || lay[0] <= 0 || lay[5] <= 0) return;
        int res = c.getResources().getIdentifier("widget_" + (jaanu ? "vadu_" : "jaanu_") + pose, "drawable", c.getPackageName());
        if (res == 0) return;
        int anc = WidgetLook.emoteAnchor(pose);
        int slot = slots[anc];
        int x = Math.round(lay[1] * dpx), restY = Math.max(0, Math.round((frameH - lay[0]) * dpx));
        if (anc == WidgetLook.ANCHOR_BOTTOM) v.setViewPadding(slot, x, restY, 0, 0);
        else if (anc == WidgetLook.ANCHOR_TOP) v.setViewPadding(slot, x, 0, 0, restY);
        else v.setViewPadding(slot, 0, restY, 0, 0);
        v.setImageViewResource(slot, res);
        v.setInt(slot, "setImageAlpha", Math.round(lay[5]));
        v.setViewVisibility(slot, View.VISIBLE);
    }

    /** Tonight's calls as a strip from the start of the shift to its end, 480x64 and shared by the widgets that show it. */
    private static Bitmap night(JSONObject d, long now, int accent) {
        ShiftSchedule s = ShiftSchedule.fromData(d, now);
        long from = s.currentStartMs, to = s.lastEndMs;
        if (to <= from) to = from + 9 * 3600000L;
        int w = 480, h = 64;
        Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(b);
        float xnow = Math.min(w, Math.max(0, (now - from) * (float) w / (to - from)));
        Paint free = new Paint(Paint.ANTI_ALIAS_FLAG);
        free.setColor(accent);
        free.setAlpha(51);
        if (xnow > 0) canvas.drawRoundRect(2, 6, xnow, h - 6, 10, 10, free);
        Paint call = new Paint(Paint.ANTI_ALIAS_FLAG);
        call.setShader(new LinearGradient(0, 6, 0, h - 6, new int[]{0xffffc38a, 0xffff9640, 0xffc4621a}, new float[]{0, .55f, 1}, Shader.TileMode.CLAMP));
        for (long[] c : Nights.calls(d, now, Nights.day(now))) {
            float a = (c[0] - from) * (float) w / (to - from), z = (c[1] - from) * (float) w / (to - from);
            if (z > 0 && a < w) canvas.drawRoundRect(Math.max(a, 0), 6, Math.min(Math.max(z, a + 8), w), h - 6, 10, 10, call);
        }
        long next = Monitor.fields(d).optLong("next");
        if (next > now && next < to) {
            Paint box = new Paint(Paint.ANTI_ALIAS_FLAG);
            box.setColor(accent);
            box.setStyle(Paint.Style.STROKE);
            box.setStrokeWidth(3);
            float a = (next - from) * (float) w / (to - from);
            Paint fill = new Paint(free);
            fill.setAlpha(36);
            canvas.drawRoundRect(a, 7, Math.min(w - 2, a + 3600000f * w / (to - from)), h - 7, 10, 10, fill);
            canvas.drawRoundRect(a, 7, Math.min(w - 2, a + 3600000f * w / (to - from)), h - 7, 10, 10, box);
        }
        float x = (now - from) * (float) w / (to - from);
        if (x > 0 && x < w) {
            Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
            line.setColor(Color.WHITE);
            line.setShadowLayer(8, 0, 0, 0x99ffffff);
            canvas.drawRect(x - 2, 0, x + 2, h, line);
        }
        return b;
    }

    private static void hours(RemoteViews v, JSONObject d, long now) {
        ShiftSchedule s = ShiftSchedule.fromData(d, now);
        long from = s.currentStartMs, to = s.lastEndMs <= from ? from + 9 * 3600000L : s.lastEndMs;
        v.setTextViewText(R.id.h0, Nights.hour(from));
        v.setTextViewText(R.id.h1, Nights.hour((from + to) / 2));
        v.setTextViewText(R.id.h2, Nights.hour(to));
    }

    /** Up to three tiles; one with nothing to say disappears and the others share its room. */
    private static void facts(RemoteViews v, String[] f, int w) {
        int[][] ids = {{R.id.t1, R.id.f1l, R.id.f1v}, {R.id.t2, R.id.f2l, R.id.f2v}, {R.id.t3, R.id.f3l, R.id.f3v}};
        v.setViewVisibility(R.id.facts, f.length == 0 ? View.GONE : View.VISIBLE);
        for (int i = 0; i < 3; i++) {
            boolean has = i * 2 < f.length;
            v.setViewVisibility(ids[i][0], has ? View.VISIBLE : View.GONE);
            if (!has) continue;
            v.setTextViewText(ids[i][1], f[i * 2]);
            v.setTextViewTextSize(ids[i][1], TypedValue.COMPLEX_UNIT_DIP, WidgetLook.fitDp(f[i * 2], (w - 40 - 16) / Math.max(1, f.length / 2) - 18, 11, 9));
            v.setTextViewText(ids[i][2], f[i * 2 + 1]);
        }
    }
}
