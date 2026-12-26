package com.priority.crm

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.File

/** Which call belongs to which session, and which file belongs to which call. A doubt must stay a doubt. */
class CallRecordingTest {
    private val noon=1_760_000_000_000L
    private val asha="+919876500001";private val ravi="9876500002"
    private fun out(at:Long,seconds:Long,number:String)=HistoryCall(at,seconds,"Outgoing",if(seconds>0)"Connected" else "Not answered",number)
    private fun open(id:String,at:Long,number:String)=CallSessions.Open(id,number,at)
    private fun file(at:Long,seconds:Long,name:String="Asha.m4a",path:String="Recordings/Call/")=CallAudio(name,path,at,seconds*1000)

    @Test fun twoCustomersOneAfterTheOtherGetTheirOwnCalls(){
        val a=out(noon+8_000,60,"09876500001");val b=out(noon+90_000,30,"+91 98765 00002")
        assertEquals(mapOf("s1" to a,"s2" to b),CallSessions.match(listOf(open("s2",noon+80_000,ravi),open("s1",noon,asha)),listOf(b,a),emptySet()))
    }
    @Test fun repeatedCallsToOneCustomerAreNotMixedUp(){
        val first=out(noon+5_000,0,asha);val second=out(noon+65_000,120,asha)
        val both=listOf(open("s1",noon,asha),open("s2",noon+60_000,asha))
        assertEquals(mapOf("s1" to first,"s2" to second),CallSessions.match(both,listOf(first,second),emptySet()))
        assertEquals("the first was never placed",mapOf("s2" to second),CallSessions.match(both,listOf(second),emptySet()))
        assertEquals("an entry has one call",emptyMap<String,HistoryCall>(),CallSessions.match(listOf(open("s1",noon,asha)),listOf(first),setOf(first.date)))
    }
    @Test fun otherCallsAreNotTakenForTheSession(){
        val s=listOf(open("s1",noon,asha))
        assertTrue(CallSessions.match(s,listOf(out(noon+5_000,60,ravi)),emptySet()).isEmpty())
        assertTrue("they called back",CallSessions.match(s,listOf(HistoryCall(noon+5_000,60,"Incoming","Connected",asha)),emptySet()).isEmpty())
        assertTrue("before the dialer opened",CallSessions.match(s,listOf(out(noon-60_000,60,asha)),emptySet()).isEmpty())
        assertTrue("an hour later",CallSessions.match(s,listOf(out(noon+3_600_000,60,asha)),emptySet()).isEmpty())
    }
    @Test fun aDoubtfulRecordingIsOfferedButNeverChosen(){
        val c=out(noon,120,asha)
        assertEquals(RecordingMatch.Sure(0),RecordingMatch.judge(c,listOf(file(noon+125_000,120)),listOf(c)))
        assertEquals(RecordingMatch.Unsure(listOf(0,1),emptySet()),RecordingMatch.judge(c,listOf(file(noon+125_000,120),file(noon+126_000,119)),listOf(c)))
        assertEquals("shorter, started late",RecordingMatch.Unsure(listOf(0),emptySet()),RecordingMatch.judge(c,listOf(file(noon+125_000,60)),listOf(c)))
        assertEquals(RecordingMatch.None,RecordingMatch.judge(c,listOf(file(noon+125_000,120,"Lecture.m4a","Music/")),listOf(c)))
        assertEquals("names somebody else",RecordingMatch.None,RecordingMatch.judge(c,listOf(file(noon+125_000,120,"Call_9876500002.m4a")),listOf(c)))
        assertEquals("nobody answered",RecordingMatch.None,RecordingMatch.judge(out(noon,0,asha),listOf(file(noon+20_000,20)),emptyList()))
    }
    @Test fun aPrivateCallIsNotOfferedForACustomer(){
        val c=out(noon,20,asha);val mother=out(noon+60_000,300,"9900000009")
        assertEquals("clearly the private one",RecordingMatch.None,RecordingMatch.judge(c,listOf(file(noon+365_000,300)),listOf(c,mother)))
        val short=out(noon+60_000,22,"9900000009")
        assertEquals("fits both, so the employee is warned",RecordingMatch.Unsure(listOf(0),setOf(0)),RecordingMatch.judge(c,listOf(file(noon+85_000,21)),listOf(c,short)))
    }
    @Test fun incomingCallsHaveRecordingsToo(){
        val c=HistoryCall(noon,90,"Incoming","Connected",asha)
        assertEquals(RecordingMatch.Sure(0),RecordingMatch.judge(c,listOf(file(noon+100_000,95)),listOf(c)))
    }

    @Test fun laterKnowledgeJoinsEarlier(){
        val end=JSONObject("""{"outcome":"Connected","minutes":2,"session":{"state":"ended","startedAt":5}}""")
        val both=Outbox.joinCall(end,JSONObject("""{"recording":{"state":"awaiting_import"},"session":{"sim":{"slot":2}}}"""))
        assertEquals("ended",both.getJSONObject("session").getString("state"));assertEquals(2,both.getJSONObject("session").getJSONObject("sim").getInt("slot"));assertEquals("Connected",both.getString("outcome"))
        val row=JSONObject("""{"id":"c","created":1,"outcome":"Dialling","session":{"state":"dialling","number":"9"}}""")
        val shown=Outbox.overlayCall(row,both)
        assertEquals(5,shown.getLong("created"));assertEquals("9",shown.getJSONObject("session").getString("number"));assertEquals("awaiting_import",RecordingState.of(shown))
        assertEquals("the server already holds it","uploaded",RecordingState.of(Outbox.overlayCall(JSONObject("""{"recording":{"state":"uploaded"}}"""),both)))
    }
    @Test fun phoneAndServerUseTheSameWords(){
        val source=generateSequence(File("").absoluteFile){it.parentFile}.map{File(it,"app/recordings.mjs")}.first{it.isFile}.readText()
        fun block(name:String)=source.substringAfter("export const $name = ").substringBefore(";")
        assertEquals(Regex("(\\w+): \"([^\"]+)\"").findAll(block("RECORDING_STATES")).associate{it.groupValues[1] to it.groupValues[2]},RecordingState.LABELS)
        assertEquals(Regex("\"(\\w+)\"").findAll(block("PHONE_STATES")).map{it.groupValues[1]}.toList(),RecordingState.PHONE)
        assertEquals(Regex("(?m)^  (\\w+): \\{").findAll(block("RECORDING_SOURCES")).map{it.groupValues[1]}.toList(),RecordingSource.entries.map{it.key})
        assertEquals(block("DISCLOSURE").trim('"'),RecordingPolicy.DISCLOSURE)
    }
    @Test fun theBusinessDecidesWhatIsAllowed(){
        val p=RecordingPolicy.from(JSONObject("""{"security":{"retentionDays":90},"recording":{"nativeImport":false,"audioDays":400}}"""))
        assertFalse(p.nativeImport);assertTrue(p.manual);assertEquals("never longer than everything else",90,p.audioDays)
        assertEquals(365,RecordingPolicy.from(null).audioDays);assertTrue(RecordingPolicy.from(JSONObject()).enabled)
    }
    @Test fun aBrandIsNamedByItsDialerFirst(){
        assertEquals("Phone by Google",RecorderGuide.of("com.google.android.dialer","OnePlus").maker)
        assertEquals("Samsung Phone",RecorderGuide.of("com.samsung.android.dialer","samsung").maker)
        assertEquals("This phone's dialer",RecorderGuide.of("com.vivo.dialer","vivo").maker)
    }
}
