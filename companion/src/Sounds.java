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
    static final String DEFAULT="android.resource://app.cadence.partner/raw/well_well_well";
    static final String[] IDS={"well_well_well","mmm_yapaapaa","muhehehe","uiiiaauuuiaaii"};
    static final String[] LABELS={"Well well well","Mmm yapaapaa","Muhehehe","Uiiiaauuuiaaii"};
    static String label(Context c){
        String value=c.getSharedPreferences("live",0).getString("sound",DEFAULT);
        for(int i=0;i<IDS.length;i++)if(value.equals("android.resource://"+c.getPackageName()+"/raw/"+IDS[i]))return LABELS[i];
        return "Custom audio";
    }
    // Android fixes a channel's sound at creation. Replace it only on explicit selection.
    static synchronized String channel(Context context){
        SharedPreferences p=context.getSharedPreferences("live",0);
        NotificationManager manager=context.getSystemService(NotificationManager.class);
        String id=p.getString("channel","free");
        if(!p.contains("sound") && !p.getBoolean("defaultSoundMigrated",false)){
            NotificationChannel old=manager.getNotificationChannel(id);
            String next="free-well-v1";
            if(manager.getNotificationChannel(next)==null){
                NotificationChannel channel=new NotificationChannel(next,"Portal idle",old==null?NotificationManager.IMPORTANCE_HIGH:old.getImportance());
                channel.enableVibration(true);channel.setVibrationPattern(new long[]{0,300,150,300});
                channel.setSound(old!=null && old.getSound()==null ? null : Uri.parse(DEFAULT),AUDIO);manager.createNotificationChannel(channel);
            }
            p.edit().putString("channel",next).putBoolean("defaultSoundMigrated",true).apply();
            id=next;
        }
        if(manager.getNotificationChannel(id)==null){
            NotificationChannel c=new NotificationChannel(id,"Portal idle",NotificationManager.IMPORTANCE_HIGH);
            c.enableVibration(true);
            c.setVibrationPattern(new long[]{0,300,150,300});
            c.setSound(Uri.parse(p.getString("sound",DEFAULT)),AUDIO);
            manager.createNotificationChannel(c);
        }
        return id;
    }
    static synchronized String eventChannel(Context context,String key,String label,String legacy,long[] pattern){
        SharedPreferences p=context.getSharedPreferences("live",0);
        NotificationManager manager=context.getSystemService(NotificationManager.class);
        String id="event-"+key+"-"+channel(context);
        if(manager.getNotificationChannel(id)==null){
            NotificationChannel previous=manager.getNotificationChannel(p.getString("eventChannel-"+key,legacy));
            NotificationChannel next=new NotificationChannel(id,label,previous==null?NotificationManager.IMPORTANCE_DEFAULT:previous.getImportance());
            next.enableVibration(true);next.setVibrationPattern(pattern);
            next.setSound(previous!=null && previous.getSound()==null ? null : Uri.parse(p.getString("sound",DEFAULT)),AUDIO);
            manager.createNotificationChannel(next);
        }
        p.edit().putString("eventChannel-"+key,id).apply();
        return id;
    }
    static synchronized String etaChannel(Context context){
        SharedPreferences p=context.getSharedPreferences("live",0);
        NotificationManager manager=context.getSystemService(NotificationManager.class);
        String id="eta-"+channel(context);
        if(manager.getNotificationChannel(id)==null){
            NotificationChannel previous=manager.getNotificationChannel(p.getString("etaChannel","eta-alert"));
            NotificationChannel next=new NotificationChannel(id,"ETA from Vadu",previous==null?NotificationManager.IMPORTANCE_HIGH:previous.getImportance());
            next.enableVibration(true);next.setVibrationPattern(new long[]{0,250,130,250,130,500});
            next.setSound(previous!=null && previous.getSound()==null ? null : Uri.parse(p.getString("sound",DEFAULT)),AUDIO);
            manager.createNotificationChannel(next);
        }
        p.edit().putString("etaChannel",id).apply();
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
                if("content".equals(uri.getScheme()))resolver.takePersistableUriPermission(uri,Intent.FLAG_GRANT_READ_URI_PERMISSION);
                else if(!"android.resource".equals(uri.getScheme()) || !a.getPackageName().equals(uri.getAuthority()))throw new IllegalArgumentException();
            }
            NotificationManager manager=a.getSystemService(NotificationManager.class);
            NotificationChannel previous=manager.getNotificationChannel(old);
            String id="free-"+UUID.randomUUID();
            NotificationChannel next=new NotificationChannel(id,"Portal idle",previous==null?NotificationManager.IMPORTANCE_HIGH:previous.getImportance());
            next.enableVibration(true);next.setVibrationPattern(new long[]{0,300,150,300});
            next.setSound(Uri.parse(sound==null?DEFAULT:sound),AUDIO);manager.createNotificationChannel(next);
            p.edit().putString("sound",sound).putString("channel",id).putBoolean("defaultSoundMigrated",true).apply();
        }catch(RuntimeException e){
            p.edit().putString("sound",prior).putString("channel",old).apply();
            Toast.makeText(a,"Choose a local MP3 or OGG file",Toast.LENGTH_LONG).show();
            return;
        }
        if(prior!=null && "content".equals(Uri.parse(prior).getScheme()))try{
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
            .setTimeoutAfter(20000).setAutoCancel(true).build());
    }
}
