package com.priority.crm

import android.content.Context
import androidx.room.withTransaction
import androidx.work.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.TimeUnit

data class SyncState(val running:Boolean=false,val lastSuccess:Long=0,val lastError:String="",val lockedReason:String="")

/** Cached employee profile (name, role, resolved permissions) and linked channels from the last load. */
object Profile {
    val user=MutableStateFlow<JSONObject?>(null)
    val channels=MutableStateFlow<JSONArray>(JSONArray())
    fun load(ctx:Context){
        val p=SecurePrefs(ctx,"crm_profile")
        user.value=p.get("user")?.let{try{JSONObject(it)}catch(_:Exception){null}}
        channels.value=p.get("channels")?.let{try{JSONArray(it)}catch(_:Exception){null}}?:JSONArray()
    }
    fun save(ctx:Context,u:JSONObject?,ch:JSONArray?){
        val p=SecurePrefs(ctx,"crm_profile")
        if(u!=null){p.put("user",u.toString());user.value=u}
        if(ch!=null){p.put("channels",ch.toString());channels.value=ch}
    }
    fun clear(ctx:Context){SecurePrefs(ctx,"crm_profile").clear();user.value=null;channels.value=JSONArray()}
}

object Sync {
    val lock=Mutex()
    val state=MutableStateFlow(SyncState())
    private val constraints=Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
    fun schedule(ctx:Context) {
        val w=WorkManager.getInstance(ctx)
        w.enqueueUniqueWork("crm-now",ExistingWorkPolicy.APPEND_OR_REPLACE,OneTimeWorkRequestBuilder<SyncWorker>().setConstraints(constraints)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL,30,TimeUnit.SECONDS).build())
        w.enqueueUniquePeriodicWork("crm-periodic",ExistingPeriodicWorkPolicy.KEEP,PeriodicWorkRequestBuilder<SyncWorker>(15,TimeUnit.MINUTES).setConstraints(constraints).build())
    }
    fun loadState(ctx:Context){
        val p=ctx.getSharedPreferences("sync_status",Context.MODE_PRIVATE)
        state.value=state.value.copy(lastSuccess=p.getLong("last",0),lastError=p.getString("error","").orEmpty(),lockedReason=p.getString("locked","").orEmpty())
    }
    internal fun record(ctx:Context,success:Long?=null,error:String?=null,locked:String?=null){
        val p=ctx.getSharedPreferences("sync_status",Context.MODE_PRIVATE).edit()
        if(success!=null)p.putLong("last",success)
        if(error!=null)p.putString("error",error)
        if(locked!=null)p.putString("locked",locked)
        p.apply()
        state.value=state.value.copy(lastSuccess=success?:state.value.lastSuccess,lastError=error?:state.value.lastError,lockedReason=locked?:state.value.lockedReason)
    }
    fun equivalent(a:Any?,b:Any?):Boolean = Conflicts.same(a,b)
    fun record(r:Record)=JSONObject(r.json)
    fun payload(op:String,r:JSONObject)=JSONObject().put("op",op).put("data",r)
    fun review(action:String,id:String)=JSONObject().put("action",action).put("id",id)
    fun hash(file:File):String {
        val d=MessageDigest.getInstance("SHA-256")
        file.inputStream().use{ input->val buf=ByteArray(8192);while(true){val n=input.read(buf);if(n<0)break;d.update(buf,0,n)}}
        return d.digest().joinToString(""){"%02x".format(it.toInt() and 255)}
    }
    private fun clean(j:JSONObject):String{val c=JSONObject(j.toString());c.remove("pendingSync");return c.toString()}

    /**
     * Queues a create/edit and updates the Room cache immediately. Consecutive edits of one record are
     * coalesced into a single outbox entry that keeps the first edit's revision and server base copy.
     */
    suspend fun enqueue(ctx:Context,data:JSONObject,op:String="save")=withContext(Dispatchers.IO){lock.withLock{
        requireNotNull(Vault(ctx).load()){"Sign in again"}
        val db=CrmDatabase.get(ctx);val dao=db.dao()
        val id=data.getString("id");val kind=data.getString("kind")
        db.withTransaction{
            val cached=dao.get(id)
            val existing=dao.pendingFor(id).firstOrNull{it.operation==op}
            if(existing!=null){
                val payload=JSONObject(existing.payload)
                payload.put("data",Outbox.coalesce(payload.getJSONObject("data"),data))
                dao.update(existing.copy(payload=payload.toString(),updated=System.currentTimeMillis()))
            }else{
                val base=cached?.let{JSONObject(it.json)}?.takeUnless{it.optBoolean("pendingSync")}?.let(::clean).orEmpty()
                dao.enqueue(Pending(UUID.randomUUID().toString(),op,payload(op,data).toString(),record=id,base=base))
            }
            val server=cached?.let{JSONObject(it.json)}
            dao.upsert(listOf(Record(id,kind,Outbox.overlay(server,data).toString())))
        }
        schedule(ctx);Reminders.schedule(ctx)
    }}

    /** Queues a deletion. A record created offline and never synced is simply dropped locally. */
    suspend fun enqueueRemove(ctx:Context,row:JSONObject)=withContext(Dispatchers.IO){lock.withLock{
        val db=CrmDatabase.get(ctx);val dao=db.dao()
        val id=row.getString("id")
        db.withTransaction{
            val queued=dao.pendingFor(id)
            val neverSynced=queued.any{it.operation in setOf("save","studio") && it.base.isEmpty() &&
                JSONObject(it.payload).optJSONObject("data")?.optInt("rev",0)==0}
            queued.forEach{pending->
                dao.remove(pending.id)
                if(pending.file.isNotEmpty())File(ctx.filesDir,"recordings/"+pending.file).delete()
            }
            if(!neverSynced){
                val base=queued.firstOrNull{it.base.isNotEmpty()}?.base?:clean(row)
                val rev=JSONObject(base).optInt("rev",row.optInt("rev"))
                dao.enqueue(Pending(UUID.randomUUID().toString(),"remove",JSONObject().put("id",id).put("rev",rev).put("kind",row.optString("kind")).toString(),record=id,base=base))
            }
            dao.deleteRecord(id)
        }
        schedule(ctx);Reminders.schedule(ctx)
    }}

    /** Resolves a conflict: the reapplied payload is based on the server copy and its revision. */
    suspend fun resolve(ctx:Context,pendingId:String,data:JSONObject)=withContext(Dispatchers.IO){lock.withLock{
        val db=CrmDatabase.get(ctx);val dao=db.dao()
        val p=dao.pendingItem(pendingId)?:return@withLock
        val server=p.server.takeIf{it.isNotEmpty()}?.let{JSONObject(it)}
        db.withTransaction{
            val body=if(p.operation=="remove")data else payload(p.operation,data)
            dao.update(p.copy(payload=body.toString(),base=p.server.ifEmpty{p.base},server="",state="",error="",updated=System.currentTimeMillis()))
            if(p.operation!="remove")dao.upsert(listOf(Record(data.getString("id"),data.getString("kind"),Outbox.overlay(server,data).toString())))
        }
        schedule(ctx)
    }}

    /** Discards a queued item and restores the last known server copy in the cache. */
    suspend fun discard(ctx:Context,pendingId:String)=withContext(Dispatchers.IO){lock.withLock{
        val db=CrmDatabase.get(ctx);val dao=db.dao()
        val p=dao.pendingItem(pendingId)?:return@withLock
        db.withTransaction{
            dao.remove(p.id)
            val restore=p.server.ifEmpty{p.base}
            if(p.record.isNotEmpty()){
                if(restore.isNotEmpty()){val j=JSONObject(restore);dao.upsert(listOf(Record(j.getString("id"),j.getString("kind"),restore)))}
                else if(p.operation!="upload")dao.deleteRecord(p.record)
            }
        }
        if(p.file.isNotEmpty())File(ctx.filesDir,"recordings/"+p.file).delete()
    }}

    suspend fun retry(ctx:Context,pendingId:String)=withContext(Dispatchers.IO){lock.withLock{CrmDatabase.get(ctx).dao().clearError(pendingId)};schedule(ctx)}

    /**
     * Session ended (expired, signed out elsewhere, or access revoked). Customer data is removed from the
     * device immediately; unsynced edits stay encrypted and are replayed only if the same employee signs in.
     */
    suspend fun lockOut(ctx:Context,reason:String){
        val db=CrmDatabase.get(ctx)
        Vault(ctx).clear()
        db.dao().clearRecords()
        Reminders.clear(ctx)
        ctx.getSharedPreferences("crm_caller_id",Context.MODE_PRIVATE).edit().clear().apply()
        ctx.getSystemService(android.app.NotificationManager::class.java).cancel(1002)
        Profile.clear(ctx)
        record(ctx,locked=reason)
    }
    /** Explicit "clear local data": removes everything including queued edits and recordings. */
    suspend fun purge(ctx:Context) {
        val db=CrmDatabase.get(ctx)
        db.withTransaction{db.dao().clearOutbox();db.dao().clearRecords()}
        File(ctx.filesDir,"recordings").deleteRecursively()
        Reminders.clear(ctx)
        Profile.clear(ctx)
        ctx.getSharedPreferences("crm_caller_id",Context.MODE_PRIVATE).edit().clear().apply()
        ctx.getSharedPreferences("sync_status",Context.MODE_PRIVATE).edit().clear().apply()
        state.value=SyncState()
        ctx.getSystemService(android.app.NotificationManager::class.java).cancel(1002)
    }
}

