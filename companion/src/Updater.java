package app.cadence.partner;

import android.app.*;
import android.content.*;
import android.content.pm.*;
import android.net.Uri;
import android.provider.Settings;
import android.widget.Toast;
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

    static void check(Activity a,boolean manual){
        worker.execute(()->{
            try{
                ByteArrayOutputStream json=new ByteArrayOutputStream();
                fetch("https://api.github.com/repos/"+REPO+"/releases/latest",json,1024*1024);
                JSONObject release=new JSONObject(json.toString("UTF-8"));
                String tag=release.getString("tag_name");
                if(!tag.matches("android-v[1-9][0-9]{0,8}"))throw new IOException();
                int code=Integer.parseInt(tag.substring(9));
                if(code<=a.getPackageManager().getPackageInfo(a.getPackageName(),0).versionCode){
                    if(manual)message(a,"Cadence is up to date");
                    return;
                }
                a.runOnUiThread(()->{
                    if(a.isFinishing()||a.isDestroyed())return;
                    new AlertDialog.Builder(a).setTitle("Cadence update available")
                        .setMessage("Download and install build "+code+" from GitHub?")
                        .setNegativeButton("Later",null)
                        .setPositiveButton("Update",(dialog,id)->download(a,tag,code)).show();
                });
            }catch(Exception e){
                if(manual)message(a,"Could not find a Cadence release on GitHub");
            }
        });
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
