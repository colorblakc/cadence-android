package app.cadence.partner;

import android.app.*;
import android.content.*;
import android.os.*;
import android.net.Uri;
import android.provider.Settings;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.net.HttpURLConnection;
import java.net.URL;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import android.util.Base64;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.*;

public class Main extends Activity {
    private static final String REPLY_AVATAR_PATTERN = "corner|side|bottom|top|tilt|closeup|half|booth_heart|booth_surprised|booth_worried|booth_question|booth_thought|booth_soft";
    private static final Object REPLY_LOCK = new Object();
    private static final ScheduledExecutorService REPLY_WORKER = Executors.newSingleThreadScheduledExecutor();
    private static ScheduledFuture<?> replyRetryTask = null;
    private static int replyRetryAttempts = 0;
    private final ExecutorService leaveWorker=Executors.newSingleThreadExecutor();
    private final Handler foregroundHandler=new Handler(Looper.getMainLooper());
    private boolean resumed=false;
    static volatile boolean foreground=false;
    private volatile String pendingTab="";
    private String pendingBackupJson=null;
    private String pendingBackupName="cadence-backup.json";
    private final Runnable foregroundRefresh=new Runnable(){
        @Override public void run(){
            if(!resumed)return;
            if(prefs.contains("code")&&prefs.getBoolean("run",false)){
                if(!Monitor.running)Monitor.refreshOnce(Main.this);
            }
            foregroundHandler.postDelayed(this,3000L);
        }
    };
    WebView page;
    SharedPreferences prefs;
    public void onCreate(Bundle b) {
        super.onCreate(b);
        prefs=getSharedPreferences("live",0);
        if(!prefs.getBoolean("defaultsV2Migrated",false)){
            SharedPreferences.Editor ed=prefs.edit().putBoolean("defaultsV2Migrated",true);
            String qs=prefs.getString("quietStart",""), qe=prefs.getString("quietEnd","");
            if(!prefs.contains("quiet")||("22:00".equals(qs)&&"07:00".equals(qe)))
                ed.putBoolean("quiet",true).putString("quietStart","00:00").putString("quietEnd","06:00");
            if(!prefs.contains("plans"))ed.putBoolean("plans",true);
            if(!prefs.contains("rotation"))ed.putBoolean("rotation",true);
            ed.apply();
        }
        if(!prefs.contains("mode")){
            String maker=android.os.Build.MANUFACTURER.toLowerCase(java.util.Locale.ROOT);
            if(maker.contains("nothing"))prefs.edit().putString("mode","vadu").apply();
            else if(maker.contains("motorola"))prefs.edit().putString("mode","jaanu").apply();
        }
        page=new WebView(this);
        page.setVerticalScrollBarEnabled(false);
        page.setHorizontalScrollBarEnabled(false);
        page.setBackgroundColor(0xff060607);
        // Inset the native viewport. WebView padding cannot keep fixed HTML
        // headers clear of Android's edge-to-edge status bar and cutout.
        FrameLayout viewport=new FrameLayout(this);
        viewport.setBackgroundColor(0xff090a0e);
        viewport.addView(page,new FrameLayout.LayoutParams(-1,-1));
        if(Build.VERSION.SDK_INT>=30){
            getWindow().setDecorFitsSystemWindows(false);
            viewport.setOnApplyWindowInsetsListener((v,insets)->{
                int bars=WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout();
                android.graphics.Insets safe=insets.getInsetsIgnoringVisibility(bars);
                int bottom=Math.max(safe.bottom,insets.getInsets(WindowInsets.Type.ime()).bottom);
                v.setPadding(safe.left,safe.top,safe.right,bottom);
                return WindowInsets.CONSUMED;
            });
        }else{
            viewport.setFitsSystemWindows(true);
        }
        page.getSettings().setJavaScriptEnabled(true);
        page.getSettings().setDomStorageEnabled(true);
        page.getSettings().setBlockNetworkLoads(true);
        page.setWebViewClient(new WebViewClient(){
            public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}
        });
        page.addJavascriptInterface(this,"Phone");
        setContentView(viewport);
        viewport.requestApplyInsets();
        page.loadUrl("file:///android_asset/index.html");
        if(prefs.contains("host"))prefs.edit().remove("host").remove("token").remove("data").putBoolean("run",false).putString("status","Enter new pairing code").apply();
        String initialTab=getIntent()!=null?getIntent().getStringExtra("tab"):null;
        if(initialTab!=null && !initialTab.isEmpty())pendingTab=initialTab;
        Sounds.chatChannel(this);
        PushService.register(this);
        Updater.cleanupInstalled(this);
        try{UpdateJob.schedule(this);}catch(RuntimeException ignored){}
        Updater.check(this,false);
        if(prefs.getBoolean("run",false))syncMonitoring();
        if(Build.VERSION.SDK_INT>=33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=0)
            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},1);
    }
    @Override protected void onResume(){
        super.onResume();
        resumed=true;
        foreground=true;
        if(prefs.getBoolean("run",false))syncMonitoring();
        if(prefs.contains("code"))flushPendingReplies(this);
        foregroundHandler.removeCallbacks(foregroundRefresh);
        foregroundHandler.postDelayed(foregroundRefresh,3000L);
    }
    @Override protected void onPause(){
        resumed=false;
        foreground=false;
        foregroundHandler.removeCallbacks(foregroundRefresh);
        super.onPause();
    }
    @Override public void onBackPressed(){
        page.evaluateJavascript("(typeof settingsPage !== 'undefined' && settingsPage) ? (settingsNavigate(''), true) : false", result->{
            if(!"true".equals(result))super.onBackPressed();
        });
    }
    protected void onNewIntent(Intent intent){
        super.onNewIntent(intent);
        setIntent(intent);
        if(intent.getBooleanExtra("update",false))Updater.check(this,true);
        String targetTab=intent.getStringExtra("tab");
        if(targetTab!=null && !targetTab.isEmpty())pendingTab=targetTab;
    }
    @JavascriptInterface public String checks(){
        try {
            NotificationManager n=getSystemService(NotificationManager.class);
            NotificationChannel live=n.getNotificationChannel("live"), done=n.getNotificationChannel(Sounds.channel(this));
            PowerManager power=getSystemService(PowerManager.class);
            ActivityManager activity=getSystemService(ActivityManager.class);
            JSONObject o=new JSONObject();
            o.put("notifications",n.areNotificationsEnabled());
            o.put("live",live==null || live.getImportance()!=NotificationManager.IMPORTANCE_NONE);
            o.put("finished",done.getImportance()!=NotificationManager.IMPORTANCE_NONE);
            o.put("batteryExempt",power.isIgnoringBatteryOptimizations(getPackageName()));
            o.put("battery",!activity.isBackgroundRestricted());
            o.put("restricted",activity.isBackgroundRestricted());
            o.put("monitor",prefs.getBoolean("run",false));
            o.put("paired",prefs.contains("code"));
            o.put("quiet",prefs.getBoolean("quiet",true));
            o.put("quietStart",prefs.getString("quietStart","00:00"));
            o.put("quietEnd",prefs.getString("quietEnd","06:00"));
            o.put("message",prefs.getString("message","Vadu is free now"));
            o.put("startMessage",prefs.getString("startMessage","Vadu is on a call"));
            o.put("rotationMessages",prefs.getString("rotationMessages","Vadu is free now ❤️\nA little time together ❤️\nWork is done, say hello ❤️"));
            o.put("lastFreeTitle",prefs.getString("lastFreeTitle",""));
            o.put("lastFreeAvatar",prefs.getString("lastFreeAvatar","booth_heart"));
            o.put("lastFreeAt",prefs.getLong("lastFreeAt",0));
            o.put("heart",prefs.getBoolean("heart",true));
            o.put("mode",prefs.getString("mode","jaanu"));
            o.put("hideChecklistReminder",prefs.getBoolean("hideChecklistReminder",false));
            return o.toString();
        }catch(Exception e){return "{}";}
    }
    @JavascriptInterface public void openSettings(String kind){
        runOnUiThread(()->{
            Intent intent;
            if(kind.equals("battery")) intent=new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            else if(kind.equals("live") || kind.equals("finished")) intent=new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName()).putExtra(Settings.EXTRA_CHANNEL_ID,kind.equals("live")?"live":Sounds.channel(this));
            else if(kind.equals("app")) intent=new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName()));
            else intent=new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName());
            try{startActivity(intent);}catch(RuntimeException e){startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName())));}
        });
    }
    @JavascriptInterface public void resume(){runOnUiThread(()->{
        if(!prefs.contains("code")){prefs.edit().putString("status","Pair with Cadence").apply();return;}
        prefs.edit().putBoolean("run",true).putString("status","Connecting…").apply();
        syncMonitoring();
    });}
    @JavascriptInterface public void quiet(boolean enabled,String start,String end){
        if(start.matches("([01][0-9]|2[0-3]):[0-5][0-9]") && end.matches("([01][0-9]|2[0-3]):[0-5][0-9]"))
            prefs.edit().putBoolean("quiet",enabled).putString("quietStart",start).putString("quietEnd",end).apply();
    }
    @JavascriptInterface public void message(String value){
        String trimmed=value.trim();
        if(trimmed.codePointCount(0,trimmed.length())>60)trimmed=trimmed.substring(0,trimmed.offsetByCodePoints(0,60));
        prefs.edit().putString("message",trimmed.isEmpty()?"Vadu is free now":trimmed).apply();
    }
    @JavascriptInterface public void rotationMessages(String value){
        StringBuilder clean=new StringBuilder();
        for(String line:value.split("\\n")){
            line=line.trim();
            if(line.isEmpty())continue;
            if(clean.length()>0)clean.append("\n");
            clean.append(line.codePointCount(0,line.length())>60?line.substring(0,line.offsetByCodePoints(0,60)):line);
            if(clean.length()>600)break;
        }
        if(clean.length()>0)prefs.edit().putString("rotationMessages",clean.toString()).apply();
    }
    @JavascriptInterface public void startMessage(String value){
        String trimmed=value.trim();
        if(trimmed.codePointCount(0,trimmed.length())>60)trimmed=trimmed.substring(0,trimmed.offsetByCodePoints(0,60));
        prefs.edit().putString("startMessage",trimmed.isEmpty()?"On call":trimmed).apply();
    }
    @JavascriptInterface public void heart(boolean enabled){
        prefs.edit().putBoolean("heart",enabled).apply();
        Widget.refresh(this);
    }
    @JavascriptInterface public String mode(){return prefs.getString("mode","jaanu");}
    @JavascriptInterface public void setMode(String mode){
        if(mode.equals("vadu") || mode.equals("jaanu")){
            prefs.edit().putString("mode",mode).apply();
            Widget.refresh(this);
            PushService.register(this);
        }
    }
    @JavascriptInterface public void dismissChecklist(){prefs.edit().putBoolean("hideChecklistReminder",true).apply();}
    @JavascriptInterface public boolean adminPaired(){return prefs.contains("adminCode");}
    private static String formatCommandStatus(String rawStatus){
        if("added".equals(rawStatus))return "Leave added to Cadence.";
        if("exists".equals(rawStatus))return "That date already has an entry in Cadence.";
        if("deleted".equals(rawStatus))return "Moved entry to deletion history.";
        if("restored".equals(rawStatus))return "Restored entry from history.";
        if("missing".equals(rawStatus))return "No entry found for that date.";
        if("saved".equals(rawStatus))return "Saved to Cadence.";
        return "Updated in Cadence.";
    }
    @JavascriptInterface public String leaveStatus(){
        String id=prefs.getString("leavePending", "");
        if(!id.isEmpty())try{
            org.json.JSONArray results=new JSONObject(prefs.getString("data","{}")).optJSONArray("commandResults");
            if(results!=null)for(int i=0;i<results.length();i++){
                JSONObject result=results.optJSONObject(i);
                if(result!=null && id.equals(result.optString("id"))){
                    String rawStatus=result.optString("status");
                    String status=formatCommandStatus(rawStatus);
                    prefs.edit().remove("leavePending").putString("leaveStatus",status).putString("leaveLastResult",rawStatus).apply();
                    return status;
                }
            }
        }catch(Exception ignored){}
        return prefs.getString("leaveStatus","");
    }
    @JavascriptInterface public String commandState(){
        String status=leaveStatus();
        boolean pending=!prefs.getString("leavePending","").isEmpty();
        String lastResult=prefs.getString("leaveLastResult","");
        try{
            return new JSONObject()
                .put("pending",pending)
                .put("status",status)
                .put("lastResult",lastResult)
                .toString();
        }catch(Exception e){
            return "{\"pending\":false,\"status\":\"\",\"lastResult\":\"\"}";
        }
    }
    @JavascriptInterface public void setAdminCode(String code){
        String value=code.trim();
        if(!value.matches("[A-Za-z0-9_-]{43}")){prefs.edit().putString("leaveStatus","Enter the full editing code.").apply();return;}
        prefs.edit().putString("adminCode",value).putString("leaveStatus","Editing code saved.").apply();
    }
    private void enqueueCommand(String code,String admin,String id,JSONObject payload){
        prefs.edit().putString("leavePending",id).remove("leaveLastResult").putString("leaveStatus","Sending…").apply();
        leaveWorker.execute(()->{
            HttpURLConnection conn=null;
            try{
                byte[] iv=new byte[12];new SecureRandom().nextBytes(iv);
                Cipher aes=Cipher.getInstance("AES/GCM/NoPadding");
                aes.init(Cipher.ENCRYPT_MODE,new SecretKeySpec(Relay.digest(code),"AES"),new GCMParameterSpec(128,iv));
                JSONObject envelope=new JSONObject()
                    .put("iv",Base64.encodeToString(iv,Base64.NO_WRAP))
                    .put("data",Base64.encodeToString(aes.doFinal(payload.toString().getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP));
                conn=(HttpURLConnection)new URL("https://cadence.wisdumdum.com/commands").openConnection();
                conn.setConnectTimeout(10000);conn.setReadTimeout(10000);conn.setInstanceFollowRedirects(false);conn.setRequestMethod("PUT");conn.setDoOutput(true);
                conn.setRequestProperty("Authorization","Bearer "+admin);conn.setRequestProperty("Content-Type","application/json");
                try(OutputStream out=conn.getOutputStream()){out.write(envelope.toString().getBytes(StandardCharsets.UTF_8));}
                if(conn.getResponseCode()==403){
                    SharedPreferences.Editor ed=prefs.edit().remove("adminCode").putString("leaveStatus","Editing code rejected. Enter it again.");
                    if(id.equals(prefs.getString("leavePending","")))ed.remove("leavePending");
                    ed.apply();
                    return;
                }
                if(conn.getResponseCode()!=201)throw new java.io.IOException();
                prefs.edit().putString("leavePending",id).putString("leaveStatus","Sent. Waiting for Mac to save…").apply();
            }catch(Exception e){
                SharedPreferences.Editor ed=prefs.edit().putString("leaveStatus","Could not send. Check the connection and try again.");
                if(id.equals(prefs.getString("leavePending","")))ed.remove("leavePending");
                ed.apply();
            }finally{if(conn!=null)conn.disconnect();}
        });
    }
    @JavascriptInterface public void addLeave(String day,String type,String note){
        if(!"vadu".equals(mode()))return;
        String code=prefs.getString("code",""), admin=prefs.getString("adminCode","");
        try{java.time.LocalDate.parse(day);}catch(Exception e){prefs.edit().putString("leaveStatus","Choose a valid date.").apply();return;}
        if(!type.matches("paid_leave|personal_leave") || note.length()>200 || note.chars().anyMatch(c->c<32) || admin.isEmpty() || code.isEmpty()){
            prefs.edit().putString("leaveStatus","Check the date, note and editing code.").apply();return;
        }
        String id=UUID.randomUUID().toString();
        try{
            JSONObject payload=new JSONObject().put("id",id).put("day",day).put("type",type).put("note",note);
            enqueueCommand(code,admin,id,payload);
        }catch(Exception e){
            prefs.edit().putString("leaveStatus","Could not build command.").apply();
        }
    }
    @JavascriptInterface public void sendCommand(String jsonPayload){
        if(!"vadu".equals(mode()))return;
        String code=prefs.getString("code",""), admin=prefs.getString("adminCode","");
        if(code.isEmpty() || admin.isEmpty()){
            prefs.edit().putString("leaveStatus","Check pairing and editing code.").apply();
            return;
        }
        try{
            JSONObject payload=new JSONObject(jsonPayload==null?"":jsonPayload);
            String action=payload.isNull("action")?"":payload.optString("action","").trim();
            if(action.isEmpty()){
                prefs.edit().putString("leaveStatus","Missing command action.").apply();
                return;
            }
            String id=UUID.randomUUID().toString();
            payload.put("id",id);
            payload.put("action",action);
            enqueueCommand(code,admin,id,payload);
        }catch(Exception e){
            prefs.edit().putString("leaveStatus","Invalid command payload.").apply();
        }
    }
    private static JSONArray readJsonArray(SharedPreferences prefs,String key){
        try{return new JSONArray(prefs.getString(key,"[]"));}
        catch(Exception ignored){return new JSONArray();}
    }
    static JSONArray readPendingReplies(SharedPreferences prefs){
        return readJsonArray(prefs,"pendingReplies");
    }
    private static java.util.LinkedHashSet<String> readIdSet(SharedPreferences prefs,String key){
        java.util.LinkedHashSet<String> set=new java.util.LinkedHashSet<>();
        JSONArray arr=readJsonArray(prefs,key);
        for(int i=0;i<arr.length();i++){
            String id=arr.optString(i,"").trim();
            if(!id.isEmpty())set.add(id);
        }
        return set;
    }
    static boolean hasPendingReply(SharedPreferences prefs,String id){
        if(id==null||id.isEmpty())return false;
        synchronized(REPLY_LOCK){
            JSONArray queue=readPendingReplies(prefs);
            for(int i=0;i<queue.length();i++){
                JSONObject item=queue.optJSONObject(i);
                if(item!=null&&id.equals(item.optString("id")))return true;
            }
            return false;
        }
    }
    private static void removeQueueHead(SharedPreferences prefs,String key,String expectedId){
        synchronized(REPLY_LOCK){
            JSONArray queue=readJsonArray(prefs,key);
            if(queue.length()==0)return;
            if(expectedId!=null){
                JSONObject first=queue.optJSONObject(0);
                if(first==null||!expectedId.equals(first.optString("id")))return;
            }
            JSONArray next=new JSONArray();
            for(int i=1;i<queue.length();i++)next.put(queue.opt(i));
            prefs.edit().putString(key,next.toString()).apply();
        }
    }
    private static int putEncryptedToReplies(String code,JSONObject payload)throws Exception{
        byte[] iv=new byte[12];new SecureRandom().nextBytes(iv);
        Cipher aes=Cipher.getInstance("AES/GCM/NoPadding");
        aes.init(Cipher.ENCRYPT_MODE,new SecretKeySpec(Relay.digest(code),"AES"),new GCMParameterSpec(128,iv));
        JSONObject envelope=new JSONObject().put("iv",Base64.encodeToString(iv,Base64.NO_WRAP)).put("data",Base64.encodeToString(aes.doFinal(payload.toString().getBytes("UTF-8")),Base64.NO_WRAP));
        HttpURLConnection conn=null;
        try{
            conn=(HttpURLConnection)new URL("https://cadence.wisdumdum.com/replies").openConnection();
            conn.setConnectTimeout(10000);conn.setReadTimeout(10000);conn.setInstanceFollowRedirects(false);conn.setRequestMethod("PUT");conn.setDoOutput(true);
            conn.setRequestProperty("Authorization","Bearer "+Relay.readToken(code));conn.setRequestProperty("Content-Type","application/json");
            try(OutputStream out=conn.getOutputStream()){out.write(envelope.toString().getBytes("UTF-8"));}
            return conn.getResponseCode();
        }finally{if(conn!=null)conn.disconnect();}
    }
    private static void scheduleQueueRetry(Context app,SharedPreferences prefs,String replyStatusId){
        if(replyStatusId!=null&&replyStatusId.equals(prefs.getString("replyLastId","")))
            prefs.edit().putString("replyStatus","Waiting for connection · retrying…").apply();
        int[] delays={2,4,8,15,30};
        int delay=delays[Math.min(replyRetryAttempts,delays.length-1)];
        replyRetryAttempts++;
        replyRetryTask=REPLY_WORKER.schedule(()->flushPendingReplies(app),delay,TimeUnit.SECONDS);
    }
    static void queueMacReceipt(Context context,java.util.List<String> ids,String state){
        if(context==null||ids==null||ids.isEmpty())return;
        if(!"delivered".equals(state)&&!"seen".equals(state))return;
        Context app=context.getApplicationContext();
        SharedPreferences prefs=app.getSharedPreferences("live",0);
        if(!"jaanu".equals(prefs.getString("mode","jaanu"))||prefs.getString("code","").isEmpty())return;
        String sentKey="seen".equals(state)?"sentMacSeen":"sentMacDelivered";
        boolean queued=false;
        synchronized(REPLY_LOCK){
            java.util.LinkedHashSet<String> sent=readIdSet(prefs,sentKey);
            java.util.ArrayList<String> fresh=new java.util.ArrayList<>();
            for(String raw:ids){
                if(raw==null)continue;
                String id=raw.trim();
                if(!id.isEmpty()&&!sent.contains(id)){
                    sent.add(id);
                    fresh.add(id);
                }
            }
            if(fresh.isEmpty())return;
            while(sent.size()>200)sent.remove(sent.iterator().next());
            JSONArray queue=readJsonArray(prefs,"pendingMacReceipts");
            try{
                queue.put(new JSONObject().put("type","mac_receipt").put("ids",new JSONArray(fresh)).put("state",state).put("at",System.currentTimeMillis()));
                prefs.edit().putString("pendingMacReceipts",queue.toString()).putString(sentKey,new JSONArray(sent).toString()).apply();
                queued=true;
            }catch(Exception ignored){}
        }
        if(queued)flushPendingReplies(app);
    }
    static void flushPendingReplies(Context context){
        final Context app=context.getApplicationContext();
        REPLY_WORKER.execute(()->{
            if(replyRetryTask!=null){
                replyRetryTask.cancel(false);
                replyRetryTask=null;
            }
            SharedPreferences prefs=app.getSharedPreferences("live",0);
            while(true){
                JSONObject head;
                synchronized(REPLY_LOCK){
                    JSONArray queue=readPendingReplies(prefs);
                    if(queue.length()==0)break;
                    head=queue.optJSONObject(0);
                }
                if(head==null||head.optString("id","").isEmpty()||head.optString("text","").isEmpty()){
                    removeQueueHead(prefs,"pendingReplies",null);
                    continue;
                }
                String id=head.optString("id");
                String code=prefs.getString("code","");
                if(code.isEmpty()){
                    if(id.equals(prefs.getString("replyLastId","")))
                        prefs.edit().putString("replyStatus","Enter up to 160 characters and connect first.").apply();
                    return;
                }
                try{
                    JSONObject payload=new JSONObject()
                        .put("id",id)
                        .put("text",head.optString("text"))
                        .put("avatar",head.optString("avatar","booth_heart"))
                        .put("at",head.optLong("at",System.currentTimeMillis()));
                    int status=putEncryptedToReplies(code,payload);
                    if(status==200||status==201||status==204){
                        removeQueueHead(prefs,"pendingReplies",id);
                        replyRetryAttempts=0;
                        if(id.equals(prefs.getString("replyLastId",""))){
                            prefs.edit().putString("replyStatus","Sent · waiting for Vadu’s Mac 💌").apply();
                            Monitor.syncReplyReceipts(prefs,Monitor.readSavedData(prefs));
                        }
                        continue;
                    }
                    if(status==403){
                        if(id.equals(prefs.getString("replyLastId","")))
                            prefs.edit().putString("replyStatus","Check pairing code").apply();
                        return;
                    }
                    if(status==400||status==413){
                        removeQueueHead(prefs,"pendingReplies",id);
                        replyRetryAttempts=0;
                        if(id.equals(prefs.getString("replyLastId","")))
                            prefs.edit().putString("replyStatus","Could not send message").apply();
                        continue;
                    }
                    scheduleQueueRetry(app,prefs,id);
                    return;
                }catch(Exception e){
                    scheduleQueueRetry(app,prefs,id);
                    return;
                }
            }
            while(true){
                JSONObject head;
                synchronized(REPLY_LOCK){
                    JSONArray queue=readJsonArray(prefs,"pendingMacReceipts");
                    if(queue.length()==0){replyRetryAttempts=0;return;}
                    head=queue.optJSONObject(0);
                }
                JSONArray ids=head==null?null:head.optJSONArray("ids");
                String state=head==null?"":head.optString("state","");
                if(head==null||!"mac_receipt".equals(head.optString("type"))||ids==null||ids.length()==0||(!"delivered".equals(state)&&!"seen".equals(state))){
                    removeQueueHead(prefs,"pendingMacReceipts",null);
                    continue;
                }
                String code=prefs.getString("code","");
                if(code.isEmpty())return;
                try{
                    JSONObject payload=new JSONObject()
                        .put("type","mac_receipt")
                        .put("ids",ids)
                        .put("state",state)
                        .put("at",head.optLong("at",System.currentTimeMillis()));
                    int status=putEncryptedToReplies(code,payload);
                    if(status==200||status==201||status==204){
                        removeQueueHead(prefs,"pendingMacReceipts",null);
                        replyRetryAttempts=0;
                        continue;
                    }
                    if(status==403)return;
                    if(status==400||status==413){
                        removeQueueHead(prefs,"pendingMacReceipts",null);
                        replyRetryAttempts=0;
                        continue;
                    }
                    scheduleQueueRetry(app,prefs,null);
                    return;
                }catch(Exception e){
                    scheduleQueueRetry(app,prefs,null);
                    return;
                }
            }
        });
    }
    @JavascriptInterface public void markMacRepliesSeen(String idsJson){
        if(!"jaanu".equals(mode())||idsJson==null||idsJson.isEmpty())return;
        try{
            JSONArray arr=new JSONArray(idsJson);
            java.util.ArrayList<String> ids=new java.util.ArrayList<>();
            for(int i=0;i<arr.length();i++){
                String id=arr.optString(i,"").trim();
                if(!id.isEmpty())ids.add(id);
            }
            if(!ids.isEmpty())queueMacReceipt(this,ids,"seen");
        }catch(Exception ignored){}
    }
    @JavascriptInterface public String replyStatus(){return prefs.getString("replyStatus","");}
    @JavascriptInterface public String replyLastId(){return prefs.getString("replyLastId","");}
    @JavascriptInterface public void playChatSound(){Sounds.playChat(this);}
    @JavascriptInterface public String pendingReplies(){
        synchronized(REPLY_LOCK){return readPendingReplies(prefs).toString();}
    }
    @JavascriptInterface public String consumeOpenTab(){
        String t=pendingTab;pendingTab="";return t==null?"":t;
    }
    @JavascriptInterface public boolean sendReply(String text,String avatar){
        if(!"jaanu".equals(mode()))return false;
        String value=text==null?"":text.replace("\r\n","\n").replace("\r","\n").trim();
        String code=prefs.getString("code","");
        if(avatar==null||!avatar.matches(REPLY_AVATAR_PATTERN))avatar="booth_heart";
        if(value.isEmpty()||value.codePointCount(0,value.length())>160||code.isEmpty()){
            prefs.edit().putString("replyStatus","Enter up to 160 characters and connect first.").apply();
            return false;
        }
        String id=UUID.randomUUID().toString();
        long at=System.currentTimeMillis();
        synchronized(REPLY_LOCK){
            JSONArray queue=readPendingReplies(prefs);
            try{
                queue.put(new JSONObject().put("id",id).put("text",value).put("avatar",avatar).put("at",at));
            }catch(Exception ignored){
                return false;
            }
            prefs.edit().putString("pendingReplies",queue.toString()).putString("replyLastId",id).putLong("replyLastAt",at).putString("replyStatus","Sending…").apply();
        }
        flushPendingReplies(this);
        return true;
    }
    @JavascriptInterface public void updates(){runOnUiThread(()->Updater.check(this,true));}
    @JavascriptInterface public String jaanuClassic(){return prefs.getString("jaanuClassic","");}
    @JavascriptInterface public void setJaanuClassic(String value){
        if(value.matches("|spectrum|aurora|ember|lagoon"))prefs.edit().putString("jaanuClassic",value).apply();
    }
    @JavascriptInterface public boolean gradients(){return prefs.getBoolean("jaanuGradients",false);}
    @JavascriptInterface public void setGradients(boolean enabled){SharedPreferences.Editor e=prefs.edit().putBoolean("jaanuGradients",enabled);
        if(!enabled)e.remove("jaanuClassic");
        e.apply();}
    @JavascriptInterface public String jaanuTheme(){return prefs.getString("jaanuTheme","lavender");}
    @JavascriptInterface public void applyJaanuTheme(String value){
        if(value.matches("rainbow|dreams|lavender|cucumber"))prefs.edit().putString("jaanuTheme",value).apply();
    }
    @JavascriptInterface public String theme(){return prefs.getString("theme","spectrum");}
    @JavascriptInterface public void applyTheme(String value){
        if(value.matches("spectrum|aurora|ember|lagoon"))prefs.edit().putString("theme",value).apply();
    }
    @JavascriptInterface public boolean custom(){return prefs.getString("sound","").startsWith("content:");}
    @JavascriptInterface public String soundLabel(){return Sounds.label(this);}
    @JavascriptInterface public void selectBuiltin(int index){
        if(index>=0 && index<Sounds.IDS.length)runOnUiThread(()->Sounds.select(this,Uri.parse("android.resource://"+getPackageName()+"/raw/"+Sounds.IDS[index])));
    }
    @JavascriptInterface public void listen(){runOnUiThread(()->Sounds.preview(this));}
    @JavascriptInterface public void resetSound(){runOnUiThread(()->Sounds.select(this,null));}
    @JavascriptInterface public void chooseSound(){
        runOnUiThread(()->startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
            .putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"audio/mpeg","audio/mp3","audio/ogg","application/ogg","audio/x-ogg"}),714));
    }
    private void shareBackupFallback(String jsonText,String title){
        pendingBackupJson=null;
        Intent share=new Intent(Intent.ACTION_SEND)
            .setType("text/plain")
            .putExtra(Intent.EXTRA_SUBJECT,title)
            .putExtra(Intent.EXTRA_TEXT,jsonText);
        try{
            startActivity(Intent.createChooser(share,"Export backup"));
        }catch(RuntimeException ignored){}
    }
    @JavascriptInterface public void exportBackup(String jsonText,String filename){
        if(jsonText==null)return;
        final String safeName=(filename==null||filename.trim().isEmpty())?"cadence-backup.json":filename.trim();
        runOnUiThread(()->{
            pendingBackupJson=jsonText;
            pendingBackupName=safeName;
            Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("application/json")
                .putExtra(Intent.EXTRA_TITLE,safeName);
            try{
                startActivityForResult(intent,715);
            }catch(RuntimeException e){
                shareBackupFallback(jsonText,safeName);
            }
        });
    }
    protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==713)Updater.resumeInstall(this);
        if(request==714 && result==RESULT_OK && data!=null && data.getData()!=null)
            Sounds.select(this,data.getData());
        if(request==715){
            String payload=pendingBackupJson;
            String title=pendingBackupName;
            pendingBackupJson=null;
            if(result==RESULT_OK && data!=null && data.getData()!=null && payload!=null){
                try(OutputStream out=getContentResolver().openOutputStream(data.getData())){
                    if(out==null)throw new java.io.IOException("Unable to open output stream");
                    out.write(payload.getBytes(StandardCharsets.UTF_8));
                    out.flush();
                    Toast.makeText(this,"Backup exported",Toast.LENGTH_SHORT).show();
                }catch(Exception e){
                    shareBackupFallback(payload,title);
                }
            }
        }
    }
    void start(){ startForegroundService(new Intent(this,Monitor.class)); }
    void syncMonitoring(){
        if(!prefs.contains("code"))return;
        long nowMs=System.currentTimeMillis();
        JSONObject d=Monitor.readSavedData(prefs);
        ShiftSchedule schedule=ShiftSchedule.fromData(d,nowMs);
        boolean activeCall=d.optBoolean("online") && d.optLong("start")>0 && nowMs-d.optLong("seen")<45000L;
        if(schedule.inShift || activeCall){
            if(!Monitor.running)try{start();}catch(RuntimeException e){prefs.edit().putString("status","Monitoring paused · open settings to reconnect").apply();}
        }else{
            Monitor.refreshOnce(this);
        }
    }
    @JavascriptInterface public String data(){
        try {
            JSONObject o=new JSONObject(prefs.getString("data","{}"));
            o.put("lastFreeTitle",prefs.getString("lastFreeTitle",""));
            o.put("lastFreeAvatar",prefs.getString("lastFreeAvatar","booth_heart"));
            o.put("lastFreeAt",prefs.getLong("lastFreeAt",0));
            return o.toString();
        }catch(Exception e){return "{}";}
    }
    @JavascriptInterface public String status(){return prefs.getString("status","Pair with Cadence");}
    @JavascriptInterface public boolean enabled(String key){return prefs.getBoolean(key,key.equals("free")||key.equals("partnerMessages")||key.equals("goodnight")||key.equals("plans")||key.equals("rotation"));}
    @JavascriptInterface public void toggle(String key,boolean value){
        if(key.matches("free|stream|begin|reminder|rotation|goodnight|plans|partnerMessages")) prefs.edit().putBoolean(key,value).apply();
    }
    @JavascriptInterface public void stop(){
        runOnUiThread(()->{
            prefs.edit().putBoolean("run",false).putString("status","Monitoring paused").apply();
            ShiftStartJob.cancel(this);
            stopService(new Intent(this,Monitor.class));
            NotificationManager nm=getSystemService(NotificationManager.class);
            if(nm!=null)nm.cancel(1);
            Widget.refresh(this);
        });
    }
    @JavascriptInterface public void submitPair(String code){
        final String t=code.trim();
        if(!t.matches("[a-zA-Z0-9_-]{43}")){
            prefs.edit().putString("status","Enter the full pairing code").apply(); return;
        }
        runOnUiThread(()->{
            ShiftStartJob.cancel(this);
            stopService(new Intent(this,Monitor.class));
            prefs.edit().putString("code",t).putBoolean("run",true)
                .remove("data").putString("status","Connecting…").apply();
            start();
            PushService.register(this);
            flushPendingReplies(this);
        });
    }
    public void onDestroy(){resumed=false; foreground=false; foregroundHandler.removeCallbacks(foregroundRefresh); page.destroy(); super.onDestroy();}
}
