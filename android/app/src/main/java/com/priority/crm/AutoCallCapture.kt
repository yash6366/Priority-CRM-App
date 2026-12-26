package com.priority.crm

import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import androidx.room.withTransaction
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

/**
 * Follows calls with CRM customers: the call is saved before the dialer opens, completed from the phone's call list, and
 * joined with the recording the dialer made. Nothing about other calls is stored or sent. No sound is copied before
 * the employee confirmed that the customer agreed, and a recording that leaves a doubt waits for the employee.
 */
object AutoCallCapture {
    /** One round at a time. It is taken before the locks of [Sync], never after them. */
    val lock=Mutex()
    private const val PREFS="crm_auto_call_capture_"
    private const val DAY=86_400_000L
    // The switches and seen-recording markers belong to one employee at one CRM, in all of their businesses: it is the
    // same phone and the same call list. How far the list was read is kept for each business.
    private fun prefs(ctx:Context):SecurePrefs = prefs(ctx,Vault(ctx).load()?.let{WorkspaceBinding.account(it)}.orEmpty())
    private fun prefs(ctx:Context,scope:String):SecurePrefs {
        val suffix=if(scope.isBlank())"signed_out" else java.security.MessageDigest.getInstance("SHA-256")
            .digest(scope.toByteArray()).take(12).joinToString(""){"%02x".format(it)}
        return SecurePrefs(ctx,PREFS+suffix)
    }
    fun logEnabled(ctx:Context)=prefs(ctx).get("log_enabled")=="yes"
    fun audioEnabled(ctx:Context)=prefs(ctx).get("audio_enabled")=="yes"
    fun setLogEnabled(ctx:Context,on:Boolean){prefs(ctx).put("log_enabled",if(on)"yes" else "no");if(on)prefs(ctx).put("cursor",System.currentTimeMillis().toString())}
    fun setAudioEnabled(ctx:Context,on:Boolean){prefs(ctx).put("audio_enabled",if(on)"yes" else "no")}
    fun simChoice(ctx:Context)=prefs(ctx).get("sim").orEmpty()
    fun setSimChoice(ctx:Context,id:String){prefs(ctx).put("sim",id)}
    private fun granted(ctx:Context,p:String)=ctx.checkSelfPermission(p)==PackageManager.PERMISSION_GRANTED
    fun canReadLog(ctx:Context)=BuildConfig.CALL_LOG_ENABLED&&logEnabled(ctx)&&granted(ctx,android.Manifest.permission.READ_CALL_LOG)
    fun canReadAudio(ctx:Context)=canReadLog(ctx)&&audioEnabled(ctx)&&granted(ctx,audioPermission())
    fun audioPermission()=if(android.os.Build.VERSION.SDK_INT>=33)android.Manifest.permission.READ_MEDIA_AUDIO else android.Manifest.permission.READ_EXTERNAL_STORAGE