class SyncWorker(ctx:Context, params:WorkerParameters):CoroutineWorker(ctx,params) {
    override suspend fun doWork():Result=withContext(Dispatchers.IO) {
        Sync.lock.withLock {
            val ctx=applicationContext
            DataKey.clearUploadTemps(ctx)
            val session=Vault(ctx).load() ?: return@withLock Result.failure()
            if(session.expiry<=System.currentTimeMillis()){
                Sync.lockOut(ctx,"Your session expired. Sign in again to continue; unsynced changes are kept.")
                return@withLock Result.failure()
            }
            Sync.state.value=Sync.state.value.copy(running=true)
            val api=Api(session.origin,session.cookie)
            val db=CrmDatabase.get(ctx);val dao=db.dao()
            try {
                val who=api.auth("status").optJSONObject("user")
                if(who==null){
                    Sync.lockOut(ctx,"Your session ended or your access was changed. Sign in again; unsynced changes are kept on this phone.")
                    return@withLock Result.failure()
                }
                if(who.optString("userId")!=session.identity){
                    Vault(ctx).forget();Sync.purge(ctx);return@withLock Result.failure()
                }
                ctx.getSharedPreferences(Reminders.PREF,Context.MODE_PRIVATE).edit().putString("owner_identity",if(who.optBoolean("owner"))session.identity else "").apply()
                val first=api.snapshot()
                Profile.save(ctx,first.user,first.channels)
                val remote=first.records.associateBy{it.id}.toMutableMap()
                val retentionDays=first.records.firstOrNull{it.id==CrmData.STUDIO_CONFIG_ID}
                    ?.let{runCatching{JSONObject(it.json).getJSONObject("config").getJSONObject("security").optInt("retentionDays",365)}.getOrDefault(365)}
                    ?.coerceIn(30,3650)?:365
                val cutoff=System.currentTimeMillis()-retentionDays*86_400_000L
                for(p in dao.pending())if(p.file.isNotEmpty()&&p.created<cutoff){
                    File(ctx.filesDir,"recordings/"+p.file).delete()
                    dao.error(p.id,"Pending recording was removed by the workspace retention policy.","rejected")
                }
                for(p in dao.pending()){
                    val current=dao.pendingItem(p.id)?:continue
                    if(current.state.isNotEmpty())continue
                    process(ctx,api,dao,current,remote)
                }
                val fresh=api.snapshot()
                Profile.save(ctx,fresh.user,fresh.channels)
                val rows=fresh.records.associateBy{it.id}.toMutableMap()
                db.withTransaction{
                    for(p in dao.pending()){
                        // Conflicts get the freshest server copy for comparison.
                        if(p.state=="conflict" && p.record.isNotEmpty())rows[p.record]?.let{if(p.server!=it.json)dao.update(p.copy(server=it.json))}
                        when(p.operation){
                            "remove"->rows.remove(p.record)
                            "save","studio"->{
                                val data=JSONObject(p.payload).getJSONObject("data")
                                val server=rows[p.record]?.let{JSONObject(it.json)}
                                rows[p.record]=Record(p.record,data.getString("kind"),Outbox.overlay(server,data).toString())
                            }
                        }
                    }
                    dao.clearRecords();dao.upsert(rows.values.toList())
                }
                Sync.record(ctx,success=System.currentTimeMillis(),error="",locked="")
                Reminders.schedule(ctx)
                Result.success()
            }catch(e:ApiError){
                if(e.status==401){
                    Sync.lockOut(ctx,"Your session ended or your access was changed. Sign in again; unsynced changes are kept on this phone.")
                    Result.failure()
                } else {Sync.record(ctx,error=e.message?:"Server error");Result.retry()}
            }catch(e:IOException){Sync.record(ctx,error="Offline or server unreachable. Will retry automatically.");Result.retry()}
            catch(e:Exception){Sync.record(ctx,error=e.message?:"Sync failed");Result.failure()}
            finally{Sync.state.value=Sync.state.value.copy(running=false)}
        }
    }

