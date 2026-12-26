package com.priority.crm
import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.CallLog
import android.provider.MediaStore
import android.provider.OpenableColumns
import org.json.JSONObject
import java.io.File
import java.util.UUID
data class HistoryCall(val date:Long,val duration:Long,val direction:String,val outcome:String,val number:String="",val account:String="")
data class DialerRecording(val uri:Uri,val name:String,val date:Long,val duration:Long,val size:Long,val path:String="") {
    val audio get()=CallAudio(name,path,date,duration)
}
object Phone {
    /** A SIM card of this phone. [slot] counts from 1; 0 means that Android did not say. */
    data class Sim(val slot:Int,val label:String,val account:String,val handle:android.telecom.PhoneAccountHandle?)
    fun canReadSims(ctx:Context)=BuildConfig.CALL_LOG_ENABLED&&ctx.checkSelfPermission(Manifest.permission.READ_PHONE_STATE)==PackageManager.PERMISSION_GRANTED
    @android.annotation.SuppressLint("MissingPermission")
    fun sims(ctx:Context):List<Sim> {
        if(!canReadSims(ctx))return emptyList()
        return try{
            val telecom=ctx.getSystemService(android.telecom.TelecomManager::class.java)
            val cards=ctx.getSystemService(android.telephony.SubscriptionManager::class.java)?.activeSubscriptionInfoList.orEmpty()
            telecom.callCapablePhoneAccounts.mapNotNull{h->telecom.getPhoneAccount(h)?.takeIf{it.hasCapabilities(android.telecom.PhoneAccount.CAPABILITY_SIM_SUBSCRIPTION)}?.let{h to it}}.map{(h,a)->
                val number=if(android.os.Build.VERSION.SDK_INT>=30)ctx.getSystemService(android.telephony.TelephonyManager::class.java).getSubscriptionId(h) else h.id.toIntOrNull()
                val card=cards.firstOrNull{it.subscriptionId==number}?:cards.firstOrNull{h.id.isNotEmpty()&&it.iccId==h.id}
                Sim((card?.simSlotIndex?:-1)+1,(card?.displayName?:a.label)?.toString().orEmpty().ifBlank{"SIM"},h.id,h)
            }.sortedBy{it.slot}
        }catch(_:Exception){emptyList()}
    }
    /**
     * Opens the platform dialer. The employee reviews the number and presses Call there. The wanted SIM is passed on;
     * some dialers use it, others ask or keep their own setting. Which one was used is read from the call list afterwards.
     */
    fun dial(ctx:Context,number:String,sim:Sim?=null) {
        val normalized=Rules.phone(number)
        val intent=Intent(Intent.ACTION_DIAL,Uri.fromParts("tel",normalized,null))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        sim?.handle?.let{intent.putExtra(android.telecom.TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE,it)}
        try { ctx.startActivity(intent) }
        catch(e:Exception) { throw IllegalStateException("Android could not open a phone dialer. Check that a dialer app is installed and enabled.",e) }
    }
    // Only a user-requested scan, on the internal build, restricted to the selected lead.
    fun history(ctx:Context,number:String):List<HistoryCall> {
        if(!BuildConfig.CALL_LOG_ENABLED || ctx.checkSelfPermission(Manifest.permission.READ_CALL_LOG)!=PackageManager.PERMISSION_GRANTED)return emptyList()
        return historySince(ctx,System.currentTimeMillis()-30L*86400000).filter{Rules.matchIndian(it.number,number)}.takeLast(30)
    }
    fun historySince(ctx:Context,since:Long):List<HistoryCall> {
        if(!BuildConfig.CALL_LOG_ENABLED || ctx.checkSelfPermission(Manifest.permission.READ_CALL_LOG)!=PackageManager.PERMISSION_GRANTED)return emptyList()
        val rows=mutableListOf<HistoryCall>()
        val cols=arrayOf(CallLog.Calls.NUMBER,CallLog.Calls.DATE,CallLog.Calls.DURATION,CallLog.Calls.TYPE,CallLog.Calls.PHONE_ACCOUNT_ID)
        ctx.contentResolver.query(CallLog.Calls.CONTENT_URI,cols,"${CallLog.Calls.DATE} >= ?",arrayOf(since.toString()),"${CallLog.Calls.DATE} DESC")?.use { c ->
            while(c.moveToNext() && rows.size<100){
                val number=c.getString(0).orEmpty()
                val type=c.getInt(3)
                if(type !in listOf(CallLog.Calls.INCOMING_TYPE,CallLog.Calls.OUTGOING_TYPE,CallLog.Calls.MISSED_TYPE))continue
                rows+=HistoryCall(c.getLong(1),c.getLong(2),if(type==CallLog.Calls.OUTGOING_TYPE)"Outgoing" else "Incoming",if(type==CallLog.Calls.MISSED_TYPE)"Missed" else if(c.getLong(2)>0)"Connected" else "Not answered",number,c.getString(4).orEmpty())
            }
        }
        return rows.asReversed()
    }
    /** Returns only short, recent audio whose filename or directory identifies it as a call recording. */
    fun dialerRecordings(ctx:Context,since:Long):List<DialerRecording>{
        if(!BuildConfig.CALL_LOG_ENABLED)return emptyList()
        val columns=mutableListOf(MediaStore.MediaColumns._ID,MediaStore.MediaColumns.DISPLAY_NAME,MediaStore.Audio.AudioColumns.DATE_ADDED,MediaStore.Audio.AudioColumns.DURATION,MediaStore.MediaColumns.SIZE)
        if(android.os.Build.VERSION.SDK_INT>=29)columns+=MediaStore.MediaColumns.RELATIVE_PATH
        val found=mutableListOf<DialerRecording>()
        ctx.contentResolver.query(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,columns.toTypedArray(),"${MediaStore.Audio.AudioColumns.DATE_ADDED} >= ?",arrayOf((since/1000).toString()),"${MediaStore.Audio.AudioColumns.DATE_ADDED} DESC")?.use{c->
            val idCol=c.getColumnIndexOrThrow(MediaStore.MediaColumns._ID);val nameCol=c.getColumnIndexOrThrow(MediaStore.MediaColumns.DISPLAY_NAME)
            val dateCol=c.getColumnIndexOrThrow(MediaStore.Audio.AudioColumns.DATE_ADDED);val durationCol=c.getColumnIndexOrThrow(MediaStore.Audio.AudioColumns.DURATION);val sizeCol=c.getColumnIndexOrThrow(MediaStore.MediaColumns.SIZE)
            val pathCol=if(android.os.Build.VERSION.SDK_INT>=29)c.getColumnIndex(MediaStore.MediaColumns.RELATIVE_PATH) else -1
            while(c.moveToNext()&&found.size<100){
                val name=c.getString(nameCol).orEmpty();val path=if(pathCol>=0)c.getString(pathCol).orEmpty() else ""
                val ext=name.substringAfterLast('.',"").lowercase();val date=c.getLong(dateCol)*1000L;val duration=c.getLong(durationCol);val size=c.getLong(sizeCol)
                if(ext !in Rules.AUDIO||size !in 32..Rules.MAX_AUDIO_BYTES||duration<=0)continue
                if(!RecordingMatch.isCallRecording(name,path))continue
                val uri=android.content.ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,c.getLong(idCol))
                found+=DialerRecording(uri,name,date,duration,size,path)
            }
        }
        return found
    }
    /** The name and length of an audio file from another app. Files of this app itself are never accepted from outside. */
    fun describe(ctx:Context,uri:Uri):Pair<String,Long> {
        require(uri.scheme=="content"&&uri.authority?.startsWith(ctx.packageName)!=true){"This file cannot be attached."}
        val name=ctx.contentResolver.query(uri,arrayOf(OpenableColumns.DISPLAY_NAME),null,null,null)?.use{if(it.moveToFirst())it.getString(0) else null}?:throw IllegalArgumentException("Choose an audio file")
        val millis=try{android.media.MediaMetadataRetriever().let{m->try{m.setDataSource(ctx,uri);m.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()?:0}finally{m.release()}}}catch(_:Exception){0L}
        return name to millis
    }
    fun importRecording(ctx:Context,uri:Uri,call:String,about:JSONObject):Pending {
        require(uri.scheme=="content"&&uri.authority?.startsWith(ctx.packageName)!=true){"This file cannot be attached."}
        val resolver=ctx.contentResolver
        val name=resolver.query(uri,arrayOf(OpenableColumns.DISPLAY_NAME),null,null,null)?.use{if(it.moveToFirst())it.getString(0) else null}?:throw IllegalArgumentException("Choose an audio file")
        val ext=Rules.audioExtension(name)
        val dir=File(ctx.filesDir,"recordings").apply{mkdirs()}
        val id=UUID.randomUUID().toString();val file=File(dir,"$id.$ext")
        try {
            // Stored encrypted with the device data key until the upload succeeds.
            val total=resolver.openInputStream(uri)?.use{input->DataKey.sealStream(ctx,input,file,Rules.MAX_AUDIO_BYTES)} ?: throw IllegalArgumentException("Recording is unreadable")
            require(total>=32){"Recording is empty"}
            return Pending(id,"upload",about.put("id",call).toString(),file.name,ext,record=call)
        }catch(e:Exception){file.delete();throw e}
    }
}