    private fun sim(s:Phone.Sim)=JSONObject().put("slot",s.slot).put("label",s.label.take(60))
    /** Saves the call before the dialer opens, so that it is known even if the app is closed meanwhile. Returns its id. */
    suspend fun begin(ctx:Context,lead:String,number:String,sim:Phone.Sim?,agreed:Boolean,now:Long=System.currentTimeMillis()):String {
        val scope=WorkspaceBinding.scope(requireNotNull(Vault(ctx).load()){"Sign in again"})
        val id=UUID.randomUUID().toString();val normal=Rules.phone(number)
        CrmDatabase.get(ctx).dao().putCapture(Capture(id,scope,lead,normal,"Outgoing",now,CaptureState.DIALLING,if(agreed)now else 0))
        val session=JSONObject().put("state","dialling").put("number",normal).put("startedAt",now).put("source","app")
        if(sim!=null)session.put("simWanted",sim(sim))
        try{Sync.enqueue(ctx,JSONObject().put("id",id).put("kind","call").put("lead",lead).put("direction","Outgoing").put("outcome","Dialling").put("minutes",0).put("note","")
            .put("session",session).put("at",now).put("created",now))}
        catch(e:Exception){CrmDatabase.get(ctx).dao().removeCapture(id);throw e}
        return id
    }
    /** The dialer did not open, so there was no call. */
    suspend fun cancel(ctx:Context,id:String){
        val dao=CrmDatabase.get(ctx).dao()
        dao.get(id)?.let{Sync.enqueueRemove(ctx,JSONObject(it.json))};dao.removeCapture(id)
    }
    /** The employee says how it went, on a phone or in a version of the app that cannot read the call list. */
    suspend fun finish(ctx:Context,id:String,outcome:String?,minutes:Double,note:String)=lock.withLock{
        val dao=CrmDatabase.get(ctx).dao();val c=mine(ctx,id)
        require(c.state in setOf(CaptureState.DIALLING,CaptureState.NOT_PLACED)){"This call is already completed."}
        if(outcome==null){notPlaced(ctx,dao,c);return@withLock}
        val seconds=(minutes*60).toLong()
        val session=JSONObject().put("state","ended").put("startedAt",c.started).put("endedAt",minOf(System.currentTimeMillis(),c.started+seconds*1000))
        val state=if(seconds>0)"unavailable" else CaptureState.CLOSED
        // No date: that comes only from the call list, should it become readable.
        dao.putCapture(c.copy(state=state,duration=seconds,reason=if(seconds>0)NO_IMPORT else ""))
        Sync.enqueueCall(ctx,id,JSONObject().put("session",session).put("outcome",outcome).put("minutes",minutes).put("note",note).also{if(seconds>0)it.put("recording",recording("unavailable",NO_IMPORT))})
    }
    private const val NO_IMPORT="This phone or app version cannot import it. Attach or share it by hand."
    private suspend fun notPlaced(ctx:Context,dao:CrmDao,c:Capture){
        dao.putCapture(c.copy(state=CaptureState.NOT_PLACED))
        Sync.enqueueCall(ctx,c.id,JSONObject().put("session",JSONObject().put("state","not_placed")).put("outcome","Not placed"))
    }
    private suspend fun mine(ctx:Context,id:String):Capture {
        val c=requireNotNull(CrmDatabase.get(ctx).dao().capture(id)){"This call is no longer followed on this phone."}
        require(c.ownerScope==Vault(ctx).scopeId()){"Open the business of this call first."}
        return c
    }
    private fun recording(state:String,reason:String="",source:RecordingSource=RecordingSource.NATIVE)=JSONObject().put("state",state).put("reason",reason).put("source",source.key)
    private suspend fun move(ctx:Context,dao:CrmDao,c:Capture,state:String,reason:String="",candidates:List<Candidate> = emptyList()){
        val list=if(candidates.isEmpty())"" else Candidate.write(candidates)
        if(c.state==state&&c.reason==reason&&c.candidates==list)return
        dao.putCapture(c.copy(state=state,reason=reason,candidates=list))
        val told=if(state==CaptureState.CLOSED)"unavailable" else state
        if(c.state!=state||c.reason!=reason)Sync.enqueueCall(ctx,c.id,JSONObject().put("recording",recording(told,reason)))
    }

    /** The customer was told and agreed, or did not. [index] names the file when several were possible. */
    suspend fun authorize(ctx:Context,id:String,agreed:Boolean,index:Int=0)=lock.withLock{
        val dao=CrmDatabase.get(ctx).dao();val c=mine(ctx,id)
        if(!agreed){move(ctx,dao,c,CaptureState.CLOSED,"The customer did not agree.");return@withLock}
        val file=requireNotNull(Candidate.read(c.candidates).getOrNull(index)){"The recording is no longer listed. Attach it by hand."}
        take(ctx,dao,c.copy(consentAt=System.currentTimeMillis()),file,if(c.state=="pending_confirmation")"employee" else "auto")
    }
    /** None of the files is this call. */
    suspend fun dismiss(ctx:Context,id:String)=lock.withLock{move(ctx,CrmDatabase.get(ctx).dao(),mine(ctx,id),CaptureState.CLOSED,"The employee found no recording of this call.")}
    /** A call from the list whose number belongs to several customers. An empty [lead] leaves it out of the CRM. */
    suspend fun chooseLead(ctx:Context,id:String,lead:String)=lock.withLock{
        val dao=CrmDatabase.get(ctx).dao();val c=mine(ctx,id);require(c.state==CaptureState.CHOOSE_LEAD)
        if(lead.isEmpty())dao.putCapture(c.copy(state=CaptureState.CLOSED))
        else log(ctx,dao,c.copy(lead=lead),HistoryCall(c.date,c.duration,c.direction,c.reason,c.number))
    }

