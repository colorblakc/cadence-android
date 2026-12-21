package app.cadence.partner;

import android.app.*;
import android.app.job.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.os.Build;

public class ShiftStartJob extends JobService {
    static final int JOB_ID = 6125;

    static void schedule(Context context, long triggerAtMs) {
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        if (scheduler == null) return;
        long delay = Math.max(1000L, triggerAtMs - System.currentTimeMillis());
        scheduler.schedule(new JobInfo.Builder(JOB_ID, new ComponentName(context, ShiftStartJob.class))
            .setMinimumLatency(delay)
            .setOverrideDeadline(delay + 5 * 60 * 1000L)
            .setPersisted(true)
            .build());
    }

    static void cancel(Context context) {
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        if (scheduler != null) scheduler.cancel(JOB_ID);
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        SharedPreferences prefs = getSharedPreferences("live", 0);
        if (!prefs.getBoolean("run", false) || !prefs.contains("code")) return false;
        ShiftSchedule schedule = ShiftSchedule.fromPrefs(prefs, System.currentTimeMillis());
        if (!schedule.inShift) {
            prefs.edit().putString("status", Monitor.offStatus(schedule)).apply();
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.cancel(1);
            ShiftStartJob.schedule(this, schedule.nextStartMs);
            Widget.refresh(this);
            return false;
        }
        try {
            startForegroundService(new Intent(this, Monitor.class));
        } catch (RuntimeException e) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            boolean told = prefs.getLong("toldShift", 0) == schedule.currentStartMs;
            prefs.edit().putLong("toldShift", schedule.currentStartMs).apply();
            if (!told && nm != null && nm.areNotificationsEnabled()
                    && (Build.VERSION.SDK_INT < 33 || checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED)) {
                nm.createNotificationChannel(new NotificationChannel("events", "Call and stream updates", NotificationManager.IMPORTANCE_DEFAULT));
                nm.notify(11, new Notification.Builder(this, "events")
                    .setSmallIcon(R.drawable.mark)
                    .setLargeIcon(android.graphics.BitmapFactory.decodeResource(getResources(), Monitor.avatarResource(this, "corner")))
                    .setContentTitle("Shift started")
                    .setContentText("Tap to resume Cadence live timer.")
                    .setContentIntent(Monitor.open(this))
                    .setAutoCancel(true)
                    .build());
            }
            // Android won't let it run in the background. Until Cadence is opened, still look every quarter of an hour.
            Monitor.refreshOnce(this);
            ShiftStartJob.schedule(this, System.currentTimeMillis() + 15 * 60000L);
        }
        return false;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return false;
    }
}
