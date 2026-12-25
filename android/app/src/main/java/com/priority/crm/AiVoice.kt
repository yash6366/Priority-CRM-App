package com.priority.crm

import android.content.Context
import androidx.room.Entity
import androidx.room.PrimaryKey
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException

/** Last AI Voice overview from the server, bound to one CRM origin and employee. Transcripts and audio are never stored. */
@Entity(tableName="voice_cache")
data class VoiceCache(@PrimaryKey val id:String,val ownerScope:String,val json:String,val fetched:Long)

private fun JSONObject.text(key:String)=if(isNull(key))"" else optString(key)
private fun JSONObject.time(key:String)=if(isNull(key))0L else optLong(key)
private fun <T> JSONArray?.rows(make:(JSONObject)->T):List<T> = if(this==null)emptyList() else (0 until length()).mapNotNull{optJSONObject(it)}.map(make)

data class VoiceCounts(val calls:Int,val connected:Int,val qualified:Int,val appointments:Int) {
    companion object { fun from(j:JSONObject?)=VoiceCounts(j?.optInt("calls")?:0,j?.optInt("connected")?:0,j?.optInt("qualified")?:0,j?.optInt("appointments")?:0) }
}
data class VoiceCall(val id:String,val lead:String,val leadName:String,val phone:String,val agent:String,val campaign:String,val live:Boolean,val inbound:Boolean,
    val status:String,val outcome:String,val startedAt:Long,val seconds:Int,val handoff:String,val handoffTo:String,val recorded:Boolean,val summary:String,val reviewed:Boolean) {
    val label get()=AiVoice.outcome(outcome.ifBlank{status})
    companion object { fun from(j:JSONObject)=VoiceCall(j.text("id"),j.text("lead"),j.text("leadName"),j.text("phone"),j.text("agentName"),j.text("campaignName"),j.text("mode")=="live",j.text("direction")=="inbound",
        j.text("status"),j.text("outcome"),j.time("startedAt"),j.optInt("seconds"),j.text("handoff"),j.text("handoffTo"),j.optBoolean("recorded"),j.text("summary"),j.optBoolean("reviewed")) }
}
data class VoiceCampaign(val id:String,val name:String,val live:Boolean,val status:String,val leads:Int,val finished:Int,val stopReason:String)
data class VoiceAppointment(val id:String,val lead:String,val leadName:String,val startsAt:Long,val minutes:Int,val status:String,val live:Boolean)

/** Parsed server payload of the `mobile` action. */
data class VoiceSnapshot(val fetched:Long,val workspace:String,val transcripts:Boolean,val recordings:Boolean,val simulation:VoiceCounts,val live:VoiceCounts,
    val needsCheck:Int,val onHold:Int,val calls:List<VoiceCall>,val campaigns:List<VoiceCampaign>,val appointments:List<VoiceAppointment>) {
    val requests get()=calls.filter{it.handoff=="requested"||it.handoff=="accepted"}
    val undecided get()=appointments.filter{it.status=="requested"}
    companion object {
        fun parse(json:String,fetched:Long):VoiceSnapshot? = try{
            val j=JSONObject(json);val can=j.optJSONObject("permissions");val todo=j.optJSONObject("attention")
            VoiceSnapshot(fetched,j.text("workspace"),can?.optBoolean("transcripts")==true,can?.optBoolean("recordings")==true,VoiceCounts.from(j.optJSONObject("simulation")),VoiceCounts.from(j.optJSONObject("live")),
                todo?.optInt("check")?:0,todo?.optInt("suspended")?:0,
                j.optJSONArray("calls").rows{VoiceCall.from(it)},
                j.optJSONArray("campaigns").rows{VoiceCampaign(it.text("id"),it.text("name"),it.text("mode")=="live",it.text("status"),it.optInt("leads"),it.optInt("finished"),it.text("stopReason"))},
                j.optJSONArray("appointments").rows{VoiceAppointment(it.text("id"),it.text("lead"),it.text("leadName"),it.time("startsAt"),it.optInt("minutes"),it.text("status"),it.text("mode")=="live")})
        }catch(_:Exception){null}
    }
}
data class VoiceTurn(val agent:Boolean,val text:String,val source:String)
/** One call opened online. Held in memory by the screen only. */
data class VoiceCallDetail(val call:VoiceCall,val requirement:String,val answers:List<Pair<String,String>>,val objections:List<String>,val unanswered:List<String>,val madeBy:String,val reviewedAt:Long,
    val turns:List<VoiceTurn>,val transcriptAllowed:Boolean,val recordingAllowed:Boolean) {
    companion object {
        private fun JSONObject?.list(key:String):List<String>{val a=this?.optJSONArray(key)?:return emptyList();return (0 until a.length()).map{a.optString(it)}.filter{it.isNotBlank()}}
        fun from(j:JSONObject):VoiceCallDetail{
            val s=j.optJSONObject("summary")
            return VoiceCallDetail(VoiceCall.from(j.getJSONObject("call")),s?.text("requirement").orEmpty(),s?.optJSONArray("answers").rows{it.text("question") to it.text("answer")},s.list("objections"),s.list("unanswered"),
                s?.text("generatedBy").orEmpty(),s?.time("reviewedAt")?:0,j.optJSONObject("transcript")?.optJSONArray("turns").rows{VoiceTurn(it.text("who")=="agent",it.text("text"),it.text("source"))},
                j.optBoolean("transcriptAllowed"),j.optBoolean("recordingAllowed"))
        }
    }
}

