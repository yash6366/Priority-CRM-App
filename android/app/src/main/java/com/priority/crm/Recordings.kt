package com.priority.crm

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** How far the recording of a call is. The same words as app/recordings.mjs, so that phone and web say the same. */
object RecordingState {
    /** Only the phone can know these. */
    val PHONE=listOf("unavailable","awaiting_authorization","awaiting_import","pending_confirmation","pending_upload")
    val LABELS=mapOf("unavailable" to "Recording unavailable","awaiting_authorization" to "Awaiting authorization","awaiting_import" to "Awaiting import",
        "pending_confirmation" to "Pending confirmation","pending_upload" to "Pending upload","uploaded" to "Uploaded","transcription_pending" to "Transcription pending",
        "transcribed" to "Transcript ready","analysed" to "Analysis completed","failed" to "Failed")
    fun of(call:JSONObject)=call.optJSONObject("recording")?.optString("state")?.takeIf{it in LABELS}
}
/** Steps of a followed call on this phone. The steps of its recording use the words of [RecordingState]. */
object CaptureState {
    const val DIALLING="dialling";const val ENDED="ended";const val NOT_PLACED="not_placed"
    /** The number belongs to several customers, so the employee has to say which one it was. */
    const val CHOOSE_LEAD="choose_lead"
    const val UPLOADED="uploaded"
    /** Decided for good: refused, discarded or given up. It is not looked at again. */
    const val CLOSED="closed"
    /** Still waiting for the file of this call. */
    val OPEN=setOf(ENDED,"awaiting_import","awaiting_authorization","pending_confirmation","unavailable")
}

/** What the business allows (CRM Studio). A server that does not know these settings yet allows what it always did. */
data class RecordingPolicy(val enabled:Boolean,val nativeImport:Boolean,val manual:Boolean,val analysis:String,val audioDays:Int,val disclosure:String) {
    companion object {
        const val DISCLOSURE="This call is being recorded so that we can serve you better. Is that all right?"
        fun from(config:JSONObject?):RecordingPolicy {
            val r=config?.optJSONObject("recording")?:JSONObject()
            val days=(config?.optJSONObject("security")?.optInt("retentionDays",365)?:365).coerceIn(30,3650)
            return RecordingPolicy(r.optBoolean("enabled",true),r.optBoolean("nativeImport",true),r.optBoolean("manual",true),r.optString("analysis","manual"),
                r.optInt("audioDays",days).coerceIn(1,days),r.optString("disclosure").ifBlank{DISCLOSURE})
        }
    }
}

/** A file of the dialer that may be the recording of a call. It is not opened or copied before the employee agrees. */
data class Candidate(val uri:String,val name:String,val saved:Long,val millis:Long,val size:Long,val elsewhere:Boolean) {
    val key get()="$uri:$size:$saved"
    companion object {
        fun write(list:List<Candidate>)=JSONArray().also{a->list.forEach{c->a.put(JSONObject().put("uri",c.uri).put("name",c.name).put("saved",c.saved).put("millis",c.millis).put("size",c.size).put("elsewhere",c.elsewhere))}}.toString()
        fun read(raw:String):List<Candidate> = try{JSONArray(raw.ifEmpty{"[]"}).let{a->(0 until a.length()).map{a.getJSONObject(it)}.map{Candidate(it.getString("uri"),it.getString("name"),it.getLong("saved"),it.getLong("millis"),it.getLong("size"),it.optBoolean("elsewhere"))}}}catch(_:Exception){emptyList()}
    }
}

/**
 * Where a recording can come from. Priority CRM never records telephone audio itself: Android does not allow it.
 * Another source is added here and in RECORDING_SOURCES of the server; matching, queue and upload stay the same.
 */
enum class RecordingSource(val key:String,val label:String) {
    NATIVE("native_dialer","Automatic import from the phone's dialer"),
    MANUAL("manual","Attached or shared by the employee"),
    VOIP("voip","In-app internet call"),
    PROVIDER("provider","Telephone provider");
    /** Null when it works on this phone in this business, otherwise what is missing. */
    fun missing(ctx:Context,policy:RecordingPolicy):String?=when{
        this==VOIP->"Not available. The app has no internet calling yet."
        this==PROVIDER->"Not available. It needs an approved telephone provider that carries the employee's calls."
        !policy.enabled->"Your business has switched call recordings off."
        this==MANUAL->if(policy.manual)null else "Your business does not allow attaching recordings by hand."
        !policy.nativeImport->"Your business does not allow automatic import."
        !BuildConfig.CALL_LOG_ENABLED->"Only in the internal version of the app."
        !AutoCallCapture.canReadLog(ctx)->"Turn on automatic call logging first."
        !AutoCallCapture.canReadAudio(ctx)->"Turn on dialer recording import first."
        else->null
    }
}

/** What is known about the recorder of this phone. A brand's documentation is no proof, so the files found count more. */
object RecorderGuide {
    data class Guide(val maker:String,val export:String,val steps:String)
    private val google=Guide("Phone by Google","It keeps recordings inside the app and shares them one at a time. Automatic import is not possible.","In the Phone app open the call under Recents, tap the recording, then Share, and choose Priority CRM.")
    private val samsung=Guide("Samsung Phone","It normally saves files under Recordings/Call, which the CRM can read.","Phone app, More options, Settings, Record calls. Samsung offers it only in some countries and models.")
    private val xiaomi=Guide("Xiaomi, Redmi or POCO dialer","Its own dialer saves files under MIUI/sound_recorder/call_rec. Models that ship with Phone by Google do not.","Phone app, Settings, Call recording. It depends on model, region and network.")
    private val oppo=Guide("Oppo, Realme or OnePlus dialer","The ODialer app can save recordings as files. Models that ship with Phone by Google do not.","Phone app, Settings, Call recording.")
    private val other=Guide("This phone's dialer","It is not known whether it can record or save files.","Look for Call recording in the settings of the Phone app. Without it, no recording is possible.")
    fun of(dialer:String,maker:String):Guide=when{
        dialer=="com.google.android.dialer"->google
        dialer.startsWith("com.samsung.")||maker.equals("samsung",true)->samsung
        dialer.startsWith("com.android.contacts")&&maker.lowercase() in setOf("xiaomi","redmi","poco")->xiaomi
        maker.lowercase() in setOf("xiaomi","redmi","poco")->xiaomi
        dialer.contains("oplus")||dialer.contains("coloros")||maker.lowercase() in setOf("oppo","realme","oneplus")->oppo
        else->other
    }
    data class Report(val guide:Guide,val model:String,val found:Int,val last:Long,val readable:Boolean)
    fun check(ctx:Context):Report {
        val dialer=ctx.getSystemService(android.telecom.TelecomManager::class.java)?.defaultDialerPackage.orEmpty()
        val readable=AutoCallCapture.canReadAudio(ctx)
        val files=if(readable)Phone.dialerRecordings(ctx,System.currentTimeMillis()-90L*86_400_000) else emptyList()
        return Report(of(dialer,android.os.Build.MANUFACTURER.orEmpty()),android.os.Build.MANUFACTURER+" "+android.os.Build.MODEL+", Android "+android.os.Build.VERSION.RELEASE,files.size,files.maxOfOrNull{it.date}?:0,readable)
    }
}
