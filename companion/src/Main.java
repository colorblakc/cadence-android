package app.cadence.partner;

import android.app.*;
import android.content.*;
import android.os.*;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.*;

public class Main extends Activity {
    WebView page;
    SharedPreferences prefs;
    public void onCreate(Bundle b) {
        super.onCreate(b);
        prefs=getSharedPreferences("live",0);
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
    @JavascriptInterface public void updates(){runOnUiThread(()->Updater.check(this,true));}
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
        if(key.matches("free|stream|begin")) prefs.edit().putBoolean(key,value).apply();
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
