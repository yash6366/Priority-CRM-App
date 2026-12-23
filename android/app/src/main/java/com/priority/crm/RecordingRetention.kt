package com.priority.crm

import android.content.Context
import androidx.room.withTransaction
import androidx.work.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.util.concurrent.TimeUnit

/** Last server-authorized retention policy, encrypted using the app data key. */
object RecordingRetention {
    private const val PREF="recording_retention"
    private const val WORK="crm-recording-retention"
    data class Policy(val scope:String,val days:Int)

    fun persist(ctx:Context,scope:String,days:Int){
        SecurePrefs(ctx,PREF).put("policy",JSONObject().put("scope",scope).put("days",days.coerceIn(30,3650)).toString())
    }
    fun policy(ctx:Context,scope:String):Policy? {
        return try{
            val raw=SecurePrefs(ctx,PREF).get("policy")?:return null
            val j=JSONObject(raw)
            if(j.optString("scope")!=scope)return null
            Policy(scope,j.optInt("days",365).coerceIn(30,3650))
        }catch(_:Exception){null}
    }
    fun expired(created:Long,now:Long,days:Int)=created>0L&&created<=now-days.coerceIn(30,3650)*86_400_000L
    fun schedule(ctx:Context){
        val w=WorkManager.getInstance(ctx)
        w.enqueueUniqueWork("$WORK-now",ExistingWorkPolicy.REPLACE,OneTimeWorkRequestBuilder<RecordingRetentionWorker>().build())
        w.enqueueUniquePeriodicWork(WORK,ExistingPeriodicWorkPolicy.UPDATE,PeriodicWorkRequestBuilder<RecordingRetentionWorker>(15,TimeUnit.MINUTES).build())
    }
    suspend fun cleanup(ctx:Context,scope:String,now:Long=System.currentTimeMillis())=withContext(Dispatchers.IO){
        Sync.lock.withLock{
            val days=policy(ctx,scope)?.days?:return@withLock
            val db=CrmDatabase.get(ctx);val dao=db.dao();val rows=dao.pending()
            db.withTransaction{
                rows.filter{it.ownerScope==scope&&it.file.isNotEmpty()&&expired(it.created,now,days)}.forEach{p->
                    File(ctx.filesDir,"recordings/"+p.file).delete()
                    dao.error(p.id,"Pending recording expired under the last authorized workspace retention policy; it was not uploaded.","rejected",now)
                }
            }
            val active=dao.pending().filter{it.ownerScope==scope&&it.file.isNotEmpty()}.map{it.file}.toSet()
            File(ctx.filesDir,"recordings").listFiles()?.filter{it.isFile&&it.name !in active&&expired(it.lastModified(),now,days)}?.forEach{it.delete()}
        }
    }
}

class RecordingRetentionWorker(ctx:Context,params:WorkerParameters):CoroutineWorker(ctx,params){
    override suspend fun doWork():Result=withContext(Dispatchers.IO){
        val ctx=applicationContext
        val scope=Vault(ctx).scopeId()?:Vault(ctx).lastScope()?:return@withContext Result.success()
        RecordingRetention.cleanup(ctx,scope)
        Result.success()
    }
}
