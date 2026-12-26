package com.priority.crm

import android.app.Application
import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/** Indexed view of the cached CRM records. Built off the main thread for every cache change. */
class CrmData(val all:List<JSONObject>) {
    val byId=all.associateBy{it.optString("id")}
    private val byKind=all.groupBy{it.optString("kind")}
    fun kind(k:String)=byKind[k].orEmpty()
    val leads=kind("lead").sortedByDescending{it.optLong("created")}
    val tasks=kind("task").sortedWith(compareBy<JSONObject>{it.optBoolean("done")}.thenBy{it.optLong("due")})
    val calls=kind("call").sortedByDescending{it.optLong("created")}
    val notes=kind("note").sortedByDescending{it.optLong("created")}
    val messages=kind("msg").groupBy{it.optString("lead")}.mapValues{(_,v)->v.sortedByDescending{it.optLong("created")}}
    val workflows=kind("workflow")
    val workitems=kind("workitem")
    val members=kind("member").sortedBy{it.optString("name")}
    val profile=settings(kind("profile"),BUSINESS_ID){it.optString("id")}?.optJSONObject("config")
    /** The settings record of the open business. Each business has its own, with its own id. */
    val studioRecord=settings(kind("studio_config"),STUDIO_CONFIG_ID){it.optString("id")}
    val studioConfig=studioRecord?.optJSONObject("config")
    val notifications=kind("notification").sortedByDescending{it.optLong("created")}
    val pipeline=Pipeline.from(studioConfig)
    val leadCustomFields:List<JSONObject> = run{
        val arr=studioConfig?.optJSONArray("leadFields")
        if(arr!=null) (0 until arr.length()).mapNotNull{arr.optJSONObject(it)} else emptyList()
    }
    fun isModuleEnabled(key:String):Boolean{
        val m=studioConfig?.optJSONObject("modules")?.optJSONObject(key)?:return true
        return m.optBoolean("enabled",true)
    }
    val ownerName=profile?.optString("owner")?.takeIf{it.isNotBlank()}?:"Owner"
    /** Assignable people: "me" is the business owner (same convention as the web app). */
    val owners:List<Pair<String,String>> = listOf("me" to ownerName)+members.filter{it.optBoolean("enabled")}.map{it.optString("id") to it.optString("name")}
    fun ownerLabel(id:String)=owners.firstOrNull{it.first==id}?.second?:members.firstOrNull{it.optString("id")==id}?.optString("name")?:"Unassigned"
    fun leadName(id:String)=byId[id]?.optString("name")?.takeIf{it.isNotBlank()}
    data class Thread(val lead:JSONObject,val last:JSONObject,val unread:Boolean)
    val threads=leads.mapNotNull{l->messages[l.optString("id")]?.firstOrNull()?.let{m->Thread(l,m,m.optString("dir")=="in"&&m.optLong("created")>l.optLong("readAt"))}}.sortedByDescending{it.last.optLong("created")}
    companion object { const val BUSINESS_ID="priority_business_profile"; const val STUDIO_CONFIG_ID="priority_studio_config"; val EMPTY=CrmData(emptyList())
        /** A business has one of each. Several arrive only before a business is known; then the first business counts. */
        fun <T> settings(rows:Collection<T>,main:String,id:(T)->String):T?=rows.singleOrNull()?:rows.firstOrNull{id(it)==main}?:rows.firstOrNull()
    }
}

