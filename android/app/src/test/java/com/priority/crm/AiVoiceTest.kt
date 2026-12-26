package com.priority.crm

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.IOException

class AiVoiceTest {
    private val on=JSONObject("""{"modules":{"aivoice":{"enabled":true}}}""")
    private fun user(voice:String)=Access.from(JSONObject("""{"owner":false,"memberId":"m1","access":{"scope":"own","modules":{},"voice":$voice}}"""),"m1")

    @Test fun moduleIsOffUnlessSwitchedOnAndPermitted(){
        assertTrue(AiVoice.allowed(user("""{"view":true}"""),on))
        assertFalse("permission missing",AiVoice.allowed(user("""{"view":false,"transcripts":true}"""),on))
        assertFalse("older server",AiVoice.allowed(Access.from(JSONObject("""{"owner":true}"""),"me"),on))
        assertFalse("module off",AiVoice.allowed(user("""{"view":true}"""),JSONObject("""{"modules":{"aivoice":{"enabled":false}}}""")))
        assertFalse("module not configured",AiVoice.allowed(user("""{"view":true}"""),JSONObject("""{"modules":{}}""")))
        assertFalse("settings not synced",AiVoice.allowed(user("""{"view":true}"""),null))
    }
    @Test fun refusalsRemoveTheSavedCopyAndBeingOfflineKeepsIt(){
        assertEquals(AiVoice.Failure.SIGNED_OUT,AiVoice.failure(ApiError(401,"x"),false))
        assertEquals(AiVoice.Failure.DROP,AiVoice.failure(ApiError(400,"Your role does not include this AI Voice feature."),false))
        assertEquals(AiVoice.Failure.DROP,AiVoice.failure(ApiError(403,"x"),false))
        assertEquals(AiVoice.Failure.KEEP,AiVoice.failure(ApiError(429,"x"),false))
        assertEquals(AiVoice.Failure.KEEP,AiVoice.failure(ApiError(500,"x"),false))
        assertEquals(AiVoice.Failure.KEEP,AiVoice.failure(IOException("offline"),false))
        assertEquals("withdrawn customers must not linger",AiVoice.Failure.DROP,AiVoice.failure(IOException("offline"),true))
    }
    @Test fun snapshotKeepsRealAndSimulatedApartAndSurvivesNulls(){
        val s=VoiceSnapshot.parse("""{"at":1,"workspace":"Demo","permissions":{"transcripts":true,"recordings":false},"simulation":{"calls":6,"connected":5,"qualified":2,"appointments":1},"live":{"calls":0,"connected":0,"qualified":0,"appointments":0},
            "attention":{"check":1,"suspended":2,"handoffs":1,"appointments":1},"campaigns":[{"id":"c","name":"Spring","mode":"simulation","status":"running","leads":6,"finished":5,"stopReason":null}],
            "calls":[{"id":"k1","lead":"l1","leadName":"A","phone":"Demo lead","agentName":"Asha","campaignName":"Spring","mode":"simulation","direction":"outbound","status":"completed","outcome":"handoff","startedAt":5,"seconds":26,"handoff":"requested","handoffTo":null,"recorded":false,"summary":"Kitchen","reviewed":false},
                     {"id":"k2","lead":null,"leadName":"Unknown caller","mode":"live","direction":"inbound","status":"in_progress","outcome":"","startedAt":6,"seconds":0,"handoff":"closed"}],
            "appointments":[{"id":"p1","lead":"l1","leadName":"A","startsAt":9,"minutes":30,"status":"requested","mode":"simulation"},{"id":"p2","lead":"l1","leadName":"A","startsAt":9,"minutes":30,"status":"confirmed","mode":"live"}]}""",77)!!
        assertEquals(6,s.simulation.calls);assertEquals(0,s.live.calls);assertTrue(s.transcripts);assertFalse(s.recordings)
        assertEquals(listOf("k1"),s.requests.map{it.id});assertEquals(listOf("p1"),s.undecided.map{it.id})
        assertFalse(s.calls[0].live);assertTrue(s.calls[1].live);assertEquals("",s.calls[0].handoffTo);assertEquals("",s.calls[1].lead)
        assertEquals("Human requested",s.calls[0].label);assertEquals("In progress",s.calls[1].label);assertEquals("",s.campaigns[0].stopReason)
        assertNull(VoiceSnapshot.parse("not json",1))
    }
    @Test fun serviceStatesAreHonestAndOlderServersStillWork(){
        val base=""""simulation":{},"live":{},"calls":[{"id":"q","outcome":"qualified"},{"id":"a","outcome":"appointment"},{"id":"n","outcome":"not_interested"}]"""
        val old=VoiceSnapshot.parse("{$base}",1)!!
        assertTrue(old.services.isEmpty());assertEquals(0,old.followUps);assertFalse(old.realCalls);assertEquals(listOf("q","a"),old.qualified.map{it.id})
        val s=VoiceSnapshot.parse("""{$base,"followUps":3,"voice":{"realCalls":false,"engine":{"state":"down"},"providers":[{"kind":"stt","name":"A","enabled":true,"health":"ok"},{"kind":"llm","name":"B","enabled":true,"health":"failing"},{"kind":"tts","name":"C","enabled":true,"health":null},{"kind":"telephony","name":"D","enabled":false,"health":"ok"}]}}""",1)!!
        assertEquals(3,s.followUps)
        assertEquals(listOf("Not available","Test passed","Test failed","Not tested","Off"),s.services.map{it.state})
        assertEquals(listOf(false,true,false,null,null),s.services.map{it.good})
    }
    @Test fun callDetailWithoutPermissionHasNoTranscript(){
        val d=VoiceCallDetail.from(JSONObject("""{"call":{"id":"k","mode":"live","reviewed":false},"transcriptAllowed":false,"recordingAllowed":false}"""))
        assertTrue(d.turns.isEmpty());assertEquals("",d.requirement);assertFalse(d.transcriptAllowed)
    }
    @Test fun onlyUnreadVoiceNoticesAreAnnounced(){
        val rows=listOf("""{"id":"1","title":"Qualified lead","read":false}""","""{"id":"2","title":"Qualified lead","read":true}""","""{"id":"3","title":"Lead assigned","read":false}""").map{JSONObject(it)}
        assertEquals(listOf("1"),AiVoice.notices(rows).map{it.optString("id")})
    }
}