    /** Copies the file encrypted into the app and queues it. Only here does sound leave the dialer's folder. */
    private suspend fun take(ctx:Context,dao:CrmDao,c:Capture,file:Candidate,match:String){
        store(ctx,c.id,Uri.parse(file.uri),RecordingSource.NATIVE,match,c.consentAt,c.copy(state="pending_upload",reason="",candidates=""))
        val p=prefs(ctx,c.ownerScope.substringBefore('.'));val seen=readJson(p.get("seen_assets"))
        seen.put(file.key);while(seen.length()>400)seen.remove(0)
        p.put("seen_assets",seen.toString())
    }
    /** A file the employee chose or shared, for a call they chose. */
    suspend fun attach(ctx:Context,call:String,uri:Uri,agreed:Boolean)=lock.withLock{
        require(agreed){"Confirm that the customer agreed to the recording."}
        val dao=CrmDatabase.get(ctx).dao();val session=requireNotNull(Vault(ctx).load()){"Sign in again"}
        val row=requireNotNull(dao.get(call)){"This call is not available on this phone."}.let{JSONObject(it.json)}
        require(dao.pendingFor(call).none{it.operation=="upload"}){"A recording of this call is already waiting."}
        store(ctx,call,uri,RecordingSource.MANUAL,"employee",System.currentTimeMillis(),dao.capture(call)?.copy(state="pending_upload",reason="",candidates=""),
            row.optString("loggedBy").let{it.isEmpty()||it==session.identity})
    }
    private suspend fun store(ctx:Context,call:String,uri:Uri,source:RecordingSource,match:String,agreedAt:Long,capture:Capture?,own:Boolean=true)=withContext(Dispatchers.IO){
        val scope=requireNotNull(Vault(ctx).scopeId()){"Sign in again"};val db=CrmDatabase.get(ctx)
        val pending=Phone.importRecording(ctx,uri,call,JSONObject().put("version",-1).put("source",source.key).put("match",match).put("agreed",agreedAt))
        try{
            Sync.store.withLock{
                require(Vault(ctx).scopeId()==scope){"Account changed before the recording could be queued."}
                db.withTransaction{db.dao().enqueue(pending.copy(ownerScope=scope));if(capture!=null)db.dao().putCapture(capture)}
            }
        }catch(e:Exception){File(ctx.filesDir,"recordings/"+pending.file).delete();throw e}
        // The state belongs to the employee who made the call. For a colleague's call the server sets it on arrival.
        if(own)Sync.enqueueCall(ctx,call,JSONObject().put("recording",recording("pending_upload",source=source))) else Sync.schedule(ctx)
    }
    private fun readJson(raw:String?)=try{JSONArray(raw?:"[]")}catch(_:Exception){JSONArray()}

