package com.priority.crm

import android.content.Context
import androidx.room.withTransaction
import androidx.work.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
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

/** [withdrawn] counts unsent changes that were removed because their customer is no longer visible to this employee. */
data class SyncState(val running:Boolean=false,val lastSuccess:Long=0,val lastError:String="",val lockedReason:String="",val withdrawn:Int=0)

object SyncCursorStore {
    private const val PREF="crm_sync_cursor"
    fun get(ctx:Context,scope:String):String?{
        return try{
            val raw=SecurePrefs(ctx,PREF).get("cursor")?:return null
            val j=JSONObject(raw)
            j.optString("cursor").takeIf{j.optString("scope")==scope&&it.isNotBlank()}
        }catch(_:Exception){null}
    }
    fun put(ctx:Context,scope:String,cursor:String){SecurePrefs(ctx,PREF).put("cursor",JSONObject().put("scope",scope).put("cursor",cursor).toString())}
    fun clear(ctx:Context){SecurePrefs(ctx,PREF).clear()}
}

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
    /** For background work, which may run before anything was loaded into memory. */
    fun cached(ctx:Context):JSONObject?=user.value?:SecurePrefs(ctx,"crm_profile").get("user")?.let{try{JSONObject(it)}catch(_:Exception){null}}
    /** The businesses this account may open, as the server last said. */
    data class Business(val id:String,val name:String,val role:String,val active:Boolean)
    fun businesses(u:JSONObject?):List<Business>{
        val a=u?.optJSONArray("businesses")?:return emptyList()
        return (0 until a.length()).mapNotNull{a.optJSONObject(it)}.map{Business(it.optString("id"),it.optString("name"),it.optString("role"),it.optString("status","active")=="active")}.filter{it.id.isNotBlank()}
    }
}

