package com.priority.crm

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.work.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.flow.first
import org.json.JSONObject
import java.util.concurrent.TimeUnit

object Reminders {
    const val PREF="crm_reminders"
    const val CHANNEL="crm_followups"
    const val ID=1001
    const val VOICE_CHANNEL="crm_ai_voice"
    const val NOTICES=1004
    const val NOTICE_CHANNEL="crm_notices"
    const val EXTRA_NOTICES="open_notices"
    fun permitted(ctx:Context):Boolean = Build.VERSION.SDK_INT<33 || ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)==PackageManager.PERMISSION_GRANTED
    fun optIn(ctx:Context,enabled:Boolean){
        ctx.getSharedPreferences(PREF,Context.MODE_PRIVATE).edit().putBoolean("enabled",enabled).apply()
        if(enabled)schedule(ctx) else {
            WorkManager.getInstance(ctx).cancelUniqueWork("crm-reminders")
            ctx.getSystemService(NotificationManager::class.java).cancel(ID)
        }
    }
    fun schedule(ctx:Context){
        if(!ctx.getSharedPreferences(PREF,Context.MODE_PRIVATE).getBoolean("enabled",false))return
        val w=WorkManager.getInstance(ctx)
        w.enqueueUniquePeriodicWork("crm-reminders",ExistingPeriodicWorkPolicy.KEEP,PeriodicWorkRequestBuilder<ReminderWorker>(15,TimeUnit.MINUTES).build())
        w.enqueueUniqueWork("crm-reminder-now",ExistingWorkPolicy.REPLACE,OneTimeWorkRequestBuilder<ReminderWorker>().build())
    }
    fun clear(ctx:Context){
        WorkManager.getInstance(ctx).cancelUniqueWork("crm-reminders")
        WorkManager.getInstance(ctx).cancelUniqueWork("crm-reminder-now")
        ctx.getSharedPreferences(PREF,Context.MODE_PRIVATE).edit().clear().apply()
        ctx.getSystemService(NotificationManager::class.java).cancel(ID)
        ctx.getSystemService(NotificationManager::class.java).run{cancel(AiVoice.NOTIFICATION);cancel(NOTICES)}
        PasswordReminder.stop(ctx)
    }
    /** What is on screen about one business goes when another is opened. The switch itself stays as it is. */
    fun forgetBusiness(ctx:Context){
        ctx.getSharedPreferences(PREF,Context.MODE_PRIVATE).edit().remove("last_due").apply()
        ctx.getSystemService(NotificationManager::class.java).run{cancel(ID);cancel(AiVoice.NOTIFICATION);cancel(NOTICES)}
    }
    /** Announces notices that arrived since the last sync. No customer details on the lock screen. */
    fun announce(ctx:Context,all:List<JSONObject>){
        val voice=AiVoice.notices(all);val rest=all.filter{!it.optBoolean("read")&&it.optString("title") !in AiVoice.NOTICES}
        announce(ctx,"voice_seen",voice.ids(),AiVoice.NOTIFICATION,VOICE_CHANNEL,"AI Voice results","Priority CRM AI Voice","new result(s) or request(s). Open CRM to review.",AiVoice.EXTRA)
        announce(ctx,"notice_seen",rest.ids(),NOTICES,NOTICE_CHANNEL,"Assigned leads and other notices","Priority CRM","new notice(s). Open CRM to read them.",EXTRA_NOTICES)
    }
    private fun List<JSONObject>.ids()=map{it.optString("id")}.toSet()
    private fun announce(ctx:Context,key:String,unread:Set<String>,id:Int,channel:String,name:String,title:String,text:String,extra:String){
        val pref=ctx.getSharedPreferences(PREF,Context.MODE_PRIVATE)
        if(!pref.getBoolean("enabled",false)||!permitted(ctx))return
        val seen=pref.getStringSet(key,emptySet()).orEmpty();val fresh=unread-seen
        // Notices of another business stay remembered, so going back to it does not announce them again.
        pref.edit().putStringSet(key,if(seen.size>2000)unread else seen+unread).apply()
        val manager=ctx.getSystemService(NotificationManager::class.java)
        if(unread.isEmpty()){manager.cancel(id);return}
        if(fresh.isEmpty())return
        manager.createNotificationChannel(NotificationChannel(channel,name,NotificationManager.IMPORTANCE_DEFAULT))
        val intent=PendingIntent.getActivity(ctx,id,Intent(ctx,MainActivity::class.java).putExtra(extra,true).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        manager.notify(id,Notification.Builder(ctx,channel).setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title).setContentText("${fresh.size} $text")
            .setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true).setContentIntent(intent).build())
    }
    fun notify(ctx:Context,count:Int){
        if(!permitted(ctx))return
        val manager=ctx.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL,"CRM follow-up reminders",NotificationManager.IMPORTANCE_DEFAULT))
        val intent=PendingIntent.getActivity(ctx,1001,Intent(ctx,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val n=Notification.Builder(ctx,CHANNEL).setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("Priority CRM follow-up")
            .setContentText("$count assigned follow-up(s) due. Open CRM to review.")
            .setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true).setContentIntent(intent).build()
        manager.notify(ID,n)
    }
}
/** Reminds a person who still uses the temporary password of their admin. The account locks when the time is over. */
object PasswordReminder {
    const val ID=1005
    private const val WORK="crm-password"
    fun until(user:JSONObject?):Long=user?.let{if(it.isNull("temporaryUntil"))0L else it.optLong("temporaryUntil")}?:0L
    fun hours(until:Long,now:Long=System.currentTimeMillis()):Int=((until-now+3_599_999)/3_600_000).toInt().coerceAtLeast(0)
    fun left(until:Long)=hours(until).let{if(it<=1)"less than an hour" else "$it hours"}
    /** At once, then every six hours, and once more two hours before the account locks. */
    fun nextDelay(until:Long,now:Long):Long?{val left=until-now;return when{left<=600_000L->null;left<=2*3_600_000L->left/2;else->minOf(6*3_600_000L,left-2*3_600_000L).coerceAtLeast(600_000L)}}
    fun follow(ctx:Context){
        val until=until(Profile.cached(ctx));if(until<=System.currentTimeMillis()){if(until==0L)stop(ctx);return}
        val pref=ctx.getSharedPreferences(Reminders.PREF,Context.MODE_PRIVATE)
        // Every sync comes by here; one chain of reminders is enough for each temporary password.
        if(pref.getLong("password_until",0L)==until)return
        pref.edit().putLong("password_until",until).apply()
        WorkManager.getInstance(ctx).enqueueUniqueWork(WORK,ExistingWorkPolicy.REPLACE,OneTimeWorkRequestBuilder<PasswordWorker>().build())
    }
    fun again(ctx:Context,until:Long){nextDelay(until,System.currentTimeMillis())?.let{WorkManager.getInstance(ctx).enqueueUniqueWork(WORK,ExistingWorkPolicy.APPEND_OR_REPLACE,OneTimeWorkRequestBuilder<PasswordWorker>().setInitialDelay(it,TimeUnit.MILLISECONDS).build())}}
    fun stop(ctx:Context){
        ctx.getSharedPreferences(Reminders.PREF,Context.MODE_PRIVATE).edit().remove("password_until").apply()
        WorkManager.getInstance(ctx).cancelUniqueWork(WORK);ctx.getSystemService(NotificationManager::class.java).cancel(ID)
    }
    fun show(ctx:Context,until:Long){
        if(!Reminders.permitted(ctx))return
        val manager=ctx.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel("crm_account","Your account",NotificationManager.IMPORTANCE_HIGH))
        val intent=PendingIntent.getActivity(ctx,ID,Intent(ctx,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        manager.notify(ID,Notification.Builder(ctx,"crm_account").setSmallIcon(android.R.drawable.ic_lock_lock).setContentTitle("Set your own password")
            .setContentText("Your account locks in ${left(until)}.").setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true).setContentIntent(intent).build())
    }
}
class PasswordWorker(ctx:Context,params:WorkerParameters):CoroutineWorker(ctx,params){
    override suspend fun doWork():Result=withContext(Dispatchers.IO){
        val until=PasswordReminder.until(Profile.cached(applicationContext))
        if(Vault(applicationContext).load()!=null&&until>System.currentTimeMillis()){PasswordReminder.show(applicationContext,until);PasswordReminder.again(applicationContext,until)}
        Result.success()
    }
}
class ReminderWorker(ctx:Context,params:WorkerParameters):CoroutineWorker(ctx,params){
    override suspend fun doWork():Result=withContext(Dispatchers.IO){
        val ctx=applicationContext;val pref=ctx.getSharedPreferences(Reminders.PREF,Context.MODE_PRIVATE)
        val session=Vault(ctx).load()
        if(!pref.getBoolean("enabled",false)||!Reminders.permitted(ctx)||session==null||session.expiry<=System.currentTimeMillis())return@withContext Result.success()
        // Account role is from the last successful status response; use no PII on lock screen.
        val owner=pref.getString("owner_identity","")==session.identity
        val dao=CrmDatabase.get(ctx).dao()
        val cache=dao.observe().first().filter{it.kind=="task"}.associate{it.id to JSONObject(it.json)}.toMutableMap()
        dao.pending().filter{it.ownerScope==WorkspaceBinding.scope(session)&&it.error.isEmpty()&&it.operation=="save"}.forEach{p->
            val data=JSONObject(p.payload).optJSONObject("data")
            if(data?.optString("kind")=="task")cache[data.optString("id")]=data
        }
        val due=ReminderRules.due(cache.values.map{DueTask(it.optString("id"),it.optString("owner"),it.optLong("due"),it.optBoolean("done"))},Access.from(Profile.cached(ctx),session.identity).memberId,owner,System.currentTimeMillis())
        val marker=due.map{it.id+":"+it.due}.sorted().joinToString("|")
        val previous=pref.getString("last_due","")
        if(marker!=previous){
            if(due.isNotEmpty())Reminders.notify(ctx,due.size)
            else ctx.getSystemService(NotificationManager::class.java).cancel(Reminders.ID)
            pref.edit().putString("last_due",marker).apply()
        }
        Result.success()
    }
}
