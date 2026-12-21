package app.cadence.partner;

import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.*;
import org.json.JSONObject;
import java.net.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import java.text.SimpleDateFormat;

public class Monitor extends Service {
    static volatile boolean running = false;
    private static final ExecutorService ONCE = Executors.newSingleThreadExecutor();
    final ScheduledExecutorService worker = Executors.newSingleThreadScheduledExecutor();
    SharedPreferences prefs;
    NotificationManager manager;

    private ConnectivityManager network;
    private final ConnectivityManager.NetworkCallback online = new ConnectivityManager.NetworkCallback() {
        @Override public void onAvailable(Network n) { pollNow(); }
    };
    private final BroadcastReceiver wake = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) { pollNow(); }
    };

    private void pollNow() {
        try { worker.execute(this::safePoll); } catch (RejectedExecutionException ignored) {}
    }

    private long polledMs, gapMs = 5_000L; // only the worker thread touches these

    /** The timer's turn, every 5 s: skipped while nothing can change soon, unless the app is open. */
    private void timedPoll() {
        if (!Main.foreground && System.currentTimeMillis() - polledMs < gapMs - 1_000L) return;
        safePoll();
    }

    /** Anything thrown out of a repeating task cancels it for good, and the app would stay offline until it is reopened. */
    private void safePoll() {
        polledMs = System.currentTimeMillis();
        try { poll(); } catch (RuntimeException e) { android.util.Log.e("Cadence", "Update failed", e); }
        try {
            long now = System.currentTimeMillis();
            JSONObject d = readSavedData(prefs);
            ShiftSchedule s = ShiftSchedule.fromData(d, now);
            gapMs = Glance.pollGap(Main.foreground, s.inShift, activeCall(d, now), now, s.nextStartMs, fields(d).optLong("next"), s.lastEndMs);
        } catch (RuntimeException e) { gapMs = 5_000L; }
    }

    public IBinder onBind(Intent i) { return null; }

    static PendingIntent open(Context c) {
        return PendingIntent.getActivity(c, 0, new Intent(c, Main.class), PendingIntent.FLAG_IMMUTABLE);
    }
    static PendingIntent openChat(Context c) {
        Intent i = new Intent(c, Main.class).putExtra("tab", "chat").addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, 12, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    static boolean sameShiftDay(long aMs, long bMs) {
        return aMs > 0 && bMs > 0 && Math.floorDiv(aMs + 1800000L, 86400000L) == Math.floorDiv(bMs + 1800000L, 86400000L);
    }

    static int avatarResource(Context c, String state) {
        boolean jaanu = c.getSharedPreferences("live", 0).getString("mode", "jaanu").equals("jaanu");
        String pose;
        switch (state) {
            case "working": pose = "side"; break;
            case "finishing": pose = "tilt"; break;
            case "upcoming": pose = "top"; break;
            case "message": pose = "booth_heart"; break;
            case "surprised": pose = "booth_surprised"; break;
            case "worried": pose = "booth_worried"; break;
            case "thought": pose = "booth_thought"; break;
            case "soft": pose = "booth_soft"; break;
            case "question": pose = "booth_question"; break;
            case "offline": pose = "half"; break;
            case "idle": pose = "bottom"; break;
            default: pose = "corner";
        }
        int id = c.getResources().getIdentifier((jaanu ? "vadu_" : "jaanu_") + pose, "drawable", c.getPackageName());
        return id == 0 ? R.drawable.mark : id;
    }

    static int avatarPoseResource(Context c, String pose) {
        if (pose == null || !pose.matches("corner|side|bottom|top|tilt|closeup|half|booth_heart|booth_surprised|booth_worried|booth_question|booth_thought|booth_soft"))
            pose = "booth_heart";
        boolean jaanu = c.getSharedPreferences("live", 0).getString("mode", "jaanu").equals("jaanu");
        int id = c.getResources().getIdentifier((jaanu ? "vadu_" : "jaanu_") + pose, "drawable", c.getPackageName());
        return id == 0 ? avatarResource(c, "message") : id;
    }

    /** The live fields: tonight's last known ones when the Mac has gone quiet. */
    static JSONObject fields(JSONObject d) {
        JSONObject last = d.optJSONObject("last");
        return last != null && !d.optBoolean("online") ? last : d;
    }

    static Glance glance(SharedPreferences prefs, JSONObject d, long now) {
        JSONObject f = fields(d);
        ShiftSchedule schedule = ShiftSchedule.fromData(d, now);
        Glance.Input i = new Glance.Input();
        i.jaanu = "jaanu".equals(prefs.getString("mode", "jaanu"));
        i.now = now;
        i.seen = d.optLong("seen");
        i.start = f.optLong("start");
        i.idle = f.optLong("idle");
        i.next = f.optLong("next");
        i.ended = f.optBoolean("ended") || f.optInt("ended") == 1;
        i.low = f.optDouble("low", 0);
        i.high = f.optDouble("high", 0);
        i.left = f.has("left") ? f.optInt("left") : -1;
        i.inShift = schedule.inShift;
        i.off = schedule.offName;
        i.nextShift = schedule.nextStartMs;
        i.shiftStart = schedule.start;
        return Glance.of(i);
    }

    static boolean activeCall(JSONObject d, long now) {
        return fields(d).optLong("start") > 0 && now - d.optLong("seen") < Glance.STALE;
    }

    static JSONObject readSavedData(SharedPreferences prefs) {
        try {
            return new JSONObject(prefs.getString("data", "{}"));
        } catch (Exception ignored) {
            return new JSONObject();
        }
    }

    static Notification.Builder buildNotification(Context c, SharedPreferences prefs, String channel, String title, String line) {
        String state = "corner";
        if ("live".equals(channel)) {
            try {
                JSONObject d = readSavedData(prefs);
                String key = glance(prefs, d, System.currentTimeMillis()).key;
                state = key.equals("call") ? "working" : key.equals("fin") ? "finishing" : key.equals("next") ? "upcoming"
                    : key.equals("lost") ? "offline" : "idle";
            } catch (Exception ignored) {
                state = "offline";
            }
        } else if (channel.startsWith("eta-")) state = "message";
        else if (channel.startsWith("event-begin-")) state = "surprised";
        else if (channel.startsWith("event-stream-")) state = "worried";
        else if (channel.startsWith("event-reminder-")) state = "thought";
        else if (channel.startsWith("event-plans-")) state = "message";
        else if (channel.startsWith("event-goodnight-")) state = "soft";
        else if (channel.startsWith("free")) state = "message";
        return new Notification.Builder(c, channel).setSmallIcon(R.drawable.mark)
            .setLargeIcon(android.graphics.BitmapFactory.decodeResource(c.getResources(), avatarResource(c, state)))
            .setContentIntent(open(c)).setContentTitle(title).setContentText(line)
            .setStyle(new Notification.BigTextStyle().bigText(line)).setShowWhen(false);
    }

    Notification.Builder notification(String channel, String title, String line) {
        return buildNotification(this, prefs, channel, title, line);
    }

    public void onCreate() {
        running = true;
        prefs = getSharedPreferences("live", 0);
        manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel("live", "Live timer", 2));
        manager.createNotificationChannel(new NotificationChannel("events", "Call and stream updates", 3));
        manager.cancel(11);
        Sounds.channel(this);
        Sounds.etaChannel(this);
        Sounds.chatChannel(this);
        startForeground(1, liveNotification());
        worker.scheduleWithFixedDelay(this::timedPoll, 0, 5, TimeUnit.SECONDS);
        // Don't wait for the next turn when there is a reason to look now: the network is back, or the screen came on.
        registerReceiver(wake, new IntentFilter(Intent.ACTION_SCREEN_ON));
        network = getSystemService(ConnectivityManager.class);
        try { network.registerDefaultNetworkCallback(online); } catch (RuntimeException e) { network = null; }
        worker.scheduleWithFixedDelay(() -> Updater.checkInBackground(this), 10, 15 * 60, TimeUnit.SECONDS);
        worker.scheduleWithFixedDelay(() -> PushService.register(this), 30, 60 * 60, TimeUnit.SECONDS);
    }

    String channelFor(String key) {
        switch (key) {
            case "free": return Sounds.channel(this);
            case "begin": return Sounds.eventChannel(this, key, "Call started", "call-alert", new long[]{0, 180, 120, 180, 120, 350});
            case "stream": return Sounds.eventChannel(this, key, "Stream ended", "stream-alert", new long[]{0, 500});
            case "reminder": return Sounds.eventChannel(this, key, "Next call reminder", "reminder-alert", new long[]{0, 120, 120, 120});
            case "plans": return Sounds.eventChannel(this, key, "Time together", "plans-alert", new long[]{0, 120, 100, 280});
            case "goodnight": return Sounds.eventChannel(this, key, "Goodnight", "goodnight-alert", new long[]{0, 350, 200, 120});
            default: return "events";
        }
    }

    public int onStartCommand(Intent i, int flags, int id) {
        if (i != null && "app.cadence.partner.PUSH_REFRESH".equals(i.getAction()) && !worker.isShutdown())
            pollNow();
        return START_STICKY;
    }

    public void onDestroy() {
        running = false;
        worker.shutdownNow();
        try { unregisterReceiver(wake); } catch (IllegalArgumentException ignored) {}
        if (network != null) try { network.unregisterNetworkCallback(online); } catch (IllegalArgumentException ignored) {}
        super.onDestroy();
    }

    static String time(long ms) {
        SimpleDateFormat f = new SimpleDateFormat("h:mm a", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("Asia/Kolkata"));
        return f.format(new Date(ms)) + " IST";
    }

    static String detail(JSONObject d) {
        long next = d.optLong("next");
        String upcoming = next > System.currentTimeMillis() ? "Next " + time(next) : "No next call shown";
        if (d.optLong("start") == 0) return upcoming;
        if (!d.has("left")) return "Checking files · " + upcoming;
        String eta = d.optBoolean("ended") ? "Stream ended · ~" + (int) Math.ceil(d.optDouble("low") / 60)
            + "–" + (int) Math.ceil(d.optDouble("high") / 60) + " min" : "Streaming";
        return d.optInt("left") + " files left · " + eta;
    }

    static boolean inQuietHours(SharedPreferences prefs) {
        if (!prefs.getBoolean("quiet", true)) return false;
        Calendar c = Calendar.getInstance();
        int now = c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE);
        String[] a = prefs.getString("quietStart", "00:00").split(":"), b = prefs.getString("quietEnd", "06:00").split(":");
        int start = Integer.parseInt(a[0]) * 60 + Integer.parseInt(a[1]), end = Integer.parseInt(b[0]) * 60 + Integer.parseInt(b[1]);
        return start == end || (start < end ? now >= start && now < end : now >= start || now < end);
    }

    boolean inQuietHours() {
        return inQuietHours(prefs);
    }

    void alert(String key, int id, String title, String line) {
        boolean defaultOn = key.equals("free") || key.equals("goodnight") || key.equals("plans");
        if (prefs.getString("mode", "jaanu").equals("vadu")) return;
        if (prefs.getBoolean(key, defaultOn) && !inQuietHours()) manager.notify(id, notification(channelFor(key), title, line)
            .setOngoing(false).setAutoCancel(true).build());
    }

    static boolean canNotify(Context context, NotificationManager manager, String channelId) {
        NotificationChannel channel = manager.getNotificationChannel(channelId);
        return manager.areNotificationsEnabled() && channel != null && channel.getImportance() != NotificationManager.IMPORTANCE_NONE
            && (Build.VERSION.SDK_INT < 33 || context.checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED);
    }

    static void notifyShiftEndedIfNeeded(Context context, SharedPreferences prefs, NotificationManager manager, JSONObject d, long nowMs, ShiftSchedule schedule) {
        if (!"jaanu".equals(prefs.getString("mode", "jaanu"))) return;
        if (!prefs.getBoolean("goodnight", true) || inQuietHours(prefs)) return;
        long endTime = schedule.lastEndMs;
        if (nowMs >= endTime && nowMs - endTime < 2 * 60 * 60 * 1000L && prefs.getLong("goodnightShift", 0) != endTime) {
            String channel = Sounds.eventChannel(context, "goodnight", "Goodnight", "goodnight-alert", new long[]{0, 350, 200, 120});
            if (!canNotify(context, manager, channel)) return;
            try {
                manager.notify(8, buildNotification(context, prefs, channel, "Vadu is probably sleeping", "Shift ended at " + time(endTime))
                    .setOngoing(false)
                    .setAutoCancel(true)
                    .build());
                prefs.edit().putLong("goodnightShift", endTime).apply();
            } catch (RuntimeException ignored) {}
        }
    }

    /** The ongoing timer says the same thing as the app and the widgets. */
    Notification liveNotification() {
        Glance g = glance(prefs, readSavedData(prefs), System.currentTimeMillis());
        String title = g.word.isEmpty() ? g.label : g.label + " " + g.word + (g.unit.isEmpty() ? "" : " " + g.unit);
        Notification.Builder b = notification("live", title, g.when).setOngoing(true).setOnlyAlertOnce(true);
        if (g.up > 0 || g.down > 0) b.setWhen(g.up + g.down).setShowWhen(true).setUsesChronometer(true).setChronometerCountDown(g.down > 0);
        return b.build();
    }

    static String offStatus(ShiftSchedule schedule) {
        if (schedule != null && schedule.isOffDay) {
            return "weekend".equals(schedule.offReason) ? "Weekend · Paused" : "On leave · Paused";
        }
        return "Shift ended";
    }

    void endShift(JSONObject d, ShiftSchedule schedule) {
        long nowMs = System.currentTimeMillis();
        if (ShiftSchedule.isWorkday(d, ShiftSchedule.shiftDayKey(schedule.lastEndMs - 1))) {
            notifyShiftEndedIfNeeded(this, prefs, manager, d, nowMs, schedule);
        }
        prefs.edit().putString("status", offStatus(schedule)).apply();
        stopForeground(STOP_FOREGROUND_REMOVE);
        manager.cancel(1);
        ShiftStartJob.schedule(this, schedule.nextStartMs);
        Widget.refresh(this);
        running = false;
        worker.shutdownNow();
        stopSelf();
    }

    String finishedTitle() {
        if (!prefs.getBoolean("rotation", true)) {
            prefs.edit().putString("lastFreeAvatar", "booth_heart").apply();
            return prefs.getString("message", "Vadu is free now");
        }
        String[] messages = prefs.getString("rotationMessages", "Vadu is free now ❤️\nA little time together ❤️\nWork is done, say hello ❤️").split("\\n");
        int index = Math.floorMod(prefs.getInt("rotationIndex", 0), messages.length);
        String[] poses = {"booth_heart", "booth_soft", "booth_surprised", "booth_thought", "booth_worried", "booth_question"};
        prefs.edit().putInt("rotationIndex", index + 1).putString("lastFreeAvatar", poses[index % poses.length]).apply();
        return messages[index];
    }

    static String etaGreeting(String name) {
        switch (name) {
            case "baby mashooka": return "Baby mashooka 🥰";
            case "my dalring": return "My dalring 💗";
            case "Babdie": return "Babdie 🫶";
            case "Babloo baal": return "Babloo baal 🥹";
            case "Shonu darling": return "Shonu darling 💕";
            default: return name;
        }
    }

    static String etaMessage(JSONObject eta) {
        String message = eta.optString("message", "").trim();
        if (!message.isEmpty()) return message;
        String label = eta.optString("label", "");
        return label.equals("<1 hour") || label.equals("1–2 hours") ? "I’ll be there soon 🫶" : "Sorry bacchu, it might take a bit of time 🥺";
    }

    static String etaDetail(JSONObject eta) {
        String label = eta.optString("label", "Estimate unavailable");
        long at = eta.optLong("at"), hour = 3600000L;
        switch (label) {
            case "<1 hour": return label + " · by " + time(at + hour);
            case "1–2 hours": return label + " · " + time(at + hour) + " – " + time(at + 2 * hour);
            case "2–3 hours": return label + " · " + time(at + 2 * hour) + " – " + time(at + 3 * hour);
            case "3–4 hours": return label + " · " + time(at + 3 * hour) + " – " + time(at + 4 * hour);
            case "4+ hours": return label + " · after " + time(at + 4 * hour);
            default: return label;
        }
    }

    static JSONObject fetchSnapshot(String code) throws Exception {
        return Relay.fetch(Relay.URL, code, "", null).data;
    }

    static JSONObject fetchSnapshot(SharedPreferences prefs) throws Exception {
        String code = prefs.getString("code", "");
        JSONObject saved = readSavedData(prefs);
        String tag = code.equals(prefs.getString("statusEtagCode", "")) ? prefs.getString("statusEtag", "") : "";
        try {
            Relay.SnapshotResult res = Relay.fetch(Relay.URL, code, tag, saved);
            String nextTag = res.etag == null ? "" : res.etag;
            if (!nextTag.equals(prefs.getString("statusEtag", "")) || !code.equals(prefs.getString("statusEtagCode", ""))) {
                prefs.edit().putString("statusEtag", nextTag).putString("statusEtagCode", code).apply();
            }
            return res.data;
        } catch (javax.crypto.AEADBadTagException e) {
            prefs.edit().remove("statusEtag").remove("statusEtagCode").apply();
            throw e;
        }
    }

    static void refreshOnce(Context context) {
        refreshOnce(context, null);
    }

    static void refreshOnce(Context context, java.util.function.Consumer<Boolean> onDone) {
        Context app = context.getApplicationContext();
        ONCE.execute(() -> {
            boolean fetched = false;
            try {
                SharedPreferences prefs = app.getSharedPreferences("live", 0);
                NotificationManager nm = app.getSystemService(NotificationManager.class);
                if (nm == null || !prefs.getBoolean("run", false) || !prefs.contains("code")) return;
                try {
                    JSONObject d = fetchSnapshot(prefs);
                    fetched = true;
                    Main.flushPendingReplies(app);
                    boolean online = d.optBoolean("online");
                    long start = d.optLong("start");
                    prefs.edit().putString("data", d.toString()).apply();
                    syncReplyReceipts(prefs, d);
                    receiveMacReplies(app, prefs, nm, d);
                    long nowMs = System.currentTimeMillis();
                    ShiftSchedule schedule = ShiftSchedule.fromData(d, nowMs);
                    if (schedule.inShift || activeCall(d, nowMs)) {
                        prefs.edit().putString("status", online ? "Live" : "HUD offline").apply();
                        if (!running) try {
                            app.startForegroundService(new Intent(app, Monitor.class));
                        } catch (RuntimeException ignored) {}
                        Widget.refresh(app);
                    } else {
                        if (ShiftSchedule.isWorkday(d, ShiftSchedule.shiftDayKey(schedule.lastEndMs - 1))) {
                            notifyShiftEndedIfNeeded(app, prefs, nm, d, nowMs, schedule);
                        }
                        prefs.edit().putString("status", offStatus(schedule)).apply();
                        nm.cancel(1);
                        ShiftStartJob.schedule(app, schedule.nextStartMs);
                        Widget.refresh(app);
                    }
                } catch (javax.crypto.AEADBadTagException e) {
                    prefs.edit().putString("status", "Check pairing code").apply();
                    Widget.refresh(app);
                } catch (Exception e) {
                    long nowMs = System.currentTimeMillis();
                    JSONObject d = readSavedData(prefs);
                    ShiftSchedule schedule = ShiftSchedule.fromData(d, nowMs);
                    if (!schedule.inShift && !activeCall(d, nowMs)) {
                        if (ShiftSchedule.isWorkday(d, ShiftSchedule.shiftDayKey(schedule.lastEndMs - 1))) {
                            notifyShiftEndedIfNeeded(app, prefs, nm, d, nowMs, schedule);
                        }
                        prefs.edit().putString("status", offStatus(schedule)).apply();
                        nm.cancel(1);
                        ShiftStartJob.schedule(app, schedule.nextStartMs);
                    } else {
                        prefs.edit().putString("status", "Relay unreachable").apply();
                    }
                    Widget.refresh(app);
                }
            } finally {
                if (onDone != null) onDone.accept(fetched);
            }
        });
    }

    void poll() {
        if (worker.isShutdown()) return;
        try {
            JSONObject old = readSavedData(prefs);
            JSONObject d = fetchSnapshot(prefs);
            Main.flushPendingReplies(this);
            update(d, old);
        } catch (javax.crypto.AEADBadTagException e) {
            offline("Check pairing code");
        } catch (Exception e) {
            offline("Relay unreachable");
        }
    }

    void offline(String message) {
        if (worker.isShutdown()) return;
        if (!"Check pairing code".equals(message)) {
            long nowMs = System.currentTimeMillis();
            JSONObject d = readSavedData(prefs);
            ShiftSchedule schedule = ShiftSchedule.fromData(d, nowMs);
            if (!schedule.inShift && !activeCall(d, nowMs)) {
                endShift(d, schedule);
                return;
            }
            // One missed update isn't offline.
            if (nowMs - d.optLong("seen") < Glance.STALE) message = "Live";
        }
        prefs.edit().putString("status", message).apply();
        manager.notify(1, liveNotification());
        Widget.refresh(this);
    }

    static void syncReplyReceipts(SharedPreferences prefs, JSONObject d) {
        String lastId = prefs.getString("replyLastId", "");
        if (lastId.isEmpty() || Main.hasPendingReply(prefs, lastId)) return;
        org.json.JSONArray receipts = d.optJSONArray("replyReceipts");
        if (receipts == null) return;
        for (int i = 0; i < receipts.length(); i++) {
            JSONObject r = receipts.optJSONObject(i);
            if (r != null && lastId.equals(r.optString("id"))) {
                String st = r.optString("status", "");
                String cur = prefs.getString("replyStatus", "");
                if ("seen".equals(st)) {
                    if (!"Seen by Vadu".equals(cur)) prefs.edit().putString("replyStatus", "Seen by Vadu").apply();
                } else if ("delivered".equals(st)) {
                    if (!"Seen by Vadu".equals(cur) && !"Delivered to Vadu’s Mac".equals(cur))
                        prefs.edit().putString("replyStatus", "Delivered to Vadu’s Mac").apply();
                }
                return;
            }
        }
    }

    static boolean hasRecentMacReply(JSONObject d, long maxAgeMs) {
        org.json.JSONArray messages = d == null ? null : d.optJSONArray("macReplies");
        if (messages == null) return false;
        long now = System.currentTimeMillis();
        for (int i = 0; i < messages.length(); i++) {
            JSONObject item = messages.optJSONObject(i);
            if (item == null) continue;
            String id = item.optString("id", "").trim(), text = item.optString("text", "").trim();
            long at = item.optLong("at");
            if (!id.isEmpty() && !text.isEmpty() && at > 0 && at <= now + 300000 && now - at < maxAgeMs) {
                return true;
            }
        }
        return false;
    }

    static synchronized int receiveMacReplies(Context context, SharedPreferences prefs, NotificationManager manager, JSONObject d) {
        if (!"jaanu".equals(prefs.getString("mode", "jaanu"))) return 0;
        org.json.JSONArray messages = d == null ? null : d.optJSONArray("macReplies");
        if (messages == null) return 0;
        java.util.LinkedHashSet<String> seen = new java.util.LinkedHashSet<>();
        try {
            org.json.JSONArray saved = new org.json.JSONArray(prefs.getString("seenMacReplies", "[]"));
            for (int i = 0; i < saved.length(); i++) seen.add(saved.optString(i));
        } catch (Exception ignored) {}
        boolean enabled = prefs.getBoolean("partnerMessages", true);
        String messageChannel = Sounds.chatChannel(context);
        boolean canNotify = canNotify(context, manager, messageChannel);
        boolean inForeground = Main.foreground;
        long now = System.currentTimeMillis();
        int notified = 0;
        boolean anyRecent = false;
        boolean seenChanged = false;
        java.util.ArrayList<String> deliveredIds = new java.util.ArrayList<>();
        for (int i = 0; i < messages.length(); i++) {
            JSONObject item = messages.optJSONObject(i);
            if (item == null) continue;
            String id = item.optString("id", "").trim(), text = item.optString("text", "").trim();
            long at = item.optLong("at");
            if (id.isEmpty() || text.isEmpty()) continue;
            boolean recent = at > 0 && at <= now + 300000 && sameShiftDay(at, now);
            if (recent) {
                anyRecent = true;
                deliveredIds.add(id);
            }
            if (seen.contains(id)) continue;
            if (!inForeground && enabled && recent && !canNotify) continue;
            if (!inForeground && enabled && recent) {
                try {
                    manager.cancel(89);
                    int notifId = 10000 + (id.hashCode() & 0x3fffffff);
                    Notification.Builder b = buildNotification(context, prefs, messageChannel, "Vadu 💌", text)
                        .setLargeIcon(android.graphics.BitmapFactory.decodeResource(context.getResources(), avatarPoseResource(context, item.optString("avatar", "booth_heart"))))
                        .setContentIntent(openChat(context))
                        .setOnlyAlertOnce(true)
                        .setAutoCancel(true);
                    if (Build.VERSION.SDK_INT >= 26) {
                        Intent replyIntent = new Intent(context, NotificationReplyReceiver.class)
                            .setAction(NotificationReplyReceiver.ACTION_INLINE_REPLY)
                            .putExtra(NotificationReplyReceiver.EXTRA_NOTIF_ID, notifId)
                            .putExtra(NotificationReplyReceiver.EXTRA_MSG_ID, id)
                            .putExtra(NotificationReplyReceiver.EXTRA_MSG_TEXT, text);
                        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                        PendingIntent replyPi = PendingIntent.getBroadcast(context, notifId, replyIntent, piFlags);
                        RemoteInput remoteInput = new RemoteInput.Builder(NotificationReplyReceiver.KEY_REPLY_TEXT)
                            .setLabel("Reply to Vadu…")
                            .build();
                        Notification.Action replyAction = new Notification.Action.Builder((android.graphics.drawable.Icon) null, "Reply", replyPi)
                            .addRemoteInput(remoteInput)
                            .build();
                        b.addAction(replyAction);
                    }
                    manager.notify(notifId, b.build());
                    notified++;
                } catch (RuntimeException e) {
                    android.util.Log.e("Cadence", "Unable to show partner message", e);
                    continue;
                }
            }
            seen.add(id);
            seenChanged = true;
            while (seen.size() > 200) seen.remove(seen.iterator().next());
        }
        if (anyRecent) manager.cancel(89);
        if (seenChanged) prefs.edit().putString("seenMacReplies", new org.json.JSONArray(seen).toString()).apply();
        if (!deliveredIds.isEmpty()) Main.queueMacReceipt(context, deliveredIds, "delivered");
        return notified;
    }

    void update(JSONObject d, JSONObject old) {
        if (worker.isShutdown()) return;
        boolean online = d.optBoolean("online");
        long start = d.optLong("start"), finish = d.optLong("finished");
        prefs.edit().putString("data", d.toString()).apply();
        syncReplyReceipts(prefs, d);
        receiveMacReplies(this, prefs, manager, d);
        long nowMs = System.currentTimeMillis();
        ShiftSchedule schedule = ShiftSchedule.fromData(d, nowMs);
        if (!online) {
            offline("HUD offline");
            return;
        }
        prefs.edit().putString("status", "Live").apply();
        JSONObject was = fields(old);
        // After a short gap the alerts still work, but nothing that began long ago is announced as new.
        boolean known = old.optBoolean("online") || was.has("start");
        if (!schedule.inShift && start == 0) {
            endShift(d, schedule);
            return;
        }
        JSONObject eta = d.optJSONObject("eta"), prior = old.optJSONObject("eta");
        long etaAt = eta == null ? 0 : eta.optLong("at"), lastEta = prefs.getLong("lastManualEta", 0);
        if (etaAt > 0) {
            boolean initial = !prefs.getBoolean("etaBaseline", false);
            prefs.edit().putBoolean("etaBaseline", true).putLong("lastManualEta", Math.max(lastEta, etaAt)).apply();
            if (!initial && etaAt > lastEta && etaAt > (prior == null ? 0 : prior.optLong("at"))
                    && nowMs - etaAt < 120000 && !inQuietHours()
                    && prefs.getString("mode", "jaanu").equals("jaanu"))
                manager.notify(10, notification(Sounds.etaChannel(this), etaGreeting(eta.optString("name", "baby mashooka")), etaMessage(eta) + " · " + etaDetail(eta))
                    .setLargeIcon(android.graphics.BitmapFactory.decodeResource(getResources(), avatarResource(this, ("<1 hour".equals(eta.optString("label")) || "1–2 hours".equals(eta.optString("label"))) ? "message" : "worried")))
                    .setAutoCancel(true).build());
        } else if (!prefs.getBoolean("etaBaseline", false)) prefs.edit().putBoolean("etaBaseline", true).apply();
        if (old.has("finished") && finish > old.optLong("finished") && start == 0
                && nowMs - finish < 120000) {
            String freeMessage = finishedTitle();
            prefs.edit().putString("lastFreeTitle", freeMessage).putLong("lastFreeAt", finish).apply();
            alert("free", 2, freeMessage, "Portal idle since " + time(finish) + " · " + detail(d));
        }
        if (start > 0 && known) {
            if (was.optLong("start") != start && (old.optBoolean("online") || nowMs - start < 15 * 60000L)) alert("begin", 3, prefs.getString("startMessage", "Vadu is on a call"), detail(d));
            if (d.optBoolean("ended") && !was.optBoolean("ended"))
                alert("stream", 4, "Stream ended · Still working", detail(d));
        }
        long next = d.optLong("next"), remaining = next - nowMs;
        if (prefs.getString("mode", "jaanu").equals("vadu")) {
            long oldNext = was.optLong("next"), oldStart = was.optLong("start");
            if (known && !inQuietHours()) {
                if (next > nowMs && next != oldNext && prefs.getLong("vaduNext", 0) != next) {
                    prefs.edit().putLong("vaduNext", next).apply();
                    manager.notify(9, notification(channelFor("begin"), "Call on PC", "Scheduled for " + time(next)).setAutoCancel(true).build());
                } else if (start > 0 && start != oldStart && (old.optBoolean("online") || nowMs - start < 15 * 60000L) && !(oldNext > 0 && Math.abs(start - oldNext) < 30 * 60000L)) {
                    manager.notify(9, notification(channelFor("begin"), "Call on PC", "Work has started.").setAutoCancel(true).build());
                }
            }
        }
        if (start == 0 && next > 0 && remaining > 0 && remaining <= 5 * 60000L
                && prefs.getLong("reminded", 0) != next && prefs.getBoolean("reminder", false)) {
            prefs.edit().putLong("reminded", next).apply();
            alert("reminder", 6, "A little time together", "Next call at " + time(next));
        }
        if (start == 0 && next > 0 && remaining >= 60 * 60000L && prefs.getString("mode", "jaanu").equals("jaanu") && prefs.getBoolean("plans", true)
                && prefs.getLong("plansNext", 0) != next && !inQuietHours()) {
            prefs.edit().putLong("plansNext", next).apply();
            alert("plans", 7, "Time for us? ❤️", "Free until the next call at " + time(next));
        }
        manager.notify(1, liveNotification());
        Widget.refresh(this);
    }
}