@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class CrmViewModel(app:Application):AndroidViewModel(app) {
    private val ctx:Context=app
    val session=SessionStore.state
    val ready=MutableStateFlow(false)
    val busy=MutableStateFlow(false)
    val loginError=MutableStateFlow("")
    val message=MutableSharedFlow<String>(extraBufferCapacity=8)
    val online=MutableStateFlow(true)
    val status=MutableStateFlow<JSONObject?>(null)
    val profile=Profile.user
    val channels=Profile.channels
    val sync=Sync.state
    /** Set while Android's key store does not answer. Nothing is deleted; the app keeps trying. */
    val storageError=MutableStateFlow("")
    /** True once after the key was lost for good and unsent work with it. */
    val workLost=MutableStateFlow(false)
    private suspend fun database():CrmDatabase{
        while(true)try{return withContext(Dispatchers.IO){CrmDatabase.get(ctx)}.also{storageError.value="";workLost.value=DataKey.lost(ctx)}}
            catch(e:DataKeyUnavailable){storageError.value=e.message.orEmpty();kotlinx.coroutines.delay(3000)}
    }
    fun lostSeen(){DataKey.lostSeen(ctx);workLost.value=false}
    private val db=flow{emit(database())}.shareIn(viewModelScope,SharingStarted.Eagerly,1)
    val data:StateFlow<CrmData> = db.flatMapLatest{it.dao().observe()}
        .map{rows->CrmData(rows.mapNotNull{try{JSONObject(it.json)}catch(_:Exception){null}})}
        .flowOn(Dispatchers.Default).stateIn(viewModelScope,SharingStarted.Eagerly,CrmData.EMPTY)
    val loaded=MutableStateFlow(false)
    val pending:StateFlow<List<Pending>> = combine(db.flatMapLatest{it.dao().pendingFlow()},session){items,s->
        val scope=s?.let{WorkspaceBinding.scope(it)}
        if(scope==null)items else items.filter{it.ownerScope==scope}
    }.stateIn(viewModelScope,SharingStarted.Eagerly,emptyList())
    val businesses:StateFlow<List<Profile.Business>> = profile.map{Profile.businesses(it)}.stateIn(viewModelScope,SharingStarted.Eagerly,emptyList())
    /** Unsent work of the same employee in businesses that are not open, by business id. */
    val elsewhere:StateFlow<List<Pending>> = combine(db.flatMapLatest{it.dao().pendingFlow()},session){items,s->
        if(s==null)emptyList() else items.filter{it.ownerScope!=WorkspaceBinding.scope(s)&&WorkspaceBinding.sameEmployee(it.ownerScope,s)}
    }.stateIn(viewModelScope,SharingStarted.Eagerly,emptyList())
    /** Calls this phone follows in the open business. */
    val captures:StateFlow<List<Capture>> = combine(db.flatMapLatest{it.dao().capturesFlow()},session){items,s->
        val scope=s?.let{WorkspaceBinding.scope(it)};items.filter{it.ownerScope==scope}
    }.stateIn(viewModelScope,SharingStarted.Eagerly,emptyList())
    /** An audio file another app shared, until the employee chose its call. */
    val shared=MutableStateFlow<android.net.Uri?>(null)
    /** Counts how often a business was opened here. The screens start again from Home each time. */
    val opened=MutableStateFlow(0)
    val access:StateFlow<Access> = combine(profile,session){u,s->Access.from(u,s?.identity.orEmpty())}.stateIn(viewModelScope,SharingStarted.Eagerly,Access.from(null,""))

    val voiceAllowed:StateFlow<Boolean> = combine(access,data){a,d->AiVoice.allowed(a,d.studioConfig)}.stateIn(viewModelScope,SharingStarted.Eagerly,false)
    val voice:StateFlow<VoiceSnapshot?> = combine(db.flatMapLatest{it.dao().voiceFlow()},session,voiceAllowed){rows,s,ok->
        val scope=s?.let{WorkspaceBinding.scope(it)}
        rows.firstOrNull{ok&&it.ownerScope==scope}?.let{VoiceSnapshot.parse(it.json,it.fetched)}
    }.flowOn(Dispatchers.Default).stateIn(viewModelScope,SharingStarted.Eagerly,null)
    /** Set by a tapped AI Voice notification; the shell opens the screen once access is known. */
    val openVoice=MutableStateFlow(false)
    val openNotices=MutableStateFlow(false)

    private val callback=object:ConnectivityManager.NetworkCallback(){
        override fun onAvailable(network:Network){online.value=true;if(session.value!=null){Sync.schedule(ctx);processCallCapture()}}
        // Default-network callback: lost means nothing replaced it. Asking for the active network here can still return the lost one.
        override fun onLost(network:Network){online.value=false}
        override fun onCapabilitiesChanged(network:Network,caps:NetworkCapabilities){online.value=caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)}
    }
    private fun isOnline():Boolean{
        val cm=ctx.getSystemService(ConnectivityManager::class.java)
        return cm.getNetworkCapabilities(cm.activeNetwork)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)==true
    }
    init {
        viewModelScope.launch(Dispatchers.IO){
            database()
            Sync.loadState(ctx)
            val vault=Vault(ctx)
            val saved=vault.load()
            RecordingRetention.schedule(ctx)
            // Upgrade legacy v2 outbox rows while their encrypted saved session still proves ownership.
            if(saved!=null && vault.lastIdentity()==saved.identity && (vault.lastOrigin()==null||vault.lastOrigin()==saved.origin)){
                vault.save(saved)
                WorkspaceBinding.scope(saved).let{CrmDatabase.get(ctx).dao().bindUnscoped(it)}
            }
            if(saved!=null && saved.expiry<=System.currentTimeMillis()) Sync.lockOut(ctx,"Your session expired. Sign in again to continue; unsynced changes are kept.")
            else { SessionStore.set(saved); if(saved!=null) Profile.load(ctx) }
            (saved?.let{WorkspaceBinding.scope(it)}?:vault.lastScope())?.let{RecordingRetention.cleanup(ctx,it)}
            ready.value=true
        }
        viewModelScope.launch{ data.drop(1).first(); loaded.value=true }
        online.value=isOnline()
        ctx.getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(callback)
        viewModelScope.launch{
            session.filterNotNull().collect{s->
                Sync.schedule(ctx)
                refreshStatus()
            }
        }
        // Session expiry while the app is open.
        viewModelScope.launch{
            while(true){
                kotlinx.coroutines.delay(30_000)
                val s=session.value
                if(s!=null && s.expiry<=System.currentTimeMillis()) withContext(Dispatchers.IO){Sync.lock.withLock{Sync.lockOut(ctx,"Your session expired. Sign in again to continue; unsynced changes are kept.")}}
            }
        }
    }
    override fun onCleared(){ctx.getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(callback)}

    fun api():Api{val s=session.value?:error("Sign in first");require(s.expiry>System.currentTimeMillis()){"Session expired. Sign in again."};return Api(s)}
    fun say(text:String){message.tryEmit(text)}
    /** Runs a user action with a busy indicator and a readable error. */
    fun run(block:suspend ()->Unit){
        if(busy.value)return
        busy.value=true
        viewModelScope.launch{
            try{block()}catch(e:Exception){say(e.message?:"Operation failed")}finally{busy.value=false}
        }
    }
    suspend fun refreshStatus(){
        try{
            val st=withContext(Dispatchers.IO){api().auth("status")}
            if(st.optJSONObject("user")==null){
                withContext(Dispatchers.IO){Sync.lock.withLock{Sync.lockOut(ctx,"Your session ended or your access was changed. Sign in again; unsynced changes are kept on this phone.")}}
            } else {
                status.value=st
                val owner=st.optJSONObject("user")?.optBoolean("owner")==true
                ctx.getSharedPreferences(Reminders.PREF,Context.MODE_PRIVATE).edit().putString("owner_identity",if(owner)session.value?.identity.orEmpty() else "").apply()
            }
        }catch(_:Exception){ /* offline: cached profile stays */ }
    }
    fun clearLoginError(){loginError.value=""}
    fun login(email:String,password:String,code:String="",onDone:()->Unit){
        loginError.value=""
        run{
            try{
                val address=Rules.origin(BuildConfig.CRM_BACKEND_URL)
                val signed=withContext(Dispatchers.IO){
                    if(code.isBlank())Api(address).login(email.trim(),password)
                    else{
                        // A code works once, so everything that could refuse this person on this phone is looked at before it is used.
                        val vault=Vault(ctx)
                        require(CrmDatabase.get(ctx).dao().pending().isEmpty()||vault.lastEmail().equals(email.trim(),true)){"This phone holds unsynced changes or recordings from ${vault.lastEmail()?:"another employee"}. They have to sign in first, or choose Clear local data. Your code was not used."}
                        Api(address).activate(email.trim(),code.trim(),password)
                    }
                }
                withContext(Dispatchers.IO){Sync.lock.withLock{
                    val vault=Vault(ctx)
                    val previous=vault.lastIdentity()
                    val previousOrigin=vault.lastOrigin()
                    val previousScope=vault.lastScope()
                    // The same employee continues in the business that was open. The server checks it again.
                    val next=if(WorkspaceBinding.sameAccount(previous,previousOrigin,signed))signed.copy(business=vault.lastBusiness()) else signed
                    val nextScope=WorkspaceBinding.scope(next)
                    val dao=CrmDatabase.get(ctx).dao()
                    val queued=dao.pending()
                    val recordsExist=dao.allRecords().isNotEmpty()
                    val legacyUnknownScope=queued.any{it.ownerScope.isBlank()}
                    val sameSavedAccount=WorkspaceBinding.canAdoptUnscoped(previous,previousOrigin,previousScope,next)
                    require(!legacyUnknownScope || sameSavedAccount){
                        "Some queued changes predate workspace binding, so their CRM origin cannot be verified. Sign in to the original account or clear local data before switching."
                    }
                    if(legacyUnknownScope && sameSavedAccount)dao.bindUnscoped(nextScope)
                    val workspaceChanged=WorkspaceBinding.needsReset(previous,previousOrigin,recordsExist||queued.isNotEmpty(),next)
                    if(workspaceChanged){
                        require(queued.isEmpty()){"This phone holds unsynced changes or recordings from ${vault.lastEmail()?:"another employee"}. Sign in to that same workspace to sync, or choose Clear local data before switching. No queued data was sent."
                        }
                        Sync.cancel(ctx)
                        Sync.purge(ctx)
                    }
                    require(dao.pending().all{WorkspaceBinding.sameEmployee(it.ownerScope,next)}){"Queued work belongs to another CRM workspace or employee. Clear local data before continuing."}
                    // Known before the first screen, so that nobody sees buttons for a moment that their role does not have.
                    try{Api(next).crm(JSONObject().put("op","start")).let{r->Profile.save(ctx,r.getJSONObject("user"),r.optJSONArray("connections")?:org.json.JSONArray())}}catch(_:Exception){/* The first sync brings it. */}
                    vault.save(next)
                    Sync.record(ctx,locked="")
                }}
                Sync.schedule(ctx);onDone()
            }catch(e:Exception){
                loginError.value=e.message?:"Sign-in failed. Check your connection and try again."
                throw e
            }
        }
    }
    fun changePassword(current:String,password:String,onDone:()->Unit)=run{
        withContext(Dispatchers.IO){Sync.lock.withLock{
            val vault=Vault(ctx);val s=vault.load()?:error("Sign in again")
            val next=Api(s).changePassword(current,password);require(next.identity==s.identity){"Sign in again"}
            vault.save(next.copy(business=s.business))
        }}
        onDone();say("Password changed. Your other devices are signed out.")
    }
    /** Opens another business of this account. The server confirms it first; only then does the phone let go of this one. */
    fun switchBusiness(b:Profile.Business)=run{
        require(online.value){"Connect to the internet to open another business."}
        val s=session.value?:error("Sign in first")
        if(b.id==s.business)return@run
        val waiting=pending.value.size
        withContext(Dispatchers.IO){
            val next=s.copy(business=b.id)
            val a=Api(next).crm(JSONObject().put("op","access"))
            require(a.optString("business")==b.id){"This CRM server cannot switch businesses yet."}
            val user=JSONObject(profile.value?.toString()?:"{}").put("business",b.id).put("role",b.role).put("memberId",a.opt("memberId")).put("access",a.opt("access")).put("admin",a.optBoolean("admin"))
            Sync.lock.withLock{
                require(Vault(ctx).load()?.identity==s.identity){"Sign in again"}
                Sync.open(ctx,next,user)
            }
        }
        Playback.stop();opened.value++
        Sync.schedule(ctx);say("${b.name} is open."+if(waiting>0)" $waiting unsent change(s) wait until you open the other business again." else "")
    }
    fun withdrawnSeen()=Sync.withdrawnSeen(ctx)
    /** Notices are read on the server, so that they are read on the web as well. */
    fun noticeRead(id:String?=null){
        if(!online.value)return
        viewModelScope.launch{
            try{
                withContext(Dispatchers.IO){
                    val s=session.value?:return@withContext
                    val answer=Api(s).crm(JSONObject().put("op","notifications").put("action",if(id==null)"markAllRead" else "markRead").put("id",id?:JSONObject.NULL))
                    answer.optJSONArray("saved")?.optJSONObject(0)?.let{row->Sync.store.withLock{if(Vault(ctx).scopeId()==WorkspaceBinding.scope(s))CrmDatabase.get(ctx).dao().upsert(listOf(Record(row.getString("id"),row.getString("kind"),row.toString())))}}
                }
                if(id==null)Sync.schedule(ctx)
            }catch(_:Exception){/* Stays unread; nothing is lost. */}
        }
    }
    fun signOut(clearAll:Boolean=true)=run{
        withContext(Dispatchers.IO){Sync.lock.withLock{
            try{Vault(ctx).load()?.let{Api(it).auth("logout")}}catch(_:Exception){}
            if(clearAll){Vault(ctx).forget();Sync.purge(ctx)} else Sync.lockOut(ctx,"")
        }}
        Playback.stop()
        say("Signed out. Local data cleared.")
    }
    fun clearLocal()=run{
        withContext(Dispatchers.IO){Sync.lock.withLock{Vault(ctx).forget();Sync.purge(ctx)}}
        say("Local data cleared.")
    }
    private var lastForeground=0L
    private var captureJob:kotlinx.coroutines.Job?=null
    private fun processCallCapture(){
        if(session.value!=null&&BuildConfig.CALL_LOG_ENABLED&&captureJob?.isActive!=true)captureJob=viewModelScope.launch(Dispatchers.IO){
            try{
                if(!loaded.value)withContext(Dispatchers.Default){loaded.first{it}}
                // A dialer may write the call and its recording some seconds after the employee is back.
                for(wait in listOf(0L,3_000L,9_000L,30_000L)){
                    kotlinx.coroutines.delay(wait)
                    val s=session.value?:break
                    AutoCallCapture.run(ctx,data.value,s,access.value.can("calls","create"))
                    if(captures.value.none{it.state==CaptureState.DIALLING||it.state=="awaiting_import"})break
                }
            }catch(_:Exception){/* Device permissions or a temporarily unavailable call log must not interrupt CRM use. */}
        }
    }
    /** Pull fresh server changes when the app returns to the foreground (at most once a minute). */
    fun onForeground(){
        val now=System.currentTimeMillis()
        if(session.value!=null && now-lastForeground>60_000){lastForeground=now;Sync.schedule(ctx)}
        processCallCapture()
    }
    fun syncNow(){Sync.schedule(ctx);say(if(online.value)"Sync started" else "Offline. Sync will run when connected.")}
    private val storing=mutableSetOf<String>()
    /**
     * Stores a change on the phone. Unlike [run] it never gives up because something else is busy: a save that is silently
     * skipped is lost work. Only a second tap on the same button, while the first is still being stored, is left out.
     * [after] runs once the change is stored, so a form must close there and not before.
     */
    private fun store(action:String,row:JSONObject,block:suspend ()->Unit){
        val same=action+JSONObject(row.toString()).also{if(it.optInt("rev")==0)it.remove("id")}.toString()
        if(!storing.add(same))return
        viewModelScope.launch{
            try{withContext(NonCancellable){block()}}catch(e:Exception){say(e.message?:"Could not save. Nothing was changed.")}finally{storing.remove(same)}
        }
    }
    fun queue(row:JSONObject,op:String="save",done:String="Saved. Syncing in the background.",after:()->Unit={})=store(op,row){
        Sync.enqueue(ctx,row,op);say(if(online.value)done else "Saved offline. Will sync when connected.");after()
    }
    /** Saves the call first and opens the dialer then, so a call is known whatever happens to the app meanwhile. */
    fun placeCall(lead:String?,number:String,sim:Phone.Sim?,agreed:Boolean,after:()->Unit={})=store("dial",JSONObject().put("id",number)){
        val id=if(lead!=null&&access.value.can("calls","create"))AutoCallCapture.begin(ctx,lead,number,sim,agreed) else null
        try{withContext(Dispatchers.Main){Phone.dial(ctx,number,sim)}}catch(e:Exception){id?.let{AutoCallCapture.cancel(ctx,it)};throw e}
        if(sim!=null)AutoCallCapture.setSimChoice(ctx,sim.account)
        after()
    }
    fun capture(c:String,done:String="",after:()->Unit={},block:suspend ()->Unit)=store("capture",JSONObject().put("id",c).put("rev",1)){block();if(done.isNotEmpty())say(done);after()}
    fun remove(row:JSONObject,after:()->Unit={})=store("remove",row){Sync.enqueueRemove(ctx,row);say("Deleted. Syncing in the background.");after()}
    fun discard(p:Pending)=store("discard",JSONObject().put("id",p.id).put("rev",1)){Sync.discard(ctx,p.id);say("Queued change discarded")}
    fun retry(p:Pending)=run{Sync.retry(ctx,p.id);say("Retrying")}
    fun resolve(p:Pending,data:JSONObject,after:()->Unit)=run{Sync.resolve(ctx,p.id,data);say("Your changes will be reapplied to the latest version");after()}
    /** AI Voice decisions need the server's current state, so they are never queued offline. */
    fun voiceDecision(action:String,id:String,status:String,done:String)=run{
        require(online.value){"Connect to the internet to do this."}
        voiceCall{it.aiVoice(action,JSONObject().put("id",id).put("status",status))}
        refreshVoiceNow();Sync.schedule(ctx);say(done)
    }
    fun refreshVoice()=run{require(online.value){"Offline. Showing the last saved copy."};refreshVoiceNow()}
    private suspend fun refreshVoiceNow()=withContext(Dispatchers.IO){Sync.lock.withLock{
        val s=session.value?:return@withLock
        AiVoice.refresh(ctx,Api(s),WorkspaceBinding.scope(s),access.value,data.value.studioConfig)
    }}
    /** One online AI Voice request; an ended session locks the app as it does during sync. */
    suspend fun <T> voiceCall(block:(Api)->T):T=try{withContext(Dispatchers.IO){block(api())}}catch(e:ApiError){if(e.status==401)refreshStatus();throw e}
    fun setCallerId(on:Boolean){ctx.getSharedPreferences("crm_caller_id",Context.MODE_PRIVATE).edit().putBoolean("enabled",on).apply()}
    fun callerIdEnabled()=ctx.getSharedPreferences("crm_caller_id",Context.MODE_PRIVATE).getBoolean("enabled",false)
    fun remindersEnabled()=ctx.getSharedPreferences(Reminders.PREF,Context.MODE_PRIVATE).getBoolean("enabled",false)
    fun channelAccount(ch:String):String?{val a=channels.value;for(i in 0 until a.length()){val c=a.getJSONObject(i);if(c.optString("name")==ch)return c.optString("account")};return null}
    fun refreshChannels()=run{
        val snap=withContext(Dispatchers.IO){api().crm(JSONObject().put("op","load"))}
        Profile.save(ctx,snap.optJSONObject("user"),snap.optJSONArray("channels")?:JSONArray())
    }
}