object AiVoice {
    const val CACHE_ID="mobile"
    const val EXTRA="open_ai_voice"
    const val NOTIFICATION=1003
    const val SIM_NOTE="AI conversations run on the CRM server through a calling provider. Calls made with this phone’s SIM are ordinary calls between people: Android does not let any app join, listen to or speak on them."
    private val OUTCOMES=mapOf("qualified" to "Qualified","appointment" to "Appointment requested","callback" to "Callback requested","handoff" to "Human requested","opted_out" to "Opted out","not_interested" to "Not interested",
        "enquiry" to "Enquiry noted","no_answer" to "No answer","incomplete" to "Ended early","unknown" to "Check with provider")
    fun outcome(key:String)=OUTCOMES[key]?:key.replace('_',' ').replaceFirstChar{it.uppercase()}
    /** Titles the server gives its AI Voice notices (server/aivoice/calls.mjs). */
    val NOTICES=setOf("Qualified lead","Appointment requested","Callback requested","Customer wants a person","Question to answer","Check an AI call")
    fun notices(all:List<JSONObject>)=all.filter{!it.optBoolean("read")&&it.optString("title") in NOTICES}

    /** The module is optional, so it counts as off unless the workspace switched it on. The server decides again on every request. */
    fun allowed(access:Access,studioConfig:JSONObject?)=
        studioConfig?.optJSONObject("modules")?.optJSONObject("aivoice")?.optBoolean("enabled",false)==true && access.canVoice("view")

    /** What a failed refresh means for the copy on the phone. */
    enum class Failure { SIGNED_OUT, DROP, KEEP }
    fun failure(e:Exception,accessChanged:Boolean):Failure=when{
        e is ApiError&&e.status==401->Failure.SIGNED_OUT
        e is ApiError&&e.status in 400..499&&e.status!=429&&e.status!=408->Failure.DROP
        accessChanged->Failure.DROP
        else->Failure.KEEP
    }
    /**
     * Refreshes the cached overview. Caller holds [Sync.lock]. A refusal removes the copy; being offline keeps it,
     * unless records were withdrawn meanwhile ([accessChanged]), when an old copy could still name those customers.
     */
    suspend fun refresh(ctx:Context,api:Api,scope:String,access:Access,studioConfig:JSONObject?,accessChanged:Boolean=false){
        val dao=CrmDatabase.get(ctx).dao()
        if(!allowed(access,studioConfig)){dao.clearVoice();return}
        try{
            val json=api.aiVoice("mobile").toString()
            if(VoiceSnapshot.parse(json,0)==null)throw IOException("Unreadable AI Voice data")
            dao.putVoice(VoiceCache(CACHE_ID,scope,json,System.currentTimeMillis()))
        }catch(e:IOException){
            when(failure(e,accessChanged)){Failure.SIGNED_OUT->throw e;Failure.DROP->dao.clearVoice();Failure.KEEP->{}}
        }
    }
}