    private suspend fun complete(ctx:Context,dao:CrmDao,c:Capture,h:HistoryCall,sims:List<Phone.Sim>){
        val session=JSONObject().put("state","ended").put("startedAt",h.date).put("endedAt",h.date+h.duration*1000)
        sims.firstOrNull{it.account==h.account}?.let{session.put("sim",sim(it))}
        dao.putCapture(c.copy(state=if(h.duration>0)CaptureState.ENDED else CaptureState.CLOSED,date=h.date,duration=h.duration))
        Sync.enqueueCall(ctx,c.id,JSONObject().put("session",session).put("outcome",h.outcome).put("minutes",h.duration/60.0))
    }
    private fun stable(identity:String,lead:String,h:HistoryCall)=UUID.nameUUIDFromBytes((identity+lead+h.date+h.direction).toByteArray()).toString()
    private suspend fun log(ctx:Context,dao:CrmDao,c:Capture,h:HistoryCall){
        val identity=requireNotNull(Vault(ctx).load()).identity;val id=stable(identity,c.lead,h)
        if(c.id!=id)dao.removeCapture(c.id)
        dao.putCapture(c.copy(id=id,state=if(h.duration>0)CaptureState.ENDED else CaptureState.CLOSED,reason=""))
        if(dao.get(id)!=null)return
        val session=JSONObject().put("state","ended").put("number",c.number).put("startedAt",h.date).put("endedAt",h.date+h.duration*1000).put("source","device_log")
        Phone.sims(ctx).firstOrNull{it.account==h.account}?.let{session.put("sim",sim(it))}
        Sync.enqueue(ctx,JSONObject().put("id",id).put("kind","call").put("lead",c.lead).put("direction",h.direction).put("outcome",h.outcome).put("minutes",h.duration/60.0)
            .put("note","Automatically added from device call history").put("session",session).put("at",h.date).put("created",h.date))
    }