object Sync {
    /** Held for a whole sync and for every change of the signed-in account. It can be held as long as the server takes. */
    val lock=Mutex()
    /**
     * Guards the queue and the cached records. It is never held during a network request, so what an employee saves is
     * stored at once, also while a sync is running. Order: [lock] first, then [store]; never the other way round.
     */
    val store=Mutex()
    /** The queued change that is being sent. New edits of that record go into a separate entry behind it. */
    @Volatile internal var sending:String?=null
    val state=MutableStateFlow(SyncState())
    private val constraints=Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
    fun schedule(ctx:Context) {
        val w=WorkManager.getInstance(ctx)
        w.enqueueUniqueWork("crm-now",ExistingWorkPolicy.APPEND_OR_REPLACE,OneTimeWorkRequestBuilder<SyncWorker>().setConstraints(constraints)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL,30,TimeUnit.SECONDS).build())
        w.enqueueUniquePeriodicWork("crm-periodic",ExistingPeriodicWorkPolicy.KEEP,PeriodicWorkRequestBuilder<SyncWorker>(15,TimeUnit.MINUTES).setConstraints(constraints).build())
    }
    fun cancel(ctx:Context){
        val w=WorkManager.getInstance(ctx)
        w.cancelUniqueWork("crm-now");w.cancelUniqueWork("crm-periodic")
    }
    fun loadState(ctx:Context){
        val p=ctx.getSharedPreferences("sync_status",Context.MODE_PRIVATE)
        state.value=state.value.copy(lastSuccess=p.getLong("last",0),lastError=p.getString("error","").orEmpty(),lockedReason=p.getString("locked","").orEmpty(),withdrawn=p.getInt("withdrawn",0))
    }
    internal fun record(ctx:Context,success:Long?=null,error:String?=null,locked:String?=null){
        val p=ctx.getSharedPreferences("sync_status",Context.MODE_PRIVATE).edit()
        if(success!=null)p.putLong("last",success)
        if(error!=null)p.putString("error",error)
        if(locked!=null)p.putString("locked",locked)
        p.apply()
        state.value=state.value.copy(lastSuccess=success?:state.value.lastSuccess,lastError=error?:state.value.lastError,lockedReason=locked?:state.value.lockedReason)
    }
    /** Tells the employee that unsent work was removed. It names no customer: that is exactly what they may no longer see. */
    fun withdrawn(ctx:Context,more:Int){
        if(more<=0)return
        val n=state.value.withdrawn+more
        ctx.getSharedPreferences("sync_status",Context.MODE_PRIVATE).edit().putInt("withdrawn",n).apply()
        state.value=state.value.copy(withdrawn=n)
    }
    fun withdrawnSeen(ctx:Context){
        ctx.getSharedPreferences("sync_status",Context.MODE_PRIVATE).edit().remove("withdrawn").apply()
        state.value=state.value.copy(withdrawn=0)
    }

    /**
     * Opens a business on this phone. The caller holds [lock]. The records, AI Voice copy and permissions of the one
     * before are removed; its unsent changes stay encrypted under their own business and wait until it is opened again.
     */
    suspend fun open(ctx:Context,next:Session,user:JSONObject?=null){
        val dao=CrmDatabase.get(ctx).dao()
        store.withLock{
            Vault(ctx).save(next)
            SyncCursorStore.clear(ctx)
            dao.clearRecords();dao.clearVoice()
        }
        Profile.clear(ctx);if(user!=null)Profile.save(ctx,user,JSONArray())
        Reminders.forgetBusiness(ctx)
        ctx.getSystemService(android.app.NotificationManager::class.java).cancel(1002)
        state.value=state.value.copy(lastSuccess=0)
        record(ctx,success=0,error="")
    }
    /**
     * Learns which business this account works in, once. Older versions of the app did not know businesses, so what they
     * queued for this employee now belongs to it. A CRM server that does not know businesses either changes nothing.
     */
    internal suspend fun settle(ctx:Context,session:Session,owner:Boolean):Session{
        if(session.business.isNotEmpty())return session
        val answer=try{Api(session.copy(business=if(owner)"main" else "")).crm(JSONObject().put("op","access"))}
            catch(e:ApiError){if(e.status!=400||e.businessClosed)throw e;return session}
        val business=if(answer.isNull("business"))"" else answer.optString("business")
        if(business.isEmpty())return session
        val next=session.copy(business=business)
        store.withLock{
            val dao=CrmDatabase.get(ctx).dao()
            dao.moveScope(WorkspaceBinding.scope(session),WorkspaceBinding.scope(next))
            dao.moveCaptures(WorkspaceBinding.scope(session),WorkspaceBinding.scope(next))
            // What is cached may come from all businesses together, so it is loaded again.
            dao.clearVoice();SyncCursorStore.clear(ctx)
            Vault(ctx).save(next)
        }
        return next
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
    suspend fun enqueue(ctx:Context,data:JSONObject,op:String="save")=withContext(Dispatchers.IO){store.withLock{
        val session=requireNotNull(Vault(ctx).load()){"Sign in again"}
        val scope=WorkspaceBinding.scope(session)
        val db=CrmDatabase.get(ctx);val dao=db.dao()
        val id=data.getString("id");val kind=data.getString("kind")
        db.withTransaction{
            val cached=dao.get(id)
            val existing=dao.pendingFor(id).lastOrNull{it.operation==op}
            if(existing!=null&&existing.id!=sending){
                require(existing.ownerScope==scope){"This queued change belongs to another CRM workspace or employee."}
                val payload=JSONObject(existing.payload)
                payload.put("data",Outbox.coalesce(payload.getJSONObject("data"),data))
                // Correcting what the server refused is a new attempt. A conflict still needs its decision first.
                val again=existing.state=="rejected"
                dao.update(existing.copy(payload=payload.toString(),state=if(again)"" else existing.state,error=if(again)"" else existing.error,updated=System.currentTimeMillis()))
            }else{
                val base=existing?.base?:cached?.let{JSONObject(it.json)}?.takeUnless{it.optBoolean("pendingSync")}?.let(::clean).orEmpty()
                dao.enqueue(Pending(UUID.randomUUID().toString(),op,payload(op,data).toString(),record=id,base=base,ownerScope=scope))
            }
            val server=cached?.let{JSONObject(it.json)}
            dao.upsert(listOf(Record(id,kind,Outbox.overlay(server,data).toString())))
        }
        schedule(ctx);Reminders.schedule(ctx)
    }}

    /**
     * Completes a call that is already saved: that it ended, how long it took, how far its recording is. It needs no
     * revision, because the server only lets it move forward, so it can never end in a conflict.
     */
    suspend fun enqueueCall(ctx:Context,id:String,patch:JSONObject)=withContext(Dispatchers.IO){store.withLock{
        val scope=WorkspaceBinding.scope(requireNotNull(Vault(ctx).load()){"Sign in again"})
        val db=CrmDatabase.get(ctx);val dao=db.dao()
        db.withTransaction{
            val cached=dao.get(id)?.let{JSONObject(it.json)}
            val waiting=dao.pendingFor(id).lastOrNull{it.operation=="call"&&it.id!=sending&&it.ownerScope==scope}
            if(waiting!=null){
                val body=JSONObject(waiting.payload)
                dao.update(waiting.copy(payload=body.put("data",Outbox.joinCall(body.getJSONObject("data"),patch)).toString(),state="",error="",updated=System.currentTimeMillis()))
            }else dao.enqueue(Pending(UUID.randomUUID().toString(),"call",payload("call",JSONObject(patch.toString()).put("id",id)).toString(),record=id,
                base=cached?.takeUnless{it.optBoolean("pendingSync")}?.let(::clean).orEmpty(),ownerScope=scope))
            cached?.let{dao.upsert(listOf(Record(id,"call",Outbox.overlayCall(it,patch).toString())))}
        }
        schedule(ctx)
    }}

    /** Queues a deletion. A record created offline and never synced is simply dropped locally. */
    suspend fun enqueueRemove(ctx:Context,row:JSONObject)=withContext(Dispatchers.IO){store.withLock{
        val session=requireNotNull(Vault(ctx).load()){"Sign in again"}
        val scope=WorkspaceBinding.scope(session)
        val db=CrmDatabase.get(ctx);val dao=db.dao()
        val id=row.getString("id")
        db.withTransaction{
            val queued=dao.pendingFor(id)
            require(queued.all{it.ownerScope==scope}){"This queued change belongs to another CRM workspace or employee."}
            val neverSynced=queued.any{it.operation in setOf("save","studio") && it.base.isEmpty() && it.id!=sending &&
                JSONObject(it.payload).optJSONObject("data")?.optInt("rev",0)==0}
            // One that is on its way to the server may already have arrived, so it is deleted there as well.
            val sent=queued.any{it.id==sending}
            queued.forEach{pending->
                dao.remove(pending.id)
                if(pending.file.isNotEmpty())File(ctx.filesDir,"recordings/"+pending.file).delete()
            }
            if(!neverSynced||sent){
                val base=queued.firstOrNull{it.base.isNotEmpty()}?.base?:clean(row)
                val rev=JSONObject(base).optInt("rev",row.optInt("rev"))
                dao.enqueue(Pending(UUID.randomUUID().toString(),"remove",JSONObject().put("id",id).put("rev",rev).put("kind",row.optString("kind")).toString(),record=id,base=base,ownerScope=scope))
            }
            dao.deleteRecord(id)
        }
        schedule(ctx);Reminders.schedule(ctx)
    }}

    /** Claims a queued change for sending, with everything typed so far. Null when it is gone or needs a decision first. */
    internal suspend fun claim(ctx:Context,pendingId:String):Pending? = store.withLock{
        val p=CrmDatabase.get(ctx).dao().pendingItem(pendingId)?.takeIf{it.state.isEmpty()}
        sending=p?.id
        p
    }
    /** The change arrived. Edits made meanwhile were made on top of it, so they continue from what the server saved. */
    internal suspend fun delivered(ctx:Context,p:Pending,sent:JSONObject,saved:JSONObject)=store.withLock{
        val db=CrmDatabase.get(ctx);val dao=db.dao()
        db.withTransaction{
            // The record on the phone moves to the saved revision at once. Otherwise the next edit would look like a conflict.
            var shown:JSONObject?=saved
            for(q in dao.pendingFor(p.record))if(q.id!=p.id&&q.operation!="upload"){
                val body=JSONObject(q.payload)
                if(q.operation=="remove"){
                    shown=null
                    if(body.optInt("rev")==sent.optInt("rev"))dao.update(q.copy(payload=body.put("rev",saved.getInt("rev")).toString(),base=saved.toString()))
                }else if(q.operation=="call"){
                    shown=shown?.let{Outbox.overlayCall(it,body.getJSONObject("data"))};dao.update(q.copy(base=saved.toString()))
                }else Outbox.rebase(body.getJSONObject("data"),sent.optInt("rev"),saved.getInt("rev"))?.let{shown=Outbox.overlay(saved,it);dao.update(q.copy(payload=body.put("data",it).toString(),base=saved.toString()))}
            }
            shown?.let{dao.upsert(listOf(Record(p.record,saved.getString("kind"),it.toString())))}
            dao.remove(p.id)
        }
        sending=null
    }
    /** Ends sending. If it did not arrive, edits made meanwhile join it again: one waiting change per record. */
    internal suspend fun release(ctx:Context,p:Pending)=store.withLock{
        sending=null
        val db=CrmDatabase.get(ctx);val dao=db.dao()
        if(p.operation in setOf("save","studio"))db.withTransaction{
            val first=dao.pendingItem(p.id)?:return@withTransaction
            val later=dao.pendingFor(p.record).filter{it.id!=p.id&&it.operation==p.operation}
            if(later.isEmpty())return@withTransaction
            val body=JSONObject(first.payload);var data=body.getJSONObject("data")
            later.forEach{data=Outbox.coalesce(data,JSONObject(it.payload).getJSONObject("data"));dao.remove(it.id)}
            dao.update(first.copy(payload=body.put("data",data).toString(),updated=System.currentTimeMillis()))
        }
    }

    /** Resolves a conflict: the reapplied payload is based on the server copy and its revision. */
    suspend fun resolve(ctx:Context,pendingId:String,data:JSONObject)=withContext(Dispatchers.IO){store.withLock{
        val scope=Vault(ctx).scopeId()?:error("Sign in again")
        val db=CrmDatabase.get(ctx);val dao=db.dao()
        val p=dao.pendingItem(pendingId)?:return@withLock
        require(p.ownerScope==scope){"This queued change belongs to another CRM workspace or employee."}
        // A recording has no fields to combine. It can be tried again or discarded.
        require(p.operation!="upload"){"A recording cannot be merged. Try it again or discard it."}
        val server=p.server.takeIf{it.isNotEmpty()}?.let{JSONObject(it)}
        db.withTransaction{
            val body=if(p.operation=="remove")data else payload(p.operation,data)
            dao.update(p.copy(payload=body.toString(),base=p.server.ifEmpty{p.base},server="",state="",error="",updated=System.currentTimeMillis()))
            if(p.operation!="remove")dao.upsert(listOf(Record(data.getString("id"),data.getString("kind"),Outbox.overlay(server,data).toString())))
        }
        schedule(ctx)
    }}

    /** Discards a queued item and restores the last known server copy in the cache. */
    suspend fun discard(ctx:Context,pendingId:String)=withContext(Dispatchers.IO){store.withLock{
        val session=Vault(ctx).load()?:error("Sign in again");val scope=WorkspaceBinding.scope(session)
        val db=CrmDatabase.get(ctx);val dao=db.dao()
        val p=dao.pendingItem(pendingId)?:return@withLock
        require(WorkspaceBinding.sameEmployee(p.ownerScope,session)){"This queued change belongs to another CRM workspace or employee."}
        require(p.id!=sending){"This change is being sent right now. Try again in a moment."}
        db.withTransaction{
            dao.remove(p.id)
            val restore=p.server.ifEmpty{p.base}
            // The copy of another business is never put next to the open one.
            if(p.record.isNotEmpty()&&p.ownerScope==scope){
                if(restore.isNotEmpty()){val j=JSONObject(restore);dao.upsert(listOf(Record(j.getString("id"),j.getString("kind"),restore)))}
                else if(p.operation !in setOf("upload","call"))dao.deleteRecord(p.record)
            }
        }
        if(p.file.isNotEmpty())File(ctx.filesDir,"recordings/"+p.file).delete()
        if(p.operation=="upload")dao.captureState(p.record,CaptureState.CLOSED,"Discarded on the phone.")
    }}

    suspend fun retry(ctx:Context,pendingId:String)=withContext(Dispatchers.IO){store.withLock{
        val scope=Vault(ctx).scopeId()?:error("Sign in again")
        val dao=CrmDatabase.get(ctx).dao();val p=dao.pendingItem(pendingId)?:return@withLock
        require(p.ownerScope==scope){"This queued change belongs to another CRM workspace or employee."}
        dao.clearError(pendingId)
    };schedule(ctx)}

    /**
     * Session ended (expired, signed out elsewhere, or access revoked). Customer data is removed from the
     * device immediately; unsynced edits stay encrypted and are replayed only if the same employee signs in.
     */
    suspend fun lockOut(ctx:Context,reason:String){
        val db=CrmDatabase.get(ctx)
        store.withLock{
            Vault(ctx).clear()
            // A cursor is only valid for the cache it describes. Lockout clears that cache.
            SyncCursorStore.clear(ctx)
            db.dao().clearRecords();db.dao().clearVoice()
        }
        Reminders.clear(ctx)
        ctx.getSharedPreferences("crm_caller_id",Context.MODE_PRIVATE).edit().clear().apply()
        ctx.getSystemService(android.app.NotificationManager::class.java).cancel(1002)
        Profile.clear(ctx)
        record(ctx,locked=reason)
    }
    /** Explicit "clear local data": removes everything including queued edits and recordings. */
    suspend fun purge(ctx:Context) {
        cancel(ctx)
        val db=CrmDatabase.get(ctx)
        store.withLock{
            db.withTransaction{db.dao().clearOutbox();db.dao().clearRecords();db.dao().clearVoice();db.dao().clearCaptures()}
            File(ctx.filesDir,"recordings").deleteRecursively()
        }
        SyncCursorStore.clear(ctx)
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
            var session=Vault(ctx).load() ?: return@withLock Result.failure()
            if(session.expiry<=System.currentTimeMillis()){
                Sync.lockOut(ctx,"Your session expired. Sign in again to continue; unsynced changes are kept.")
                return@withLock Result.failure()
            }
            Sync.state.value=Sync.state.value.copy(running=true)
            try {
                val db=CrmDatabase.get(ctx);val dao=db.dao()
                if(Vault(ctx).lastScope()!=null && Vault(ctx).lastScope()!=WorkspaceBinding.scope(session)){
                    Sync.lockOut(ctx,"Local CRM workspace changed. Sign in again to verify this account.")
                    return@withLock Result.failure()
                }
                val who=Api(session).auth("status").optJSONObject("user")
                if(who==null){
                    Sync.lockOut(ctx,"Your session ended or your access was changed. Sign in again; unsynced changes are kept on this phone.")
                    return@withLock Result.failure()
                }
                if(who.optString("userId")!=session.identity){
                    Vault(ctx).forget();Sync.purge(ctx);return@withLock Result.failure()
                }
                ctx.getSharedPreferences(Reminders.PREF,Context.MODE_PRIVATE).edit().putString("owner_identity",if(who.optBoolean("owner"))session.identity else "").apply()
                session=Sync.settle(ctx,session,who.optBoolean("owner"))
                val api=Api(session);val activeScope=WorkspaceBinding.scope(session)
                val pull=pull(api,dao,activeScope)
                val remote=pull.records
                Profile.save(ctx,pull.user,pull.channels);PasswordReminder.follow(ctx)
                val retentionDays=CrmData.settings(remote.values.filter{it.kind=="studio_config"},CrmData.STUDIO_CONFIG_ID){it.id}
                    ?.let{runCatching{RecordingPolicy.from(JSONObject(it.json).getJSONObject("config")).audioDays}.getOrDefault(365)}?:365
                RecordingRetention.persist(ctx,activeScope,retentionDays)
                val cutoff=System.currentTimeMillis()-retentionDays*86_400_000L
                for(p in dao.pending())if(p.ownerScope==activeScope&&p.file.isNotEmpty()&&p.created<cutoff){
                    File(ctx.filesDir,"recordings/"+p.file).delete()
                    dao.error(p.id,"Pending recording was removed by the workspace retention policy.","rejected")
                }
                for(id in pull.revoked){
                    for(p in dao.pendingFor(id))if(p.ownerScope==activeScope)withdraw(ctx,dao,p)
                    remote.remove(id)
                }
                purgeNoLongerVisiblePending(ctx,dao,activeScope,remote)
                val beforePending=dao.pending().filter{it.ownerScope==activeScope&&it.state.isEmpty()}.map{it.id}
                for(p in dao.pending()){
                    if(p.state.isNotEmpty())continue
                    if(p.ownerScope!=activeScope){
                        // Work for another business of this employee waits until that one is opened.
                        if(WorkspaceBinding.sameEmployee(p.ownerScope,session))continue
                        dao.error(p.id,"Queued change is not bound to this CRM workspace and employee. Clear local data or sign back into its original account.","rejected")
                        continue
                    }
                    val current=Sync.claim(ctx,p.id)?:continue
                    try{process(ctx,api,dao,current,remote)}finally{withContext(NonCancellable){Sync.release(ctx,current)}}
                }
                val changed=beforePending.any{dao.pendingItem(it)==null}
                var cursor=pull.cursor
                if(pull.reset||changed){
                    val after=pullDelta(api,cursor,remote,activeScope)
                    cursor=after.cursor
                    Profile.save(ctx,after.user,after.channels)
                    if(after.reset)purgeNoLongerVisiblePending(ctx,dao,activeScope,remote)
                    for(id in after.revoked){
                        for(p in dao.pendingFor(id))if(p.ownerScope==activeScope)withdraw(ctx,dao,p)
                        remote.remove(id)
                    }
                }
                val rows=remote.toMutableMap()
                Sync.store.withLock{db.withTransaction{
                    for(p in dao.pending()){
                        if(p.ownerScope!=activeScope)continue
                        if(p.state=="conflict" && p.record.isNotEmpty())rows[p.record]?.let{if(p.server!=it.json)dao.update(p.copy(server=it.json))}
                        when(p.operation){
                            "remove"->rows.remove(p.record)
                            "save","studio"->{
                                val data=runCatching{JSONObject(p.payload).getJSONObject("data")}.getOrNull()?:continue
                                val server=rows[p.record]?.let{JSONObject(it.json)}
                                rows[p.record]=Record(p.record,data.getString("kind"),Outbox.overlay(server,data).toString())
                            }
                            "call"->rows[p.record]?.let{r->
                                val data=runCatching{JSONObject(p.payload).getJSONObject("data")}.getOrNull()?:return@let
                                rows[p.record]=Record(r.id,r.kind,Outbox.overlayCall(JSONObject(r.json),data).toString())
                            }
                        }
                    }
                    dao.clearRecords();dao.upsert(rows.values.toList())
                }}
                SyncCursorStore.put(ctx,activeScope,cursor)
                AiVoice.refresh(ctx,api,activeScope,Access.from(Profile.user.value,session.identity),
                    CrmData.settings(remote.values.filter{it.kind=="studio_config"},CrmData.STUDIO_CONFIG_ID){it.id}?.let{JSONObject(it.json).optJSONObject("config")},accessChanged=pull.reset||pull.revoked.isNotEmpty())
                Sync.record(ctx,success=System.currentTimeMillis(),error="",locked="")
                Reminders.schedule(ctx)
                try{AutoCallCapture.run(ctx,CrmData(rows.values.map{JSONObject(it.json)}),session,Access.from(Profile.user.value,session.identity).can("calls","create"))}
                catch(e:Exception){if(e is kotlinx.coroutines.CancellationException)throw e/* The call list is not needed for syncing. */}
                Reminders.announce(ctx,rows.values.filter{it.kind=="notification"}.map{JSONObject(it.json)})
                Result.success()
            }catch(e:ApiError){
                if(e.businessClosed){
                    // Its data leaves the phone at once. What was not sent stays encrypted and is never shown elsewhere.
                    if(session.business.isEmpty())Sync.lockOut(ctx,e.message.orEmpty())
                    else{Sync.open(ctx,session.copy(business=""));Sync.record(ctx,error=e.message);Sync.schedule(ctx)}
                    Result.success()
                } else if(e.status==401){
                    Sync.lockOut(ctx,"Your session ended or your access was changed. Sign in again; unsynced changes are kept on this phone.")
                    Result.failure()
                } else {Sync.record(ctx,error=e.message?:"Server error");Result.retry()}
            }catch(e:IOException){Sync.record(ctx,error="Offline or server unreachable. Will retry automatically.");Result.retry()}
            catch(e:DataKeyUnavailable){Sync.record(ctx,error=e.message);Result.retry()}
            catch(e:Exception){Sync.record(ctx,error=e.message?:"Sync failed");Result.failure()}
            finally{Sync.state.value=Sync.state.value.copy(running=false)}
        }
    }

    private data class Pull(val records:MutableMap<String,Record>,val cursor:String,val reset:Boolean,val revoked:Set<String>,val user:JSONObject?,val channels:JSONArray?)
    private fun addRecords(target:MutableMap<String,Record>,j:JSONObject){
        val rows=j.optJSONArray("records")?:JSONArray()
        for(i in 0 until rows.length()){
            val row=rows.getJSONObject(i);target[row.getString("id")]=Record(row.getString("id"),row.getString("kind"),row.toString())
        }
    }
    private fun applyDelta(target:MutableMap<String,Record>,j:JSONObject):Set<String>{
        addRecords(target,j)
        val removed=j.optJSONArray("removed")?:JSONArray()
        for(i in 0 until removed.length())target.remove(removed.getString(i))
        val revoked=j.optJSONArray("revoked")?:JSONArray()
        val ids=(0 until revoked.length()).map{revoked.getString(it)}.toSet()
        ids.forEach(target::remove)
        return ids
    }
    private fun nextPage(page:JSONObject,after:String):String{
        if(page.isNull("next"))return ""
        val next=page.optString("next")
        require(next.isNotBlank()&&next>after){"Server returned a non-advancing snapshot page."}
        return next
    }
    private suspend fun purgeNoLongerVisiblePending(ctx:Context,dao:CrmDao,scope:String,remote:Map<String,Record>){
        for(p in dao.pending())if(p.ownerScope==scope&&p.record.isNotEmpty()&&p.record !in remote&&p.base.isNotBlank())withdraw(ctx,dao,p)
    }
    /** Removes an unsent change of a customer this employee may no longer see, and lets them know that it happened. */
    private suspend fun withdraw(ctx:Context,dao:CrmDao,p:Pending){
        if(p.file.isNotEmpty())File(ctx.filesDir,"recordings/"+p.file).delete()
        dao.remove(p.id)
        if(p.operation!="remove")Sync.withdrawn(ctx,1)
    }
    private suspend fun pull(api:Api,dao:CrmDao,scope:String):Pull{
        val saved=SyncCursorStore.get(applicationContext,scope)
        var page=api.syncPage(saved)
        var reset=page.optBoolean("reset")
        val cursor=page.getString("cursor")
        // Records and queue are read together, so that an edit made in between is not taken for the server's copy.
        val (cached,waiting)=Sync.store.withLock{dao.allRecords() to dao.pending()}
        val remote=if(reset)mutableMapOf() else cached.associateBy{it.id}.toMutableMap()
        if(!reset){
            for(p in waiting)if(p.ownerScope==scope){
                if(p.state=="conflict"&&p.server.isNotBlank())remote[p.record]=Record(p.record,JSONObject(p.server).optString("kind"),p.server)
                else if(p.operation=="call"){if(p.base.isNotBlank())remote[p.record]=Record(p.record,"call",p.base)}
                else if(p.operation in setOf("save","studio","remove")){
                    if(p.base.isNotBlank()){val base=JSONObject(p.base);remote[p.record]=Record(p.record,base.optString("kind"),p.base)}else remote.remove(p.record)
                }
            }
        }
        val revoked=mutableSetOf<String>()
        var next=nextPage(page,"")
        var currentCursor=cursor
        if(reset){
            addRecords(remote,page)
            while(next.isNotBlank()){
                page=api.syncPage(cursor,after=next,snapshot=true)
                addRecords(remote,page)
                next=nextPage(page,next)
            }
        }else{
            revoked+=applyDelta(remote,page)
            while(page.optBoolean("more")){
                page=api.syncPage(currentCursor)
                currentCursor=page.getString("cursor")
                if(page.optBoolean("reset")){
                    reset=true;remote.clear();revoked.clear();addRecords(remote,page)
                    next=nextPage(page,"")
                    while(next.isNotBlank()){
                        page=api.syncPage(currentCursor,after=next,snapshot=true);addRecords(remote,page);next=nextPage(page,next)
                    }
                    break
                }
                revoked+=applyDelta(remote,page)
            }
        }
        return Pull(remote,currentCursor,reset,revoked,page.optJSONObject("user"),page.optJSONArray("channels"))
    }
    private suspend fun pullDelta(api:Api,cursor:String,remote:MutableMap<String,Record>,scope:String):Pull{
        var current=cursor
        var page=api.syncPage(current)
        val revoked=mutableSetOf<String>()
        var reset=page.optBoolean("reset")
        if(reset){
            remote.clear();addRecords(remote,page)
            var next=nextPage(page,"")
            while(next.isNotBlank()){
                page=api.syncPage(current,after=next,snapshot=true);addRecords(remote,page);next=nextPage(page,next)
            }
            return Pull(remote,current,true,revoked,page.optJSONObject("user"),page.optJSONArray("channels"))
        }
        do{
            current=page.getString("cursor")
            revoked+=applyDelta(remote,page)
            if(page.optBoolean("more")){
                page=api.syncPage(current)
                if(page.optBoolean("reset")){
                    reset=true;remote.clear();revoked.clear();addRecords(remote,page)
                    var next=nextPage(page,"")
                    while(next.isNotBlank()){
                        page=api.syncPage(page.getString("cursor"),after=next,snapshot=true);addRecords(remote,page);next=nextPage(page,next)
                    }
                    current=page.getString("cursor");break
                }
            } else break
        }while(true)
        return Pull(remote,current,reset,revoked,page.optJSONObject("user"),page.optJSONArray("channels"))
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
                        val sha=Sync.hash(plain);val wanted=payload.optInt("version",-1)
                        if(audio==null){
                            if(wanted>=0&&review.getInt("version")!=wanted)throw ApiError(409,"Review changed. Discard and reselect recording with consent.")
                            val stored=api.sendRecording(id,review.getInt("version"),p.extension,plain,sha,payload).optJSONObject("audio")?.optString("sha256").orEmpty()
                            // The copy on the phone goes only after the server named exactly this file.
                            if(stored!=sha)throw IOException("The server did not confirm the recording")
                        }
                        else if(audio.optString("sha256")!=sha)throw ApiError(409,"A different recording already exists. Review on web.")
                    } finally { plain.delete() }
                    dao.remove(p.id);file.delete();dao.captureState(id,CaptureState.UPLOADED)
                }
                "call"->{
                    val saved=api.crm(payload).getJSONArray("saved").getJSONObject(0)
                    remote[p.record]=Record(p.record,"call",saved.toString())
                    Sync.delivered(ctx,p,JSONObject().put("rev",-1),saved)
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
                    // A new call has an id only this phone knows. Finding it means that it arrived.
                    val already=current!=null && (data.optString("kind")=="call"&&data.optInt("rev")==0 || data.keys().asSequence().filter{it !in setOf("rev","created","at")}.all{Sync.equivalent(current.opt(it),data.opt(it))})
                    var stored=current
                    if(!already){
                        if(current!=null && current.optInt("rev")!=data.optInt("rev")){
                            dao.update(p.copy(state="conflict",error="Changed on the server since your edit.",server=current.toString(),attempts=p.attempts+1,updated=System.currentTimeMillis()));return
                        }
                        if(current==null && data.optInt("rev")>0)throw ApiError(404,"This record was removed or is no longer assigned to you.")
                        val saved=api.crm(JSONObject().put("op",p.operation).put("data",data)).getJSONArray("saved").getJSONObject(0)
                        remote[id]=Record(id,saved.getString("kind"),saved.toString())
                        stored=saved
                    }
                    Sync.delivered(ctx,p,data,stored!!)
                }
            }
        }catch(e:ApiError){
            if(e.status==401)throw e
            if(e.businessClosed)throw e
            if(e.status in 400..499 && e.status!=429){
                val changed=e.message.orEmpty().contains("changed",true)
                // Somebody else was faster. Such a change is simply sent again.
                if(changed&&p.operation=="call")return
                dao.error(p.id,e.message?:"Rejected",if(changed)"conflict" else "rejected")
            } else throw e
        }catch(e:org.json.JSONException){
            // One damaged entry must not stop all the others.
            dao.error(p.id,"This change could not be read. Discard it and enter it again.","rejected")
        }
    }
}
