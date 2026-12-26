package com.priority.crm

import com.priority.crm.ui.parseLeadCsv
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

/** Configured stages, member rights and recording matching: the rules the phone shares with the web. */
class WorkspaceTest {
    private fun config(vararg stages:String)=JSONObject("""{"pipelines":[{"stages":[${stages.joinToString(",")}]}]}""")
    private val school=Pipeline.from(config(*listOf("Enquiry","Counselling","Demo Attended","Documents","Enrolled","Dropped").mapIndexed{i,n->"""{"id":"stage_$i","name":"$n"}"""}.toTypedArray()))
    private fun lead(stage:String)=JSONObject().put("stage",stage)

    @Test fun configuredStagesDecideWhatIsWonLostAndOpen(){
        assertEquals("Enquiry",school.first)
        assertEquals(listOf("open","open","open","open","won","lost"),school.names.map(school::outcome))
        assertEquals(listOf(0,1,2,3,4,5),school.names.map(school::tone))
        val own=Pipeline.from(config("""{"name":"Start"}""","""{"name":"Paid","outcome":"won"}""","""{"name":"Won","outcome":"open"}""","""{"name":"Away","outcome":"lost"}"""))
        assertTrue(own.isWon("Paid"));assertTrue("the setting beats the name",own.isOpen("Won"));assertFalse(own.isOpen("Away"))
        assertEquals("Won",Pipeline.from(null).names[4]);assertTrue(Pipeline.from(null).isWon("Won"))
    }
    @Test fun leadsInAStageThatWasRemovedStayVisible(){
        val shown=school.columns(listOf(lead("Enquiry"),lead("New"),lead("New"),lead("Old stage")))
        assertEquals(school.names+listOf("New","Old stage"),shown)
        assertEquals("every lead has a column",0,listOf(lead("New"),lead("Dropped")).count{it.optString("stage") !in school.columns(listOf(lead("New")))})
    }
    @Test fun importedLeadsStartInTheFirstConfiguredStage(){
        assertEquals("Enquiry",parseLeadCsv("Name,Phone\nAsha,9876500001",emptyList(),"me","a.csv",school.first).rows.getJSONObject(0).getString("stage"))
    }

    private val roles=JSONObject("""{"roles":[{"name":"Telecaller","scope":"team","modules":{"leads":{"read":true,"create":false,"edit":true,"delete":false,"export":false}}},{"name":"Owner","scope":"all","modules":{}}]}""")
    private fun can(rights:JSONObject,m:String,a:String)=rights.getJSONObject("modules").getJSONObject(m).getBoolean(a)
    @Test fun aMemberWithoutOwnRulesShowsTheRoleAndOwnRulesNeverWidenTheRest(){
        val role=MemberRights.of(JSONObject("""{"role":"Telecaller"}"""),roles)
        assertEquals("team",role.getString("scope"));assertTrue(can(role,"leads","edit"));assertFalse(can(role,"leads","create"))
        val sales=MemberRights.of(JSONObject("""{"role":"Sales","access":null}"""),null)
        assertEquals("own",sales.getString("scope"));assertFalse(can(sales,"leads","export"));assertFalse(can(sales,"calls","listen"))
        val partial=MemberRights.of(JSONObject("""{"role":"Sales","access":{"modules":{"tasks":{"read":true,"create":true,"edit":true,"delete":true,"export":false}}}}"""),null)
        assertTrue(can(partial,"tasks","delete"));assertFalse(can(partial,"leads","delete"));assertEquals("own",partial.getString("scope"))
        assertFalse("not even a manager may listen to calls by leaving it out",can(MemberRights.of(JSONObject("""{"role":"Manager","access":{"modules":{}}}"""),null),"calls","listen"))
        assertEquals("own",MemberRights.of(JSONObject("""{"role":"Owner"}"""),roles).getString("scope"))
    }

    private val noon=1_760_000_000_000L
    private fun call(at:Long,seconds:Long,number:String="+919876500001")=HistoryCall(at,seconds,"Outgoing",if(seconds>0)"Connected" else "Not answered",number)
    private fun file(savedAt:Long,seconds:Long,name:String="Asha_1200.m4a",path:String="Recordings/Call/")=CallAudio(name,path,savedAt,seconds*1000)
    @Test fun theRecordingOfThisCallIsFound(){
        val c=call(noon,120)
        assertEquals(1,RecordingMatch.pick(c,listOf(file(noon+900_000,300),file(noon+125_000,121)),listOf(c)))
        assertEquals("ringing comes on top",0,RecordingMatch.pick(c,listOf(file(noon+170_000,120)),listOf(c)))
        assertEquals("the number settles which file it is",1,RecordingMatch.pick(c,listOf(file(noon+125_000,119),file(noon+126_000,118,"Call_9876500001_20261226.m4a")),listOf(c)))
    }
    @Test fun aDoubtfulRecordingIsNeverAttached(){
        val unanswered=call(noon,0);val talk=call(noon,120)
        assertNull("nobody answered",RecordingMatch.pick(unanswered,listOf(file(noon+60_000,60)),listOf(unanswered)))
        assertNull("another call, twenty minutes later",RecordingMatch.pick(talk,listOf(file(noon+1_200_000,120)),listOf(talk)))
        assertNull("much longer than the call",RecordingMatch.pick(talk,listOf(file(noon+125_000,600)),listOf(talk)))
        assertNull("much shorter than the call",RecordingMatch.pick(talk,listOf(file(noon+125_000,20)),listOf(talk)))
        assertNull("names another customer",RecordingMatch.pick(talk,listOf(file(noon+125_000,120,"9876500002_1200.m4a")),listOf(talk)))
        assertNull("two files fit",RecordingMatch.pick(talk,listOf(file(noon+125_000,120),file(noon+130_000,121)),listOf(talk)))
        val short=call(noon,20);val next=call(noon+60_000,22,"+919876500002")
        assertNull("the file fits two customers",RecordingMatch.pick(short,listOf(file(noon+85_000,21)),listOf(short,next)))
        assertEquals("unless its name says whose it is",0,RecordingMatch.pick(short,listOf(file(noon+85_000,21,"9876500001.m4a")),listOf(short,next)))
    }
    @Test fun onlyCallRecordingFoldersCount(){
        listOf("Recordings/Call/","MIUI/sound_recorder/call_rec/","Music/Recordings/Call Recordings/","Record/PhoneRecord/","Sounds/CallRecord/").forEach{assertTrue(it,RecordingMatch.isCallRecording("Asha.m4a",it))}
        listOf("Recordings/Voice Recorder/","Music/","Music/Recorded lectures/").forEach{assertFalse(it,RecordingMatch.isCallRecording("Lecture record 4.m4a",it))}
    }
}