/** Single active recording player; stopped when the activity stops. */
object Playback {
    private var player:android.media.MediaPlayer?=null
    private var file:java.io.File?=null
    private var source:android.media.MediaDataSource?=null
    val playing=MutableStateFlow(false)
    fun play(ctx:android.content.Context,f:java.io.File,onError:()->Unit){
        stop();file=f
        start(DataKey.open(ctx,f.readBytes()),onError)
    }
    /** Plays audio that exists in memory only; nothing is written to storage. */
    fun play(plain:ByteArray,onError:()->Unit){stop();start(plain,onError)}
    private fun start(plain:ByteArray,onError:()->Unit){
        val data=object:android.media.MediaDataSource(){
            override fun getSize()=plain.size.toLong()
            override fun readAt(position:Long,buffer:ByteArray,offset:Int,size:Int):Int{
                if(position>=plain.size)return -1
                val count=minOf(size,plain.size-position.toInt())
                System.arraycopy(plain,position.toInt(),buffer,offset,count)
                return count
            }
            override fun close(){}
        }
        source=data
        player=android.media.MediaPlayer().apply{
            setDataSource(data)
            setOnCompletionListener{stop()}
            setOnErrorListener{_,_,_->stop();onError();true}
            prepare();start()
        }
        playing.value=true
    }
    fun stop(){player?.release();player=null;source?.close();source=null;file?.delete();file=null;playing.value=false}
}
