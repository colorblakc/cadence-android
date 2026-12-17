package app.cadence.partner;

import android.app.*;
import android.content.*;
import android.media.*;
import android.net.Uri;
import android.widget.Toast;
import java.util.UUID;

final class Sounds {
    static final AudioAttributes AUDIO=new AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_NOTIFICATION).build();
    static final String DEFAULT="android.resource://app.cadence.partner/raw/free";

    // Android fixes a channel's sound at creation. Replace it only on explicit selection.
    static synchronized String channel(Context context){
        SharedPreferences p=context.getSharedPreferences("live",0);
        String id=p.getString("channel","free");
        NotificationManager manager=context.getSystemService(NotificationManager.class);
        if(manager.getNotificationChannel(id)==null){
            NotificationChannel c=new NotificationChannel(id,"Portal idle",NotificationManager.IMPORTANCE_HIGH);
            c.enableVibration(true);
            c.setVibrationPattern(new long[]{0,300,150,300});
            c.setSound(Uri.parse(p.getString("sound",DEFAULT)),AUDIO);
            manager.createNotificationChannel(c);
        }
        return id;
    }
    static synchronized void select(Activity a,Uri uri){
        SharedPreferences p=a.getSharedPreferences("live",0);
        String old=p.getString("channel","free"), prior=p.getString("sound",null);
        String sound=uri==null?null:uri.toString();
        if(java.util.Objects.equals(prior,sound))return;
        ContentResolver resolver=a.getContentResolver();
        try{
            if(uri!=null){
                if(!"content".equals(uri.getScheme()))throw new IllegalArgumentException();
                resolver.takePersistableUriPermission(uri,Intent.FLAG_GRANT_READ_URI_PERMISSION);
            }
            p.edit().putString("sound",sound).putString("channel","free-"+UUID.randomUUID()).apply();
            channel(a);
            a.getSystemService(NotificationManager.class).deleteNotificationChannel(old);
        }catch(RuntimeException e){
            p.edit().putString("sound",prior).putString("channel",old).apply();
            Toast.makeText(a,"Choose a local MP3 or OGG file",Toast.LENGTH_LONG).show();
            return;
        }
        if(prior!=null)try{
            resolver.releasePersistableUriPermission(Uri.parse(prior),Intent.FLAG_GRANT_READ_URI_PERMISSION);
        }catch(SecurityException ignored){}
    }
    static void preview(Activity a){
        NotificationManager manager=a.getSystemService(NotificationManager.class);
        if(!manager.areNotificationsEnabled()){
            a.startActivity(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,a.getPackageName()));
            return;
        }
        manager.cancel(5);
        manager.notify(5,new Notification.Builder(a,channel(a)).setSmallIcon(R.drawable.mark)
            .setContentTitle("Cadence · Sound preview").setContentText("Call finished · Portal idle")
            .setTimeoutAfter(6000).setAutoCancel(true).build());
    }
}
