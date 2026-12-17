package app.cadence.partner;

import android.app.*;
import android.content.*;
import android.os.*;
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
        page.setOnApplyWindowInsetsListener((v,i)->{
            v.setPadding(i.getSystemWindowInsetLeft(),i.getSystemWindowInsetTop(),
                i.getSystemWindowInsetRight(),i.getSystemWindowInsetBottom());
            return i.consumeSystemWindowInsets();
        });
        page.getSettings().setJavaScriptEnabled(true);
        page.getSettings().setBlockNetworkLoads(true);
        page.setWebViewClient(new WebViewClient(){
            public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}
        });
        page.addJavascriptInterface(this,"Phone");
        setContentView(page);
        page.loadUrl("file:///android_asset/index.html");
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
            EditText host=new EditText(this), token=new EditText(this);
            host.setHint("Mac hostname ending in .ts.net");
            host.setSingleLine(); host.setText(prefs.getString("host",""));
            token.setHint("Pairing token");
            token.setInputType(129);
            form.addView(host); form.addView(token);
            new AlertDialog.Builder(this).setTitle("Connect to Cadence").setView(form)
                .setNegativeButton("Cancel",null).setPositiveButton("Connect",(d,id)->{
                    String h=host.getText().toString().trim().replaceFirst("^https://","").replaceFirst("/$","");
                    String t=token.getText().toString().trim();
                    if(t.isEmpty() && h.equals(prefs.getString("host",""))) t=prefs.getString("token","");
                    if(!h.matches("[a-zA-Z0-9.-]+\\.ts\\.net") || !t.matches("[a-zA-Z0-9_-]{43}")){
                        Toast.makeText(this,"Check hostname and token",Toast.LENGTH_LONG).show(); return;
                    }
                    stopService(new Intent(this,Monitor.class));
                    prefs.edit().putString("host",h).putString("token",t).putBoolean("run",true)
                        .remove("data").putString("status","Connecting…").apply();
                    start();
                }).show();
        });
    }
    public void onDestroy(){page.destroy(); super.onDestroy();}
}