    /** A whole round, for the app in front and for the background sync. Does nothing without the employee's switches. */
    suspend fun run(ctx:Context,crm:CrmData,session:Session,canCreate:Boolean,now:Long=System.currentTimeMillis())=withContext(Dispatchers.IO){lock.withLock{
        val current=Vault(ctx).load()
        if(canCreate&&current!=null&&WorkspaceBinding.scope(current)==WorkspaceBinding.scope(session)&&canReadLog(ctx))
            process(ctx,crm,session,now,{Phone.historySince(ctx,it)},{if(canReadAudio(ctx))Phone.dialerRecordings(ctx,it) else null})
    }}
    /** [files] gives null where importing is not switched on. Both are parameters so that tests can stand in for the phone. */
    internal suspend fun process(ctx:Context,crm:CrmData,session:Session,now:Long,list:(Long)->List<HistoryCall>,files:(Long)->List<DialerRecording>?){
        val db=CrmDatabase.get(ctx);val dao=db.dao();val scope=WorkspaceBinding.scope(session)
        val capturePrefs=prefs(ctx,WorkspaceBinding.account(session));val cursorKey="cursor:"+session.business
        // Calls from before the switch was turned on are never read, whichever business is opened.
        val since=(listOfNotNull(capturePrefs.get("cursor")?.toLongOrNull(),capturePrefs.get(cursorKey)?.toLongOrNull()).maxOrNull()?:now)-120_000L
        val known=dao.captures().filter{WorkspaceBinding.sameEmployee(it.ownerScope,session)}
        // Also calls the employee completed by hand: their entry in the list must not become a second call.
        val open=known.filter{it.state==CaptureState.DIALLING||(it.date==0L&&now-it.started<DAY)}
        val calls=list(minOf(since,open.minOfOrNull{it.started-5_000}?:since)).sortedBy{it.date}
        val claimed=known.filter{it.date>0}.map{it.date}.toMutableSet()
        val matches=CallSessions.match(open.map{CallSessions.Open(it.id,it.number,it.started)},calls,claimed)
        val sims=if(matches.isEmpty())emptyList() else Phone.sims(ctx)
        // A call started in another business of this employee waits until that one is open, but it is spoken for.
        claimed+=matches.values.map{it.date}
        for(c in open)if(c.ownerScope==scope){
            val h=matches[c.id]
            if(h!=null&&c.state !in setOf(CaptureState.DIALLING,CaptureState.NOT_PLACED))dao.putCapture(c.copy(date=h.date,duration=h.duration,state=if(c.state!="pending_upload"&&h.duration>0)CaptureState.ENDED else c.state))
            else if(h!=null)complete(ctx,dao,c,h,sims) else if(c.state==CaptureState.DIALLING&&now-c.started>CallSessions.WAIT)notPlaced(ctx,dao,c)
        }
        val leads=crm.leads.filter{!it.optBoolean("archived")&&it.optString("phone").isNotBlank()}
        for(h in calls)if(h.date>=since&&h.date !in claimed){
            val who=leads.filter{Rules.matchIndian(h.number,it.optString("phone"))}.map{it.optString("id")}
            // Not a customer: a private call. Nothing about it is kept.
            if(who.isEmpty())continue
            val c=Capture(stable(session.identity,"",h),scope,"",Rules.phone(h.number),h.direction,h.date,CaptureState.CHOOSE_LEAD,date=h.date,duration=h.duration,reason=h.outcome)
            if(who.size>1)dao.putCapture(c) else log(ctx,dao,c.copy(lead=who.single()),h)
        }
        // Keep the old cursor until an initial CRM snapshot exists, so a call made during first sign-in
        // is retried after the matching lead records finish loading.
        if(Sync.state.value.lastSuccess>0L)capturePrefs.put(cursorKey,now.toString())
        recordings(ctx,dao,RecordingPolicy.from(crm.studioConfig),scope,now,list,files,capturePrefs)
        for(c in dao.captures())if(c.ownerScope==scope&&now-c.started>60*DAY&&c.state!="pending_upload")dao.removeCapture(c.id)
    }
    private suspend fun recordings(ctx:Context,dao:CrmDao,policy:RecordingPolicy,scope:String,now:Long,list:(Long)->List<HistoryCall>,files:(Long)->List<DialerRecording>?,p:SecurePrefs){
        for(c in dao.captures())if(c.ownerScope==scope&&c.state in setOf("awaiting_authorization","pending_confirmation")&&now-c.date>=7*DAY)
            move(ctx,dao,c,CaptureState.CLOSED,"It was not confirmed within seven days.")
        val waiting=dao.captures().filter{it.ownerScope==scope&&it.state in CaptureState.OPEN&&it.duration>0&&it.date>0&&now-it.date<7*DAY}
        if(waiting.isEmpty())return
        val found=if(policy.enabled&&policy.nativeImport)files(waiting.minOf{it.date}-5_000) else null
        if(found==null){
            val why=if(!policy.enabled)"Call recordings are switched off in your business." else NO_IMPORT
            waiting.filter{it.state==CaptureState.ENDED}.forEach{move(ctx,dao,it,"unavailable",why)};return
        }
        val seen=readJson(p.get("seen_assets")).let{a->(0 until a.length()).map{a.optString(it)}.toSet()}
        val all=found.map{Candidate(it.uri.toString(),it.name,it.date,it.duration,it.size,false) to it.audio}.filter{it.first.key !in seen}
        val calls=list(waiting.minOf{it.date}-3_600_000L)
        for(c in waiting){
            val h=HistoryCall(c.date,c.duration,c.direction,"Connected",c.number)
            when(val v=RecordingMatch.judge(h,all.map{it.second},calls)){
                is RecordingMatch.Sure->{
                    val file=all[v.index].first
                    if(c.consentAt==0L)move(ctx,dao,c,"awaiting_authorization","",listOf(file))
                    else try{take(ctx,dao,c,file,"auto")}catch(e:Exception){
                        if(e is kotlinx.coroutines.CancellationException)throw e
                        move(ctx,dao,c,"awaiting_authorization","The file could not be read yet.",listOf(file))
                    }
                }
                is RecordingMatch.Unsure->move(ctx,dao,c,"pending_confirmation","",v.indices.map{all[it].first.copy(elsewhere=it in v.elsewhere)})
                RecordingMatch.None->if(now-(c.date+c.duration*1000)<DAY)move(ctx,dao,c,"awaiting_import") else move(ctx,dao,c,"unavailable","No recording of this call was found on the phone within a day.")
            }
        }
    }
}
