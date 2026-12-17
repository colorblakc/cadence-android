package app.cadence.partner;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

public class UpdateJob extends JobService {
    static void schedule(Context context){
        JobScheduler scheduler=context.getSystemService(JobScheduler.class);
        scheduler.schedule(new JobInfo.Builder(6124,new ComponentName(context,UpdateJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).setPeriodic(15*60*1000L).build());
    }
    @Override public boolean onStartJob(JobParameters params){
        Updater.checkInBackground(this,()->jobFinished(params,false));
        return true;
    }
    @Override public boolean onStopJob(JobParameters params){return true;}
}
