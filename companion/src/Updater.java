package app.cadence.partner;

import android.app.*;
import android.content.*;
import android.content.pm.*;
import android.net.Uri;
import android.provider.Settings;
import android.widget.*;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.Window;
import java.io.*;
import java.net.*;
import java.util.Arrays;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import org.json.*;

final class Updater {
    static final String REPO="colorblakc/cadence-android";
    private static final ExecutorService worker=Executors.newSingleThreadExecutor();

    private static void message(Activity a,String text){
        a.runOnUiThread(()->Toast.makeText(a,text,Toast.LENGTH_LONG).show());
    }

    // Public release requests never use the Mac's pairing credentials.
    private static void fetch(String url,OutputStream out,int limit)throws IOException{
        HttpURLConnection c=(HttpURLConnection)new URL(url).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(20000);
        c.setRequestProperty("User-Agent","Cadence-Android");
        try(InputStream in=c.getInputStream()){
            byte[] block=new byte[16384];
            int n;
            while((n=in.read(block))!=-1){
                limit-=n;
                if(limit<0)throw new IOException("Unexpected size");
                out.write(block,0,n);
            }
        }finally{c.disconnect();}
    }

    private static int latestCode() throws Exception {
        ByteArrayOutputStream json=new ByteArrayOutputStream();
        fetch("https://api.github.com/repos/"+REPO+"/releases/latest",json,1024*1024);
        String tag=new JSONObject(json.toString("UTF-8")).getString("tag_name");
        if(!tag.matches("android-v[1-9][0-9]{0,8}"))throw new IOException();
        return Integer.parseInt(tag.substring(9));
    }
    private static int installed(Context c)throws Exception{
        return c.getPackageManager().getPackageInfo(c.getPackageName(),0).versionCode;
    }
    @SuppressWarnings("deprecation")
    static void cleanupInstalled(Context c){
        Context app=c.getApplicationContext();
        worker.execute(()->{
            try{
                File apk=UpdateProvider.file(app);
                if(!apk.isFile())return;
                PackageManager pm=app.getPackageManager();
                PackageInfo current=pm.getPackageInfo(app.getPackageName(),PackageManager.GET_SIGNATURES);
                PackageInfo saved=pm.getPackageArchiveInfo(apk.getPath(),PackageManager.GET_SIGNATURES);
                if(saved!=null && current.packageName.equals(saved.packageName) && saved.versionCode==current.versionCode
                    && current.signatures!=null && current.signatures.length>0 && Arrays.equals(current.signatures,saved.signatures)) apk.delete();
            }catch(Exception ignored){}
        });
    }
    static void check(Activity a,boolean manual){
        worker.execute(()->{
            try{
                int code=latestCode();
                if(code<=installed(a)){
                    if(manual)message(a,"Cadence is up to date");
                    return;
                }
                postUpdateNotification(a.getApplicationContext(),code);
                a.runOnUiThread(()->{if(!a.isFinishing()&&!a.isDestroyed())showDialog(a,code);});
            }catch(Exception e){if(manual)message(a,"Could not check for updates right now");}
        });
    }
    private static void postUpdateNotification(Context app,int code){
        SharedPreferences p=app.getSharedPreferences("live",0);
        if(p.getInt("updateNotified",0)>=code)return;
        NotificationManager nm=app.getSystemService(NotificationManager.class);
        String channel="app_updates_alerts";
        nm.createNotificationChannel(new NotificationChannel(channel,"App update alerts",NotificationManager.IMPORTANCE_HIGH));
        if(!nm.areNotificationsEnabled() || nm.getNotificationChannel(channel).getImportance()==NotificationManager.IMPORTANCE_NONE)return;
        if(android.os.Build.VERSION.SDK_INT>=33 && app.checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=PackageManager.PERMISSION_GRANTED)return;
        Intent intent=new Intent(app,Main.class).putExtra("update",true).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open=PendingIntent.getActivity(app,21,intent,PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        nm.notify(21,new Notification.Builder(app,channel).setSmallIcon(R.drawable.mark)
            .setLargeIcon(android.graphics.BitmapFactory.decodeResource(app.getResources(),Monitor.avatarResource(app,"surprised")))
            .setContentTitle("A Cadence update is ready").setContentText("Tap to see what’s new and update.")
            .setPriority(Notification.PRIORITY_HIGH).setContentIntent(open).setAutoCancel(true).build());
        p.edit().putInt("updateNotified",code).apply();
    }
    static void checkInBackground(Context c){checkInBackground(c,null);}
    static void checkInBackground(Context c,Runnable done){
        Context app=c.getApplicationContext();
        worker.execute(()->{
            try{
                SharedPreferences p=app.getSharedPreferences("live",0);
                long now=System.currentTimeMillis();
                if(now-p.getLong("updateChecked",0)<15*60*1000L)return;
                int code=latestCode();
                if(code>installed(app))postUpdateNotification(app,code);
                p.edit().putLong("updateChecked",now).apply();
            }catch(Exception ignored){}finally{if(done!=null)done.run();}
        });
    }
    private static int dp(Activity a,int n){return (int)(n*a.getResources().getDisplayMetrics().density+.5f);}
    private static GradientDrawable shape(int color,int radius){
        GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(radius);return d;
    }
    private static TextView text(Activity a,String value,int size,int color){
        TextView t=new TextView(a);t.setText(value);t.setTextSize(size);t.setTextColor(color);return t;
    }
    private static void showDialog(Activity a,int code){
        AlertDialog dialog=new AlertDialog.Builder(a).create();
        SharedPreferences prefs=a.getSharedPreferences("live",0);
        boolean jaanu="jaanu".equals(prefs.getString("mode","jaanu"));
        boolean gradient=!jaanu || prefs.getBoolean("jaanuGradients",false);
        String theme=jaanu && gradient && !prefs.getString("jaanuClassic","").isEmpty()
            ?prefs.getString("jaanuClassic",""):jaanu?prefs.getString("jaanuTheme","lavender"):prefs.getString("theme","spectrum");
        int accent,highlight;
        switch(theme){
            case "aurora": accent=0xffc98bff;highlight=0xffecc8ff;break;
            case "ember": accent=0xffff8a3d;highlight=0xffffc79a;break;
            case "lagoon": accent=0xff2dd4bf;highlight=0xffa7f3e8;break;
            case "rainbow": accent=0xffffadad;highlight=0xffffd6a5;break;
            case "dreams": accent=0xffff99c8;highlight=0xfffcf6bd;break;
            case "lavender": accent=0xfffdc5f5;highlight=0xfff7aef8;break;
            case "cucumber": accent=0xffbfffdf;highlight=0xfff4ffbf;break;
            default: accent=0xff6ea8ff;highlight=0xffbcd6ff;
        }
        LinearLayout box=new LinearLayout(a);box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(a,24),dp(a,24),dp(a,24),dp(a,18));
        box.setBackground(shape(jaanu?0xff19151d:0xff161920,dp(a,26)));
        TextView eyebrow=text(a,"CADENCE  ·  UPDATE",12,highlight);eyebrow.setLetterSpacing(.12f);box.addView(eyebrow);
        TextView title=text(a,"A little something new",25,0xfff1f3f7);title.setTypeface(null,Typeface.BOLD);
        LinearLayout.LayoutParams titleParams=new LinearLayout.LayoutParams(-1,-2);titleParams.topMargin=dp(a,14);box.addView(title,titleParams);
        TextView description=text(a,"A new Cadence update is ready. Download it now and Android will guide you through installation.",15,0xffbbc3cf);
        description.setLineSpacing(dp(a,3),1f);LinearLayout.LayoutParams desc=new LinearLayout.LayoutParams(-1,-2);desc.topMargin=dp(a,10);box.addView(description,desc);
        TextView update=text(a,"Update Cadence",16,0xff071229);update.setTypeface(null,Typeface.BOLD);update.setGravity(Gravity.CENTER);
        GradientDrawable actionBackground=gradient
            ?new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,new int[]{highlight,accent})
            :shape(accent,dp(a,15));
        actionBackground.setCornerRadius(dp(a,15));
        update.setBackground(actionBackground);LinearLayout.LayoutParams action=new LinearLayout.LayoutParams(-1,dp(a,50));action.topMargin=dp(a,24);box.addView(update,action);
        TextView later=text(a,"Maybe later",15,0xffc0c8d5);later.setGravity(Gravity.CENTER);box.addView(later,new LinearLayout.LayoutParams(-1,dp(a,48)));
        update.setOnClickListener(v->{dialog.dismiss();download(a,"android-v"+code,code);});later.setOnClickListener(v->dialog.dismiss());
        dialog.setView(box);dialog.setOnShowListener(v->{Window w=dialog.getWindow();if(w!=null){w.setBackgroundDrawableResource(android.R.color.transparent);w.setLayout(Math.min(dp(a,400),a.getResources().getDisplayMetrics().widthPixels-dp(a,36)),-2);}});
        dialog.show();
    }

    private static void download(Activity a,String tag,int code){
        message(a,"Downloading Cadence…");
        worker.execute(()->{
            File temp=new File(a.getCacheDir(),"pending.apk");
            try{
                try(OutputStream out=new FileOutputStream(temp)){
                    fetch("https://github.com/"+REPO+"/releases/download/"+tag+"/Cadence.apk",out,32*1024*1024);
                }
                if(verify(a,temp)!=code || !temp.renameTo(UpdateProvider.file(a)))throw new IOException();
                a.runOnUiThread(()->install(a,true));
            }catch(Exception e){
                temp.delete();
                message(a,"Could not download or verify the update");
            }
        });
    }

    @SuppressWarnings("deprecation")
    private static int verify(Activity a,File file)throws Exception{
        PackageManager pm=a.getPackageManager();
        PackageInfo installed=pm.getPackageInfo(a.getPackageName(),PackageManager.GET_SIGNATURES);
        PackageInfo next=pm.getPackageArchiveInfo(file.getPath(),PackageManager.GET_SIGNATURES);
        if(next==null || !installed.packageName.equals(next.packageName)
                || next.versionCode<=installed.versionCode || installed.signatures==null
                || installed.signatures.length==0 || !Arrays.equals(installed.signatures,next.signatures))
            throw new SecurityException();
        return next.versionCode;
    }

    static void resumeInstall(Activity a){
        worker.execute(()->{
            try{
                verify(a,UpdateProvider.file(a));
                a.runOnUiThread(()->install(a,false));
            }catch(Exception e){message(a,"Check for updates again");}
        });
    }

    private static void install(Activity a,boolean ask){
        if(a.isDestroyed()||a.isFinishing())return;
        try{
            if(!a.getPackageManager().canRequestPackageInstalls()){
                if(ask)a.startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:"+a.getPackageName())),713);
                else message(a,"Installation permission was not granted");
                return;
            }
            a.startActivity(new Intent(Intent.ACTION_VIEW)
                .setDataAndType(UpdateProvider.APK,"application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
        }catch(RuntimeException e){message(a,"Android could not open the installer");}
    }
}
