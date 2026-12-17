package app.cadence.partner;

import android.app.*;
import android.content.*;
import android.os.*;
import android.net.Uri;
import android.provider.Settings;
import org.json.JSONObject;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.*;

public class Main extends Activity {
    WebView page;
    SharedPreferences prefs;
    public void onCreate(Bundle b) {
        super.onCreate(b);
        prefs=getSharedPreferences("live",0);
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
        page.getSettings().setBlockNetworkLoads(true);
        page.setWebViewClient(new WebViewClient(){
            public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}
        });
        page.addJavascriptInterface(this,"Phone");
        setContentView(viewport);
        viewport.requestApplyInsets();
        page.loadUrl("file:///android_asset/index.html");
        if(prefs.contains("host"))prefs.edit().remove("host").remove("token").remove("data").putBoolean("run",false).putString("status","Enter new pairing code").apply();
        Updater.check(this,false);
        if(prefs.getBoolean("run",false)) start();
        if(Build.VERSION.SDK_INT>=33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=0)
            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},1);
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
            o.put("battery",power.isIgnoringBatteryOptimizations(getPackageName()));
            o.put("restricted",activity.isBackgroundRestricted());
            o.put("monitor",prefs.getBoolean("run",false));
            o.put("paired",prefs.contains("code"));
            o.put("quiet",prefs.getBoolean("quiet",false));
            o.put("quietStart",prefs.getString("quietStart","22:00"));
            o.put("quietEnd",prefs.getString("quietEnd","07:00"));
            o.put("message",prefs.getString("message","Vadu is free now"));
            o.put("startMessage",prefs.getString("startMessage","Vadu is on a call"));
            o.put("rotationMessages",prefs.getString("rotationMessages","Vadu is free now ❤️\nA little time together ❤️\nWork is done, say hello ❤️"));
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
        if(!prefs.contains("code")){pair();return;}
        prefs.edit().putBoolean("run",true).putString("status","Connecting…").apply();
        start();
    });}
    @JavascriptInterface public void quiet(boolean enabled,String start,String end){
        if(start.matches("([01][0-9]|2[0-3]):[0-5][0-9]") && end.matches("([01][0-9]|2[0-3]):[0-5][0-9]"))
            prefs.edit().putBoolean("quiet",enabled).putString("quietStart",start).putString("quietEnd",end).apply();
    }
    @JavascriptInterface public void message(String value){
        String trimmed=value.trim();
        if(trimmed.length()>60)trimmed=trimmed.substring(0,60);
        prefs.edit().putString("message",trimmed.isEmpty()?"Vadu is free now":trimmed).apply();
    }
    @JavascriptInterface public void editRotation(){
        runOnUiThread(()->{
            EditText field=new EditText(this);
            field.setSingleLine(false);
            field.setMinLines(3);
            field.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE | android.text.InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
            field.setText(prefs.getString("rotationMessages","Vadu is free now ❤️\nA little time together ❤️\nWork is done, say hello ❤️"));
            new AlertDialog.Builder(this).setTitle("Finished-call messages").setMessage("One message per line")
                .setView(field).setNegativeButton("Cancel",null)
                .setPositiveButton("Save",(dialog,id)->rotationMessages(field.getText().toString())).show();
        });
    }
    @JavascriptInterface public void rotationMessages(String value){
        StringBuilder clean=new StringBuilder();
        for(String line:value.split("\\n")){
            line=line.trim();
            if(line.isEmpty())continue;
            if(clean.length()>0)clean.append("\n");
            clean.append(line.length()>60?line.substring(0,60):line);
            if(clean.length()>600)break;
        }
        if(clean.length()>0)prefs.edit().putString("rotationMessages",clean.toString()).apply();
    }
    @JavascriptInterface public void startMessage(String value){
        String trimmed=value.trim();
        if(trimmed.length()>60)trimmed=trimmed.substring(0,60);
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
        }
    }
    @JavascriptInterface public void dismissChecklist(){prefs.edit().putBoolean("hideChecklistReminder",true).apply();}
    @JavascriptInterface public void updates(){runOnUiThread(()->Updater.check(this,true));}
    @JavascriptInterface public String jaanuTheme(){return prefs.getString("jaanuTheme","rainbow");}
    @JavascriptInterface public void applyJaanuTheme(String value){
        if(value.matches("rainbow|dreams|lavender|cucumber"))prefs.edit().putString("jaanuTheme",value).apply();
    }
    @JavascriptInterface public String theme(){return prefs.getString("theme","spectrum");}
    @JavascriptInterface public void applyTheme(String value){
        if(value.matches("spectrum|aurora|ember|lagoon"))prefs.edit().putString("theme",value).apply();
    }
    @JavascriptInterface public boolean custom(){return prefs.contains("sound");}
    @JavascriptInterface public void listen(){runOnUiThread(()->Sounds.preview(this));}
    @JavascriptInterface public void resetSound(){runOnUiThread(()->Sounds.select(this,null));}
    @JavascriptInterface public void chooseSound(){
        runOnUiThread(()->startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
            .putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"audio/mpeg","audio/mp3","audio/ogg","application/ogg","audio/x-ogg"}),714));
    }
    protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==713)Updater.resumeInstall(this);
        if(request==714 && result==RESULT_OK && data!=null && data.getData()!=null)
            Sounds.select(this,data.getData());
    }
    void start(){ startForegroundService(new Intent(this,Monitor.class)); }
    @JavascriptInterface public String data(){return prefs.getString("data","{}");}
    @JavascriptInterface public String status(){return prefs.getString("status","Pair with Cadence");}
    @JavascriptInterface public boolean enabled(String key){return prefs.getBoolean(key,key.equals("free"));}
    @JavascriptInterface public void toggle(String key,boolean value){
        if(key.matches("free|stream|begin|reminder|rotation|goodnight|plans")) prefs.edit().putBoolean(key,value).apply();
    }
    @JavascriptInterface public void stop(){
        runOnUiThread(()->{
            prefs.edit().putBoolean("run",false).putString("status","Monitoring paused").apply();
            stopService(new Intent(this,Monitor.class));
            Widget.refresh(this);
        });
    }
    @JavascriptInterface public void pair(){
        runOnUiThread(()->{
            LinearLayout form=new LinearLayout(this);
            form.setOrientation(LinearLayout.VERTICAL);
            form.setPadding(42,24,42,0);
            EditText token=new EditText(this);
            token.setHint(prefs.contains("code")?"Leave blank to reconnect":"Paste private pairing code");
            token.setInputType(129);
            form.addView(token);
            new AlertDialog.Builder(this).setTitle("Connect to Cadence").setView(form)
                .setNegativeButton("Cancel",null).setPositiveButton("Connect",(d,id)->{
                    String t=token.getText().toString().trim();
                    if(t.isEmpty()) t=prefs.getString("code","");
                    if(!t.matches("[a-zA-Z0-9_-]{43}")){
                        Toast.makeText(this,"Paste the full pairing code",Toast.LENGTH_LONG).show(); return;
                    }
                    stopService(new Intent(this,Monitor.class));
                    prefs.edit().putString("code",t).putBoolean("run",true)
                        .remove("data").putString("status","Connecting…").apply();
                    start();
                }).show();
        });
    }
    public void onDestroy(){page.destroy(); super.onDestroy();}
}
