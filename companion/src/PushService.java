package app.cadence.partner;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Log;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.messaging.FirebaseMessaging;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import org.json.JSONObject;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.Executors;

public class PushService extends FirebaseMessagingService {
  static final boolean ENABLED = false;
  private static final java.util.concurrent.ExecutorService REGISTRATION=Executors.newSingleThreadExecutor();
  static void register(Context context){
    if(!ENABLED)return;
    Context app=context.getApplicationContext();
    try{
      if(FirebaseApp.getApps(app).isEmpty())FirebaseApp.initializeApp(app,new FirebaseOptions.Builder().setApplicationId(PushConfig.APP_ID).setApiKey(PushConfig.API_KEY).setProjectId(PushConfig.PROJECT_ID).setGcmSenderId(PushConfig.SENDER_ID).build());
      FirebaseMessaging.getInstance().getToken().addOnSuccessListener(token->registerToken(app,token));
    }catch(RuntimeException e){Log.e("CadencePush","Firebase initialization failed",e);}
  }
  static void registerToken(Context c,String token){
    if(!ENABLED)return;
    REGISTRATION.execute(()->{HttpURLConnection conn=null;try{
      android.content.SharedPreferences p=c.getSharedPreferences("live",0);String code=p.getString("code","");if(code.isEmpty())return;
      JSONObject body=new JSONObject().put("token",token).put("mode",p.getString("mode","jaanu"));
      conn=(HttpURLConnection)new URL("https://cadence.wisdumdum.com/push/register").openConnection();conn.setConnectTimeout(10000);conn.setReadTimeout(10000);conn.setRequestMethod("PUT");conn.setDoOutput(true);conn.setRequestProperty("Authorization","Bearer "+Relay.readToken(code));conn.setRequestProperty("Content-Type","application/json");
      try(java.io.OutputStream out=conn.getOutputStream()){out.write(body.toString().getBytes("UTF-8"));}if(conn.getResponseCode()/100!=2)Log.w("CadencePush","Push registration failed");
    }catch(Exception e){Log.w("CadencePush","Push registration unavailable",e);}finally{if(conn!=null)conn.disconnect();}});
  }
  @Override public void onNewToken(String token){if(ENABLED)registerToken(this,token);}
  @Override public void onMessageReceived(RemoteMessage message){
    if(!ENABLED)return;
    String type=message.getData().get("type");if(!"message".equals(type)&&!"update".equals(type))return;
    android.content.SharedPreferences prefs=getSharedPreferences("live",0);
    if("message".equals(type) && (!"jaanu".equals(prefs.getString("mode","jaanu")) || !prefs.getBoolean("partnerMessages",true)))return;
    NotificationManager nm=getSystemService(NotificationManager.class);if(nm==null)return;
    boolean handledDirect=false;
    JSONObject fetched=null;
    if("message".equals(type)){
      String code=prefs.getString("code","");
      if(!code.isEmpty()){
        try{
          fetched=Monitor.fetchSnapshot(code);
          prefs.edit().putString("data",fetched.toString()).apply();
          Monitor.syncReplyReceipts(prefs,fetched);
          int notified=Monitor.receiveMacReplies(this,prefs,nm,fetched);
          handledDirect=notified>0 || Monitor.hasRecentMacReply(fetched,5*60*1000L);
          Widget.refresh(this);
        }catch(Exception e){Log.w("CadencePush","Direct snapshot fetch failed",e);}
      }
    }
    if(!handledDirect){
      String channel="push_alerts_v1";nm.createNotificationChannel(new NotificationChannel(channel,"Messages and updates",NotificationManager.IMPORTANCE_HIGH));
      if(nm.areNotificationsEnabled()&&(Build.VERSION.SDK_INT<33||checkSelfPermission("android.permission.POST_NOTIFICATIONS")==PackageManager.PERMISSION_GRANTED)){
        boolean isUpdate="update".equals(type);int id=isUpdate?90:89;
        Intent intent=new Intent(this,Main.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);if(isUpdate)intent.putExtra("update",true);else intent.putExtra("tab","chat");
        PendingIntent open=PendingIntent.getActivity(this,id,intent,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        nm.notify(id,new Notification.Builder(this,channel).setSmallIcon(R.drawable.mark).setContentTitle(isUpdate?"Cadence update available":"New Cadence message").setContentText("Tap to open Cadence.").setContentIntent(open).setAutoCancel(true).build());
      }
    }
    if("message".equals(type) && prefs.getBoolean("run",false)){
      long nowMs=System.currentTimeMillis();
      JSONObject scheduleData=fetched!=null?fetched:Monitor.readSavedData(prefs);
      boolean inShift=ShiftSchedule.fromData(scheduleData,nowMs).inShift;
      if(Monitor.running || inShift){
        try{startForegroundService(new Intent(this,Monitor.class).setAction("app.cadence.partner.PUSH_REFRESH"));}
        catch(RuntimeException e){Log.w("CadencePush","Unable to refresh",e);Monitor.refreshOnce(this);}
      }else if(fetched==null){
        Monitor.refreshOnce(this);
      }
    }
  }
}
