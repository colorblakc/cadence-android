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
    static int avatarResource(Context c,String state){
        boolean jaanu=c.getSharedPreferences("live",0).getString("mode","jaanu").equals("jaanu");
        String pose;
        switch(state){
            case "working": pose="side"; break;
            case "finishing": pose="tilt"; break;
            case "upcoming": pose="top"; break;
            case "message": pose="booth_heart"; break;
            case "surprised": pose="booth_surprised"; break;
            case "worried": pose="booth_worried"; break;
            case "thought": pose="booth_thought"; break;
            case "soft": pose="booth_soft"; break;
            case "question": pose="booth_question"; break;
            case "offline": pose="half"; break;
            case "idle": pose="bottom"; break;
            default: pose="corner";
        }
        int id=c.getResources().getIdentifier((jaanu?"vadu_":"jaanu_")+pose,"drawable",c.getPackageName());
        return id==0?R.drawable.mark:id;
    }
    Notification.Builder notification(String channel,String title,String line){
        String state="corner";
        if("live".equals(channel)){
            try{
                JSONObject d=new JSONObject(prefs.getString("data","{}"));
                state=!"Live".equals(prefs.getString("status",""))?"offline":d.optLong("start")>0?(d.optBoolean("ended")?"finishing":"working"):d.optLong("next")>System.currentTimeMillis()?"upcoming":"idle";
            }catch(Exception ignored){state="offline";}
        }else if(channel.startsWith("eta-"))state="message";
        else if(channel.startsWith("event-begin-"))state="surprised";
        else if(channel.startsWith("event-stream-"))state="worried";
        else if(channel.startsWith("event-reminder-"))state="thought";
        else if(channel.startsWith("event-plans-"))state="message";
        else if(channel.startsWith("event-goodnight-"))state="soft";
        else if(channel.startsWith("free"))state="message";
        return new Notification.Builder(this,channel).setSmallIcon(R.drawable.mark)
            .setLargeIcon(android.graphics.BitmapFactory.decodeResource(getResources(),avatarResource(this,state)))
            .setContentIntent(open(this)).setContentTitle(title).setContentText(line)
            .setStyle(new Notification.BigTextStyle().bigText(line)).setShowWhen(false);
    }
    public void onCreate(){
        prefs=getSharedPreferences("live",0);
        manager=getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel("live","Live timer",2));
        manager.createNotificationChannel(new NotificationChannel("events","Call and stream updates",3));
        Sounds.channel(this);
        Sounds.etaChannel(this);
        startForeground(1,notification("live","Cadence","Connecting…").setOngoing(true).build());
        worker.scheduleWithFixedDelay(this::poll,0,5,TimeUnit.SECONDS);
        worker.scheduleWithFixedDelay(()->Updater.checkInBackground(this),10,15*60,TimeUnit.SECONDS);
        worker.scheduleWithFixedDelay(()->PushService.register(this),30,60*60,TimeUnit.SECONDS);
    }
    String channelFor(String key){
        switch(key){
            case "free": return Sounds.channel(this);
            case "begin": return Sounds.eventChannel(this,key,"Call started","call-alert",new long[]{0,180,120,180,120,350});
            case "stream": return Sounds.eventChannel(this,key,"Stream ended","stream-alert",new long[]{0,500});
            case "reminder": return Sounds.eventChannel(this,key,"Next call reminder","reminder-alert",new long[]{0,120,120,120});
            case "plans": return Sounds.eventChannel(this,key,"Time together","plans-alert",new long[]{0,120,100,280});
            case "goodnight": return Sounds.eventChannel(this,key,"Goodnight","goodnight-alert",new long[]{0,350,200,120});
            default: return "events";
        }
    }
    public int onStartCommand(Intent i,int flags,int id){if(i!=null && "app.cadence.partner.PUSH_REFRESH".equals(i.getAction()) && !worker.isShutdown())worker.execute(this::poll);return START_STICKY;}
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
        if(prefs.getString("mode","jaanu").equals("vadu"))return;
        if(prefs.getBoolean(key,free) && !inQuietHours()) manager.notify(id,notification(channelFor(key),title,line)
            .setAutoCancel(true).build());
    }
    String finishedTitle(){
        if(!prefs.getBoolean("rotation",false)){
            prefs.edit().putString("lastFreeAvatar","booth_heart").apply();
            return prefs.getString("message","Vadu is free now");
        }
        String[] messages=prefs.getString("rotationMessages","Vadu is free now ❤️\nA little time together ❤️\nWork is done, say hello ❤️").split("\\n");
        int index=Math.floorMod(prefs.getInt("rotationIndex",0),messages.length);
        String[] poses={"booth_heart","booth_soft","booth_surprised","booth_thought","booth_worried","booth_question"};
        prefs.edit().putInt("rotationIndex",index+1).putString("lastFreeAvatar",poses[index%poses.length]).apply();
        return messages[index];
    }
    static String etaGreeting(String name){
        switch(name){
            case "baby mashooka": return "Baby mashooka 🥰";
            case "my dalring": return "My dalring 💗";
            case "Babdie": return "Babdie 🫶";
            case "Babloo baal": return "Babloo baal 🥹";
            case "Shonu darling": return "Shonu darling 💕";
            default: return name;
        }
    }
    static String etaMessage(JSONObject eta){
        String message=eta.optString("message","").trim();
        if(!message.isEmpty())return message;
        String label=eta.optString("label","");
        return label.equals("<1 hour") || label.equals("1–2 hours") ? "I’ll be there soon 🫶" : "Sorry bacchu, it might take a bit of time 🥺";
    }
    static String etaDetail(JSONObject eta){
        String label=eta.optString("label", "Estimate unavailable");
        long at=eta.optLong("at"), hour=3600000L;
        switch(label){
            case "<1 hour": return label+" · by "+time(at+hour);
            case "1–2 hours": return label+" · "+time(at+hour)+" – "+time(at+2*hour);
            case "2–3 hours": return label+" · "+time(at+2*hour)+" – "+time(at+3*hour);
            case "3–4 hours": return label+" · "+time(at+3*hour)+" – "+time(at+4*hour);
            case "4+ hours": return label+" · after "+time(at+4*hour);
            default: return label;
        }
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
        }catch(javax.crypto.AEADBadTagException e){offline("Check pairing code");}
        catch(Exception e){offline("Relay unreachable");}
        finally{if(c!=null)c.disconnect();}
    }
    void offline(String message){
        if(worker.isShutdown())return;
        prefs.edit().putString("status",message).apply();
        manager.notify(1,notification("live","Cadence",message).setOngoing(true).build());
        Widget.refresh(this);
    }
    void receiveMacReplies(JSONObject d){
        if(!"jaanu".equals(prefs.getString("mode","jaanu")))return;
        org.json.JSONArray messages=d.optJSONArray("macReplies");
        if(messages==null)return;
        java.util.LinkedHashSet<String> seen=new java.util.LinkedHashSet<>();
        try{org.json.JSONArray saved=new org.json.JSONArray(prefs.getString("seenMacReplies","[]"));for(int i=0;i<saved.length();i++)seen.add(saved.optString(i));}catch(Exception ignored){}
        boolean enabled=prefs.getBoolean("partnerMessages",true);
        String messageChannel=Sounds.etaChannel(this);
        android.app.NotificationChannel channel=manager.getNotificationChannel(messageChannel);
        boolean canNotify=manager.areNotificationsEnabled() && channel!=null && channel.getImportance()!=android.app.NotificationManager.IMPORTANCE_NONE && (android.os.Build.VERSION.SDK_INT<33 || checkSelfPermission("android.permission.POST_NOTIFICATIONS")==android.content.pm.PackageManager.PERMISSION_GRANTED);
        long now=System.currentTimeMillis();
        for(int i=0;i<messages.length();i++){
            JSONObject item=messages.optJSONObject(i);if(item==null)continue;
            String id=item.optString("id",""), text=item.optString("text","").trim();long at=item.optLong("at");
            if(id.isEmpty() || text.isEmpty() || seen.contains(id))continue;
            boolean recent=at>0 && at<=now+300000 && now-at<24*60*60*1000L;
            if(enabled && recent && !canNotify)continue;
            if(enabled && recent){
                try{manager.cancel(89);manager.notify(10000+(id.hashCode() & 0x3fffffff),notification(messageChannel,"Vadu 💌",text).setAutoCancel(true).build());}
                catch(RuntimeException e){android.util.Log.e("Cadence","Unable to show partner message",e);continue;}
            }
            seen.add(id);while(seen.size()>200)seen.remove(seen.iterator().next());
        }
        prefs.edit().putString("seenMacReplies",new org.json.JSONArray(seen).toString()).apply();
    }
    void update(JSONObject d,JSONObject old){
        if(worker.isShutdown())return;
        boolean online=d.optBoolean("online");
        long start=d.optLong("start"), finish=d.optLong("finished");
        prefs.edit().putString("data",d.toString()).putString("status",online?"Live":"HUD offline").apply();
        receiveMacReplies(d);
        if(!online){offline("HUD offline");return;}
        JSONObject eta=d.optJSONObject("eta"), prior=old.optJSONObject("eta");
        long etaAt=eta==null?0:eta.optLong("at"), lastEta=prefs.getLong("lastManualEta",0);
        if(etaAt>0){
            boolean initial=!prefs.getBoolean("etaBaseline",false);
            prefs.edit().putBoolean("etaBaseline",true).putLong("lastManualEta",Math.max(lastEta,etaAt)).apply();
            if(!initial && etaAt>lastEta && etaAt>(prior==null?0:prior.optLong("at"))
                    && System.currentTimeMillis()-etaAt<120000 && !inQuietHours()
                    && prefs.getString("mode","jaanu").equals("jaanu"))
                manager.notify(10,notification(Sounds.etaChannel(this),etaGreeting(eta.optString("name", "baby mashooka")),etaMessage(eta)+" · "+etaDetail(eta))
                    .setLargeIcon(android.graphics.BitmapFactory.decodeResource(getResources(),avatarResource(this,("<1 hour".equals(eta.optString("label")) || "1–2 hours".equals(eta.optString("label")))?"message":"worried")))
                    .setAutoCancel(true).build());
        } else if(!prefs.getBoolean("etaBaseline",false))prefs.edit().putBoolean("etaBaseline",true).apply();
        if(old.has("finished") && finish>old.optLong("finished") && start==0
                && System.currentTimeMillis()-finish<120000){
            String freeMessage=finishedTitle();
            prefs.edit().putString("lastFreeTitle",freeMessage).putLong("lastFreeAt",finish).apply();
            alert("free",2,freeMessage,"Portal idle since "+time(finish)+" · "+detail(d));
        }
        if(start>0 && old.optBoolean("online")){
            if(old.optLong("start")!=start)alert("begin",3,prefs.getString("startMessage","Vadu is on a call"),detail(d));
            if(d.optBoolean("ended") && !old.optBoolean("ended"))
                alert("stream",4,"Stream ended · Still working",detail(d));
        }
        long next=d.optLong("next"), remaining=next-System.currentTimeMillis();
        if(prefs.getString("mode","jaanu").equals("vadu")){
            long oldNext=old.optLong("next"),oldStart=old.optLong("start");
            if(old.optBoolean("online") && !inQuietHours()){
                if(next>System.currentTimeMillis() && next!=oldNext && prefs.getLong("vaduNext",0)!=next){
                    prefs.edit().putLong("vaduNext",next).apply();
                    manager.notify(9,notification(channelFor("begin"),"Call on PC","Scheduled for "+time(next)).setAutoCancel(true).build());
                }else if(start>0 && start!=oldStart && !(oldNext>0 && Math.abs(start-oldNext)<30*60000L)){
                    manager.notify(9,notification(channelFor("begin"),"Call on PC","Work has started.").setAutoCancel(true).build());
                }
            }
        }
        if(start==0 && next>0 && remaining>0 && remaining<=5*60000L
                && prefs.getLong("reminded",0)!=next && prefs.getBoolean("reminder",false)){
            prefs.edit().putLong("reminded",next).apply();
            alert("reminder",6,"A little time together", "Next call at "+time(next));
        }
        if(start==0 && next>0 && remaining>=60*60000L && prefs.getString("mode","jaanu").equals("jaanu") && prefs.getBoolean("plans",false)
                && prefs.getLong("plansNext",0)!=next && !inQuietHours()){
            prefs.edit().putLong("plansNext",next).apply();
            alert("plans",7,"Time for us? ❤️","Free until the next call at "+time(next));
        }
        // A shift-end alert uses the configured end time in IST. It does not predict future calls.
        if(start==0 && prefs.getString("mode","jaanu").equals("jaanu") && prefs.getBoolean("goodnight",false) && !inQuietHours()){
            Calendar now=Calendar.getInstance(TimeZone.getTimeZone("Asia/Kolkata"));
            String end=d.optString("shiftEnd","04:00");
            if(end.matches("([01][0-9]|2[0-3]):[0-5][0-9]")){
                Calendar shift=(Calendar)now.clone();
                int hour=now.get(Calendar.HOUR_OF_DAY);
                if(hour<5)shift.add(Calendar.DAY_OF_MONTH,-1);
                int eh=Integer.parseInt(end.substring(0,2)), em=Integer.parseInt(end.substring(3,5));
                if(eh<5)shift.add(Calendar.DAY_OF_MONTH,1);
                shift.set(Calendar.HOUR_OF_DAY,eh);shift.set(Calendar.MINUTE,em);shift.set(Calendar.SECOND,0);shift.set(Calendar.MILLISECOND,0);
                long endTime=shift.getTimeInMillis(), current=System.currentTimeMillis();
                if(current>=endTime && current-endTime<2*60*60*1000L && prefs.getLong("goodnightShift",0)!=endTime){
                    prefs.edit().putLong("goodnightShift",endTime).apply();
                    alert("goodnight",8,"Goodnight ❤️","The scheduled shift has ended and Vadu is idle.");
                }
            }
        }
        manager.notify(1,notification("live",start>0?"On call":"Idle",detail(d))
            .setWhen(start>0?start:d.optLong("idle")).setShowWhen(true).setUsesChronometer(true)
            .setOngoing(true).setOnlyAlertOnce(true).build());
        Widget.refresh(this);
    }
}
