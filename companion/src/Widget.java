package app.cadence.partner;

import android.appwidget.*;
import android.content.*;
import android.os.*;
import android.widget.RemoteViews;
import org.json.*;

public class Widget extends AppWidgetProvider {
    public void onUpdate(Context c,AppWidgetManager m,int[] ids){refresh(c);}
    public void onAppWidgetOptionsChanged(Context c,AppWidgetManager m,int id,Bundle b){refresh(c);}
    static void refresh(Context c){
        AppWidgetManager m=AppWidgetManager.getInstance(c);
        SharedPreferences p=c.getSharedPreferences("live",0);
        JSONObject d;
        try{d=new JSONObject(p.getString("data","{}"));}catch(JSONException e){return;}
        long now=System.currentTimeMillis(), offset=SystemClock.elapsedRealtime()-now;
        String status=p.getString("status","");
        boolean live="Live".equals(status) && now-d.optLong("seen")<45000;
        boolean shiftEnded="Shift ended".equals(status);
        long start=d.optLong("start"), next=d.optLong("next");
        for(int id:m.getAppWidgetIds(new ComponentName(c,Widget.class))){
            Bundle b=m.getAppWidgetOptions(id);
            int height=b.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT);
            RemoteViews v=new RemoteViews(c.getPackageName(),R.layout.widget);
            v.setOnClickPendingIntent(R.id.root,Monitor.open(c));
            v.setImageViewResource(R.id.avatar,Monitor.avatarResource(c,!live?(shiftEnded?"soft":"offline"):start>0?(d.optBoolean("ended")?"finishing":"working"):next>now?"upcoming":"idle"));
            v.setTextViewText(R.id.state,!live?(shiftEnded?"Shift ended":"Offline"):start>0?"On call":p.getBoolean("heart",true)&&p.getString("mode","jaanu").equals("jaanu")?"Vadu is free  ♥":"Idle");
            v.setViewVisibility(R.id.timer,live?0:8);
            v.setChronometer(R.id.timer,offset+(start>0?start:d.optLong("idle")),null,live);
            v.setViewVisibility(R.id.detail,height>=94?0:8);
            v.setTextViewText(R.id.detail,live?Monitor.detail(d):shiftEnded?"Next shift "+Monitor.time(ShiftSchedule.fromData(d,now).nextStartMs):"Open Cadence");
            boolean countdown=live && next>now && height>=130;
            v.setViewVisibility(R.id.until,countdown?0:8);
            v.setChronometerCountDown(R.id.until,true);
            v.setChronometer(R.id.until,offset+next,null,countdown);
            m.updateAppWidget(id,v);
        }
    }
}
