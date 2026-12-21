package app.cadence.partner;

import android.content.*;

/** Picks the timer up again after the phone restarts or Cadence updates, without opening the app. */
public class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        SharedPreferences prefs = context.getSharedPreferences("live", 0);
        Widget.refresh(context);
        if (!prefs.getBoolean("run", false) || !prefs.contains("code")) return;
        ShiftSchedule schedule = ShiftSchedule.fromPrefs(prefs, System.currentTimeMillis());
        if (!schedule.inShift) {
            ShiftStartJob.schedule(context, schedule.nextStartMs);
            return;
        }
        try {
            context.startForegroundService(new Intent(context, Monitor.class));
        } catch (RuntimeException e) {
            ShiftStartJob.schedule(context, System.currentTimeMillis());
        }
    }
}
