package app.cadence.partner;

import android.app.*;
import android.content.*;
import android.os.*;
import org.json.JSONObject;
import java.net.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import java.text.SimpleDateFormat;

public class Monitor extends Service {
    final ScheduledExecutorService worker=Executors.newSingleThreadScheduledExecutor();
    SharedPreferences prefs;
    NotificationManager manager;
    public IBinder onBind(Intent i){return null;}
    static PendingIntent open(Context c){
        return PendingIntent.getActivity(c,0,new Intent(c,Main.class),PendingIntent.FLAG_IMMUTABLE);
    }
    Notification.Builder notification(String channel,String title,String line){
        return new Notification.Builder(this,channel).setSmallIcon(R.drawable.mark)
            .setContentIntent(open(this)).setContentTitle(title).setContentText(line)
            .setStyle(new Notification.BigTextStyle().bigText(line)).setShowWhen(false);
    }
    public void onCreate(){
        prefs=getSharedPreferences("live",0);
        manager=getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel("live","Live timer",2));
        manager.createNotificationChannel(new NotificationChannel("events","Call and stream updates",3));
        Sounds.channel(this);
        startForeground(1,notification("live","Cadence","Connecting…").setOngoing(true).build());
        worker.scheduleWithFixedDelay(this::poll,0,5,TimeUnit.SECONDS);
    }
    public int onStartCommand(Intent i,int flags,int id){return START_STICKY;}
    public void onDestroy(){worker.shutdownNow();super.onDestroy();}
    static String time(long ms){
        SimpleDateFormat f=new SimpleDateFormat("h:mm a",Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("Asia/Kolkata"));
        return f.format(new Date(ms))+" IST";
    }
    static String detail(JSONObject d){
        long next=d.optLong("next");
        String upcoming=next>System.currentTimeMillis()?"Next "+time(next):"No next call shown";
        if(d.optLong("start")==0) return upcoming;
        if(!d.has("left")) return "Checking files · "+upcoming;
        String eta=d.optBoolean("ended")?"Stream ended · ~"+(int)Math.ceil(d.optDouble("low")/60)
            +"–"+(int)Math.ceil(d.optDouble("high")/60)+" min":"Streaming";
        return d.optInt("left")+" files left · "+eta;
    }
    boolean inQuietHours(){
        if(!prefs.getBoolean("quiet",false))return false;
        Calendar c=Calendar.getInstance();
        int now=c.get(Calendar.HOUR_OF_DAY)*60+c.get(Calendar.MINUTE);
        String[] a=prefs.getString("quietStart","22:00").split(":"), b=prefs.getString("quietEnd","07:00").split(":");
        int start=Integer.parseInt(a[0])*60+Integer.parseInt(a[1]), end=Integer.parseInt(b[0])*60+Integer.parseInt(b[1]);
        return start==end || (start<end ? now>=start && now<end : now>=start || now<end);
    }
    void alert(String key,int id,String title,String line){
        boolean free=key.equals("free");
        if(prefs.getBoolean(key,free) && !inQuietHours()) manager.notify(id,notification(free?Sounds.channel(this):"events",title,line)
            .setAutoCancel(true).build());
    }
    void poll(){
        HttpURLConnection c=null;
        try{
            String code=prefs.getString("code","");
            c=(HttpURLConnection)new URL(Relay.URL).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(7000); c.setReadTimeout(7000);
            c.setRequestProperty("Authorization","Bearer "+Relay.readToken(code));
            if(c.getResponseCode()==403){offline("Check pairing code");return;}
            try(BufferedReader r=new BufferedReader(new InputStreamReader(c.getInputStream(),"UTF-8"))){
                update(Relay.open(code,r.readLine()),new JSONObject(prefs.getString("data","{}")));
            }
        }catch(Exception e){offline("Relay unreachable");}
        finally{if(c!=null)c.disconnect();}
    }
    void offline(String message){
        if(worker.isShutdown())return;
        prefs.edit().putString("status",message).apply();
        manager.notify(1,notification("live","Cadence",message).setOngoing(true).build());
        Widget.refresh(this);
    }
    void update(JSONObject d,JSONObject old){
        if(worker.isShutdown())return;
        boolean online=d.optBoolean("online");
        long start=d.optLong("start"), finish=d.optLong("finished");
        prefs.edit().putString("data",d.toString()).putString("status",online?"Live":"HUD offline").apply();
        if(!online){offline("HUD offline");return;}
        if(old.has("finished") && finish>old.optLong("finished") && start==0
                && System.currentTimeMillis()-finish<120000)
            alert("free",2,prefs.getString("message","Call finished · Idle now"),"Portal idle since "+time(finish)+" · "+detail(d));
        if(start>0 && old.optBoolean("online")){
            if(old.optLong("start")!=start)alert("begin",3,prefs.getString("startMessage","On call"),detail(d));
            if(d.optBoolean("ended") && !old.optBoolean("ended"))
                alert("stream",4,"Stream ended · Still working",detail(d));
        }
        long next=d.optLong("next"), remaining=next-System.currentTimeMillis();
        if(start==0 && next>0 && remaining>0 && remaining<=5*60000L
                && prefs.getLong("reminded",0)!=next && prefs.getBoolean("reminder",false)){
            prefs.edit().putLong("reminded",next).apply();
            alert("reminder",6,"A little time together", "Next call at "+time(next));
        }
        manager.notify(1,notification("live",start>0?"On call":"Idle",detail(d))
            .setWhen(start>0?start:d.optLong("idle")).setShowWhen(true).setUsesChronometer(true)
            .setOngoing(true).setOnlyAlertOnce(true).build());
        Widget.refresh(this);
    }
}
