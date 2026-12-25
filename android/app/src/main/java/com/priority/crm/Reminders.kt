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
        ctx.getSystemService(NotificationManager::class.java).cancel(AiVoice.NOTIFICATION)
    }
    /** Announces AI Voice notices that arrived since the last sync. No customer details on the lock screen. */
    fun voiceNotices(ctx:Context,unread:Set<String>){
        val pref=ctx.getSharedPreferences(PREF,Context.MODE_PRIVATE)
        if(!pref.getBoolean("enabled",false)||!permitted(ctx))return
        val fresh=unread-pref.getStringSet("voice_seen",emptySet()).orEmpty()
        pref.edit().putStringSet("voice_seen",unread).apply()
        val manager=ctx.getSystemService(NotificationManager::class.java)
        if(unread.isEmpty()){manager.cancel(AiVoice.NOTIFICATION);return}
        if(fresh.isEmpty())return
        manager.createNotificationChannel(NotificationChannel(VOICE_CHANNEL,"AI Voice results",NotificationManager.IMPORTANCE_DEFAULT))
        val intent=PendingIntent.getActivity(ctx,AiVoice.NOTIFICATION,Intent(ctx,MainActivity::class.java).putExtra(AiVoice.EXTRA,true).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        manager.notify(AiVoice.NOTIFICATION,Notification.Builder(ctx,VOICE_CHANNEL).setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("Priority CRM AI Voice").setContentText("${fresh.size} new result(s) or request(s). Open CRM to review.")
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
class ReminderWorker(ctx:Context,params:WorkerParameters):CoroutineWorker(ctx,params){
    override suspend fun doWork():Result=withContext(Dispatchers.IO){
        val ctx=applicationContext;val pref=ctx.getSharedPreferences(Reminders.PREF,Context.MODE_PRIVATE)
        val session=Vault(ctx).load()
        if(!pref.getBoolean("enabled",false)||!Reminders.permitted(ctx)||session==null||session.expiry<=System.currentTimeMillis())return@withContext Result.success()
        // Account role is from the last successful status response; use no PII on lock screen.
        val owner=pref.getString("owner_identity","")==session.identity
        val dao=CrmDatabase.get(ctx).dao()
        val cache=dao.observe().first().filter{it.kind=="task"}.associate{it.id to JSONObject(it.json)}.toMutableMap()
        dao.pending().filter{it.error.isEmpty()&&it.operation=="save"}.forEach{p->
            val data=JSONObject(p.payload).optJSONObject("data")
            if(data?.optString("kind")=="task")cache[data.optString("id")]=data
        }
        val due=ReminderRules.due(cache.values.map{DueTask(it.optString("id"),it.optString("owner"),it.optLong("due"),it.optBoolean("done"))},session.identity,owner,System.currentTimeMillis())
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
