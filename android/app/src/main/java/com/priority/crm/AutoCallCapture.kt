package com.priority.crm

import android.content.Context
import androidx.room.withTransaction
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.sync.Mutex
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/** Opt-in import of device call metadata and dialer-created recording files. */
object AutoCallCapture {
    val lock=Mutex()
    private const val PREFS="crm_auto_call_capture_"
    private val prefsLock=Any()
    // The switches, consents and seen-recording markers belong to one employee at one CRM, in all of their businesses:
    // it is the same phone and the same call list. How far the list was read is kept for each business.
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
    fun consent(ctx:Context,number:String){
        val normalized=try{Rules.phone(number)}catch(_:Exception){return}
        synchronized(prefsLock){
            val all=readJson(prefs(ctx).get("consents"))
            all.put(JSONObject().put("number",normalized).put("at",System.currentTimeMillis()))
            prefs(ctx).put("consents",all.toString())
        }
    }
    fun hasConsent(ctx:Context,number:String):Boolean{
        val normalized=try{Rules.phone(number)}catch(_:Exception){return false}
        val now=System.currentTimeMillis();val all=readJson(prefs(ctx).get("consents"))
        return (0 until all.length()).any{i->val token=all.optJSONObject(i)?:return@any false;Rules.matchIndian(token.optString("number"),normalized)&&now-token.optLong("at") in 0..30*60_000L}
    }
    private fun readJson(raw:String?)=try{JSONArray(raw?:"[]")}catch(_:Exception){JSONArray()}

    suspend fun process(ctx:Context,crm:CrmData,identity:String,canCreate:Boolean,online:Boolean){
        if(!BuildConfig.CALL_LOG_ENABLED||!canCreate||ctx.checkSelfPermission(android.Manifest.permission.READ_CALL_LOG)!=android.content.pm.PackageManager.PERMISSION_GRANTED)return
        val session=Vault(ctx).load()?:return
        if(session.identity!=identity)return
        val capturePrefs=prefs(ctx,WorkspaceBinding.account(session));val cursorKey="cursor:"+session.business
        val now=System.currentTimeMillis()
        // Calls from before the switch was turned on are never read, whichever business is opened.
        val since=(listOfNotNull(capturePrefs.get("cursor")?.toLongOrNull(),capturePrefs.get(cursorKey)?.toLongOrNull()).maxOrNull()?:now)-120_000L
        val calls=Phone.historySince(ctx,since)
        val leads=crm.leads.filter{!it.optBoolean("archived")&&it.optString("phone").isNotBlank()}
        val db=CrmDatabase.get(ctx);val dao=db.dao()
        if(logEnabled(ctx))for(call in calls){
            val lead=leads.firstOrNull{Rules.matchIndian(call.number,it.optString("phone"))}?:continue
            val id=UUID.nameUUIDFromBytes((identity+lead.optString("id")+call.date+call.direction).toByteArray()).toString()
            if(dao.get(id)==null){
                Sync.enqueue(ctx,JSONObject().put("id",id).put("kind","call").put("lead",lead.optString("id"))
                    .put("direction",call.direction).put("outcome",call.outcome).put("minutes",call.duration/60.0)
                    .put("note","Automatically added from device call history").put("at",call.date).put("created",call.date))
            }
        }
        // Keep the old cursor until an initial CRM snapshot exists, so a call made during first sign-in
        // is retried after the matching lead records finish loading.
        if(Sync.state.value.lastSuccess>0L)capturePrefs.put(cursorKey,now.toString())
        if(!logEnabled(ctx)||!online)return
        val candidates=if(audioEnabled(ctx)&&ctx.checkSelfPermission(audioPermission())==android.content.pm.PackageManager.PERMISSION_GRANTED)Phone.dialerRecordings(ctx,now-48L*60*60*1000) else emptyList()
        if(candidates.isEmpty())return
        val recentCalls=Phone.historySince(ctx,now-24L*60*60*1000)
        val tokens=synchronized(prefsLock){readJson(capturePrefs.get("consents"))}
        val seen=synchronized(prefsLock){readJson(capturePrefs.get("seen_assets"))}
        for(call in recentCalls.asReversed()){
            if(call.direction!="Outgoing")continue
            val consentIndex=(0 until tokens.length()).firstOrNull{i->
                val token=tokens.optJSONObject(i)?:return@firstOrNull false
                Rules.matchIndian(token.optString("number"),call.number)&&call.date>=token.optLong("at")-60_000&&call.date-token.optLong("at")<30*60_000L
            }?:continue
            val lead=leads.firstOrNull{Rules.matchIndian(call.number,it.optString("phone"))}?:continue
            val callId=UUID.nameUUIDFromBytes((identity+lead.optString("id")+call.date+call.direction).toByteArray()).toString()
            val cached=dao.get(callId)?:continue
            val callJson=try{JSONObject(cached.json)}catch(_:Exception){continue}
            val waitingForCallSync=callJson.optBoolean("pendingSync")
            val files=candidates.filter{file->
                val key=file.uri.toString()+":"+file.size+":"+file.date
                (0 until seen.length()).none{seen.optString(it)==key}
            }
            val recording=RecordingMatch.pick(call,files.map{it.audio},recentCalls)?.let{files[it]}?:continue
            try{
                val version=if(waitingForCallSync)0 else Api(session).voice(Sync.review("read",callId)).getInt("version")
                val pending=Phone.importRecording(ctx,recording.uri,callId,version)
                Sync.store.withLock{
                    val active=Vault(ctx).load()
                    require(active?.identity==session.identity&&WorkspaceBinding.scope(active)==WorkspaceBinding.scope(session)){"Account changed before the recording could be queued."}
                    db.withTransaction{dao.enqueue(pending.copy(ownerScope=WorkspaceBinding.scope(session)))}
                }
                val key=recording.uri.toString()+":"+recording.size+":"+recording.date
                synchronized(prefsLock){
                    seen.put(key);while(seen.length()>200)seen.remove(0)
                    tokens.remove(consentIndex)
                    capturePrefs.put("seen_assets",seen.toString());capturePrefs.put("consents",tokens.toString())
                }
                Sync.schedule(ctx)
                break
            }catch(_:Exception){/* Keep the consent and retry when the CRM returns to the foreground. */}
        }
        synchronized(prefsLock){
            for(i in tokens.length()-1 downTo 0)if(now-(tokens.optJSONObject(i)?.optLong("at")?:0L)>24*60*60_000L)tokens.remove(i)
            capturePrefs.put("consents",tokens.toString())
        }
    }
    private fun audioPermission()=if(android.os.Build.VERSION.SDK_INT>=33)android.Manifest.permission.READ_MEDIA_AUDIO else android.Manifest.permission.READ_EXTERNAL_STORAGE
}
