package com.priority.crm

import android.content.Context
import androidx.room.withTransaction
import androidx.work.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

object Sync {
    val lock=Mutex()
    private val constraints=Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
    fun schedule(ctx:Context) {
        val w=WorkManager.getInstance(ctx)
        w.enqueueUniqueWork("crm-now",ExistingWorkPolicy.APPEND_OR_REPLACE,OneTimeWorkRequestBuilder<SyncWorker>().setConstraints(constraints).build())
        w.enqueueUniquePeriodicWork("crm-periodic",ExistingPeriodicWorkPolicy.KEEP,PeriodicWorkRequestBuilder<SyncWorker>(15,TimeUnit.MINUTES).setConstraints(constraints).build())
    }
    fun equivalent(a:Any?,b:Any?):Boolean = if(a is Number && b is Number) a.toDouble()==b.toDouble() else a.toString()==b.toString()
    fun record(r:Record)=JSONObject(r.json)
    fun payload(op:String,r:JSONObject)=JSONObject().put("op",op).put("data",r)
    fun review(action:String,id:String)=JSONObject().put("action",action).put("id",id)
    fun hash(file:File):String {
        val d=MessageDigest.getInstance("SHA-256")
        file.inputStream().use{ input->val buf=ByteArray(8192);while(true){val n=input.read(buf);if(n<0)break;d.update(buf,0,n)}}
        return d.digest().joinToString(""){"%02x".format(it.toInt() and 255)}
    }
    suspend fun purge(ctx:Context) {
        val db=CrmDatabase.get(ctx)
        db.withTransaction{db.dao().clearOutbox();db.dao().clearRecords()}
        File(ctx.filesDir,"recordings").deleteRecursively()
        Reminders.clear(ctx)
        ctx.getSharedPreferences("crm_caller_id",Context.MODE_PRIVATE).edit().clear().apply()
        ctx.getSystemService(android.app.NotificationManager::class.java).cancel(1002)
    }
}
class SyncWorker(ctx:Context, params:WorkerParameters):CoroutineWorker(ctx,params) {
    override suspend fun doWork():Result=withContext(Dispatchers.IO) {
        Sync.lock.withLock {
            val ctx=applicationContext
            val session=Vault(ctx).load() ?: return@withLock Result.failure()
            if(session.expiry<=System.currentTimeMillis())return@withLock Result.failure()
            val api=Api(session.origin,session.cookie)
            val db=CrmDatabase.get(ctx);val dao=db.dao()
            try {
                val who=api.auth("status").optJSONObject("user")
                if(who?.optString("userId")!=session.identity){
                    Vault(ctx).clear();Sync.purge(ctx);return@withLock Result.failure()
                }
                ctx.getSharedPreferences(Reminders.PREF,Context.MODE_PRIVATE).edit().putString("owner_identity",if(who?.optBoolean("owner")==true)session.identity else "").apply()
                var remote=api.records().associateBy{it.id}.toMutableMap()
                for(p in dao.pending()){
                    if(p.error.isNotEmpty())continue
                    try {
                        val payload=JSONObject(p.payload)
                        if(p.operation=="upload"){
                            val id=payload.getString("id")
                            val file=File(ctx.filesDir,"recordings/"+p.file)
                            if(!file.isFile)throw ApiError(400,"Local recording is missing")
                            val review=api.voice(Sync.review("read",id))
                            val audio=review.optJSONObject("audio")
                            if(audio==null){
                                if(review.getInt("version")!=payload.getInt("version"))throw ApiError(409,"Review changed. Discard and reselect recording with consent.")
                                api.upload(id,review.getInt("version"),p.extension,file)
                            }
                            else if(audio.optString("sha256")!=Sync.hash(file))throw ApiError(409,"A different recording already exists. Review on web.")
                            dao.remove(p.id);file.delete()
                        }else{
                            val data=payload.getJSONObject("data")
                            val id=data.getString("id")
                            val current=remote[id]?.let{Sync.record(it)}
                            // Creates have stable UUIDs; on lost response check the record before attempting another insert.
                            val already=current!=null && data.keys().asSequence().filter{it !in setOf("rev","created")}.all{Sync.equivalent(current.opt(it),data.opt(it))}
                            if(!already){
                                if(current!=null && current.optInt("rev")!=data.optInt("rev"))throw ApiError(409,"Changed on server. Discard and refresh before editing.")
                                val saved=api.crm(payload).getJSONArray("saved").getJSONObject(0)
                                remote[id]=Record(id,saved.getString("kind"),saved.toString())
                            }
                            dao.remove(p.id)
                        }
                    }catch(e:ApiError){
                        if(e.status==401)throw e
                        if(e.status in 400..499 && e.status!=429)dao.error(p.id,e.message?:"Rejected")
                        else throw e
                    }
                }
                val rows=api.records()
                db.withTransaction{dao.clearRecords();dao.upsert(rows)}
                ctx.getSharedPreferences("sync_status",Context.MODE_PRIVATE).edit().putLong("last",System.currentTimeMillis()).apply()
                Reminders.schedule(ctx)
                Result.success()
            }catch(e:ApiError){
                if(e.status==401){Vault(ctx).clear();Sync.purge(ctx);Result.failure()}
                else Result.retry()
            }catch(e:IOException){Result.retry()}
            catch(e:Exception){Result.failure()}
        }
    }
}
