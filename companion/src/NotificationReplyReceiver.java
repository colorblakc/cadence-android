package app.cadence.partner;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.RemoteInput;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.BitmapFactory;
import android.os.Bundle;
import org.json.JSONObject;
import java.util.Collections;

public class NotificationReplyReceiver extends BroadcastReceiver {
    static final String ACTION_INLINE_REPLY = "app.cadence.partner.INLINE_REPLY";
    static final String KEY_REPLY_TEXT = "cadence_inline_reply";
    static final String EXTRA_NOTIF_ID = "notif_id";
    static final String EXTRA_MSG_ID = "msg_id";
    static final String EXTRA_MSG_TEXT = "msg_text";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        Bundle results = RemoteInput.getResultsFromIntent(intent);
        if (results == null) return;
        CharSequence raw = results.getCharSequence(KEY_REPLY_TEXT);
        if (raw == null) return;
        String text = raw.toString().replace("\r\n", "\n").replace("\r", "\n").trim();
        if (text.isEmpty()) return;
        if (text.codePointCount(0, text.length()) > 160) {
            text = text.substring(0, text.offsetByCodePoints(0, 160));
        }

        SharedPreferences prefs = context.getSharedPreferences("live", 0);
        String avatar = prefs.getString("lastReplyAvatar", "booth_heart");
        int notifId = intent.getIntExtra(EXTRA_NOTIF_ID, 0);
        String msgId = intent.getStringExtra(EXTRA_MSG_ID);
        String msgText = intent.getStringExtra(EXTRA_MSG_TEXT);

        JSONObject replyToObj = null;
        if (msgId != null && !msgId.trim().isEmpty()) {
            try {
                replyToObj = new JSONObject()
                    .put("id", msgId.trim())
                    .put("from", "vadu");
                if (msgText != null && !msgText.trim().isEmpty()) {
                    replyToObj.put("text", msgText.trim());
                }
            } catch (Exception ignored) {}
        }

        boolean queued = Main.enqueueReplyFromNotification(context, text, avatar, replyToObj);
        if (msgId != null && !msgId.trim().isEmpty()) {
            Main.queueMacReceipt(context, Collections.singletonList(msgId.trim()), "seen");
        }

        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (queued && nm != null && notifId != 0) {
            String channel = Sounds.chatChannel(context);
            if (Monitor.canNotify(context, nm, channel)) {
                try {
                    Notification.Builder b = Monitor.buildNotification(context, prefs, channel, "Vadu 💌", "Replied: " + text)
                        .setLargeIcon(BitmapFactory.decodeResource(context.getResources(), Monitor.avatarPoseResource(context, avatar)))
                        .setContentIntent(Monitor.openChat(context))
                        .setRemoteInputHistory(new CharSequence[]{text})
                        .setOnlyAlertOnce(true)
                        .setAutoCancel(true)
                        .setTimeoutAfter(2500L);
                    nm.notify(notifId, b.build());
                } catch (RuntimeException ignored) {}
            }
        }
    }
}
