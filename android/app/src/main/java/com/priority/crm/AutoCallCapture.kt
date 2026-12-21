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
    private const val PREFS="crm_auto_call_capture"
    private val prefsLock=Any()
    private fun prefs(ctx:Context)=SecurePrefs(ctx,PREFS)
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
    private fun readJson(raw:String?)=try{JSONArray(raw?:"[]")}catch(_:Exception){JSONArray()}

    suspend fun process(ctx:Context,crm:CrmData,identity:String,canCreate:Boolean,online:Boolean){
        if(!BuildConfig.CALL_LOG_ENABLED||!canCreate||ctx.checkSelfPermission(android.Manifest.permission.READ_CALL_LOG)!=android.content.pm.PackageManager.PERMISSION_GRANTED)return
        val now=System.currentTimeMillis()
        val since=(prefs(ctx).get("cursor")?.toLongOrNull()?:now-120_000L)-120_000L
        val calls=Phone.historySince(ctx,since)
        val leads=crm.leads.filter{!it.optBoolean("archived")&&it.optString("phone").isNotBlank()}
        val db=CrmDatabase.get(ctx);val dao=db.dao()
        if(logEnabled(ctx))for(call in calls){
            val lead=leads.firstOrNull{Rules.matchIndian(call.number,it.optString("phone"))}?:continue
            val id=UUID.nameUUIDFromBytes((identity+lead.optString("id")+call.date+call.direction).toByteArray()).toString()
            if(dao.get(id)==null){
                Sync.enqueue(ctx,JSONObject().put("id",id).put("kind","call").put("lead",lead.optString("id"))
                    .put("direction",call.direction).put("outcome",call.outcome).put("minutes",call.duration/60.0)
                    .put("note","Automatically added from device call history"))
            }
        }
        // Keep the old cursor until an initial CRM snapshot exists, so a call made during first sign-in
        // is retried after the matching lead records finish loading.
        if(Sync.state.value.lastSuccess>0L)prefs(ctx).put("cursor",now.toString())
        if(!logEnabled(ctx)||!audioEnabled(ctx)||!online||ctx.checkSelfPermission(audioPermission())!=android.content.pm.PackageManager.PERMISSION_GRANTED)return
        val candidates=Phone.dialerRecordings(ctx,now-48L*60*60*1000)
        if(candidates.isEmpty())return
        val recentCalls=Phone.historySince(ctx,now-24L*60*60*1000)
        val tokens=synchronized(prefsLock){readJson(prefs(ctx).get("consents"))}
        val seen=synchronized(prefsLock){readJson(prefs(ctx).get("seen_assets"))}
        val session=Vault(ctx).load()?:return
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
            if(callJson.optBoolean("pendingSync"))continue
            val callEnd=call.date+call.duration*1000L
            val recording=candidates.filter{file->
                val key=file.uri.toString()+":"+file.size+":"+file.date
                (0 until seen.length()).none{seen.optString(it)==key}&&kotlin.math.abs(file.date-callEnd)<=30*60_000L&&file.duration+120_000>=call.duration*1000L
            }.minByOrNull{file->kotlin.math.abs(file.date-callEnd)}?:continue
            try{
                val review=ctx.let{Api(session.origin,session.cookie).voice(Sync.review("read",callId))}
                val pending=Phone.importRecording(ctx,recording.uri,callId,review.getInt("version"))
                Sync.lock.withLock{db.withTransaction{dao.enqueue(pending)}}
                val key=recording.uri.toString()+":"+recording.size+":"+recording.date
                synchronized(prefsLock){
                    seen.put(key);while(seen.length()>200)seen.remove(0)
                    tokens.remove(consentIndex)
                    prefs(ctx).put("seen_assets",seen.toString());prefs(ctx).put("consents",tokens.toString())
                }
                Sync.schedule(ctx)
                break
            }catch(_:Exception){/* Keep the consent and retry when the CRM returns to the foreground. */}
        }
        synchronized(prefsLock){
            for(i in tokens.length()-1 downTo 0)if(now-(tokens.optJSONObject(i)?.optLong("at")?:0L)>24*60*60_000L)tokens.remove(i)
            prefs(ctx).put("consents",tokens.toString())
        }
    }
    private fun audioPermission()=if(android.os.Build.VERSION.SDK_INT>=33)android.Manifest.permission.READ_MEDIA_AUDIO else android.Manifest.permission.READ_EXTERNAL_STORAGE
}