    private suspend fun process(ctx:Context,api:Api,dao:CrmDao,p:Pending,remote:MutableMap<String,Record>){
        try {
            val payload=JSONObject(p.payload)
            when(p.operation){
                "upload"->{
                    val id=payload.getString("id")
                    val file=File(ctx.filesDir,"recordings/"+p.file)
                    if(!file.isFile)throw ApiError(400,"Local recording is missing")
                    val plain=DataKey.openToTemp(ctx,file,p.extension)
                    try {
                        val review=api.voice(Sync.review("read",id))
                        val audio=review.optJSONObject("audio")
                        if(audio==null){
                            if(review.getInt("version")!=payload.getInt("version"))throw ApiError(409,"Review changed. Discard and reselect recording with consent.")
                            api.upload(id,review.getInt("version"),p.extension,plain)
                        }
                        else if(audio.optString("sha256")!=Sync.hash(plain))throw ApiError(409,"A different recording already exists. Review on web.")
                    } finally { plain.delete() }
                    dao.remove(p.id);file.delete()
                }
                "remove"->{
                    val id=payload.getString("id")
                    val current=remote[id]?.let{Sync.record(it)}
                    if(current!=null){
                        if(current.optInt("rev")!=payload.optInt("rev")){dao.update(p.copy(state="conflict",error="Changed on the server after you deleted it.",server=current.toString(),attempts=p.attempts+1,updated=System.currentTimeMillis()));return}
                        api.remove(id,payload.getInt("rev"))
                        remote.remove(id)
                    }
                    dao.remove(p.id)
                }
                else->{
                    val data=payload.getJSONObject("data");data.remove("pendingSync")
                    val id=data.getString("id")
                    val current=remote[id]?.let{Sync.record(it)}
                    // Creates have stable ids: after a lost response, the record already exists with our values.
                    val already=current!=null && data.keys().asSequence().filter{it !in setOf("rev","created")}.all{Sync.equivalent(current.opt(it),data.opt(it))}
                    if(!already){
                        if(current!=null && current.optInt("rev")!=data.optInt("rev")){
                            dao.update(p.copy(state="conflict",error="Changed on the server since your edit.",server=current.toString(),attempts=p.attempts+1,updated=System.currentTimeMillis()));return
                        }
                        if(current==null && data.optInt("rev")>0)throw ApiError(404,"This record was removed or is no longer assigned to you.")
                        val saved=api.crm(JSONObject().put("op",p.operation).put("data",data)).getJSONArray("saved").getJSONObject(0)
                        remote[id]=Record(id,saved.getString("kind"),saved.toString())
                        // Later queued entries for the same record were made on top of this edit.
                        for(q in dao.pendingFor(id)) if(q.id!=p.id && q.operation!="remove"){
                            val qp=JSONObject(q.payload)
                            Outbox.rebase(qp.getJSONObject("data"),data.optInt("rev"),saved.getInt("rev"))?.let{dao.update(q.copy(payload=qp.put("data",it).toString()))}
                        }
                    }
                    dao.remove(p.id)
                }
            }
        }catch(e:ApiError){
            if(e.status==401)throw e
            if(e.status in 400..499 && e.status!=429){
                val changed=e.message.orEmpty().contains("changed",true)
                dao.error(p.id,e.message?:"Rejected",if(changed)"conflict" else "rejected")
            } else throw e
        }
    }
}
