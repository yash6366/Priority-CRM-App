package com.priority.crm

import org.json.JSONArray
import org.json.JSONObject

/** The same words as app/lead-lifecycle.mjs. A unit test compares both files. The server decides the states. */
object LeadStates {
    val AI=mapOf("new" to "New lead","eligibility" to "Eligibility check","pending" to "Pending AI assignment","assigned" to "AI assigned","scheduled" to "Scheduled","calling" to "Calling",
        "completed" to "Call completed","qualified" to "Qualified","callback" to "Callback requested","no_answer" to "No answer","not_interested" to "Not interested","invalid_number" to "Invalid number",
        "opted_out" to "Opted out","human_review" to "Human review","handed_over" to "Handed over to sales")
    val HANDOVER=mapOf("unassigned" to "Waiting for a person","assigned" to "Assigned","accepted" to "Accepted","contacted" to "Contacted","closed" to "Closed")
    val REASON=mapOf("qualified" to "Qualified","appointment" to "Wants an appointment","handoff" to "Asked for a person")
    fun label(map:Map<String,String>,key:String)=map[key]?:key.replace('_',' ').replaceFirstChar{it.uppercase()}
}

private fun JSONObject.words(key:String)=if(isNull(key))"" else optString(key)
private fun <T> JSONArray?.each(make:(JSONObject)->T):List<T> = if(this==null)emptyList() else (0 until length()).mapNotNull{optJSONObject(it)}.map(make)

/** An interested customer the AI passed to people. */
data class Handover(val id:String,val lead:String,val name:String,val service:String,val reason:String,val status:String,val person:String,val why:String,val simulation:Boolean,val created:Long,val rev:Int) {
    /** What the person can do next. The server allows only these steps, in this order. */
    val next:List<Pair<String,String>> get()=when(status){"assigned"->listOf("accepted" to "Accept","contacted" to "I contacted them");"accepted"->listOf("contacted" to "I contacted them");"contacted"->listOf("closed" to "Finish");else->emptyList()}
    companion object {
        fun from(j:JSONObject)=Handover(j.words("id"),j.words("lead"),j.words("leadName"),j.words("service"),j.words("reason"),j.words("status"),j.words("person"),j.words("why"),j.optBoolean("simulation"),j.optLong("createdAt"),j.optInt("rev"))
        fun list(j:JSONObject)=j.optJSONArray("handovers").each{from(it)}
    }
}
/** One detail from the call. The customer's own words, what a colleague checked and what the AI only suggests stay apart. */
data class CallFact(val name:String,val value:String,val words:String,val state:String,val sure:Boolean) {
    companion object {
        fun from(j:JSONObject):CallFact{
            val status=j.words("status")
            val (state,sure)=when{
                j.optBoolean("rejected")->"Wrong, says your team" to false
                j.words("reviewedBy").isNotBlank()||status=="verified"->"Checked by your team" to true
                j.optBoolean("suggested")||status=="inferred"->"AI suggestion, not said by the customer" to false
                !j.isNull("agreed")->"Customer confirmed" to true
                status=="confirmed"->"Said by the customer" to true
                status=="approximate"->"Said by the customer, approximate" to false
                else->"Not certain. Ask again" to false
            }
            return CallFact(j.words("field").replace('_',' ').replaceFirstChar{it.uppercase()},j.words("value"),j.words("excerpt"),state,sure)
        }
    }
}
/** Read online each time and kept in memory only. */
data class HandoverDetail(val handover:Handover,val phone:String,val facts:List<CallFact>,val summary:List<Pair<String,String>>,val turns:List<VoiceTurn>?) {
    companion object {
        private fun lines(v:Any?)=when(v){is JSONArray->(0 until v.length()).mapNotNull{v.opt(it) as? String}.joinToString("; ");is String->v;else->""}
        fun from(j:JSONObject):HandoverDetail{
            val s=j.optJSONObject("summary")
            val parts=listOf("Wants" to lines(s?.opt("requirement")),"Time asked for, in the customer’s words" to lines(s?.opt("requested")),"Questions to answer" to lines(s?.opt("unanswered")),"Check" to lines(s?.opt("review")),"Objections" to lines(s?.opt("objections")))+
                s?.optJSONArray("answers").each{it.words("question").ifBlank{"Answer"} to it.words("answer")}
            return HandoverDetail(Handover.from(j.getJSONObject("handover").put("leadName",j.optJSONObject("lead")?.words("name").orEmpty())),j.optJSONObject("lead")?.words("phone").orEmpty(),j.optJSONArray("facts").each{CallFact.from(it)},
                parts.filter{it.second.isNotBlank()},if(j.isNull("transcript"))null else j.optJSONArray("transcript").each{VoiceTurn(it.words("who")=="agent",it.words("text"),it.words("source"))})
        }
    }
}
