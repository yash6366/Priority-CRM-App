package com.priority.crm

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.File

class BusinessTest {
    private val account=Session("https://crm.example","cookie","same@example.test","employee-1",1000)
    private val agency=account.copy(business="main")
    private val academy=account.copy(business="ws_academy")

    @Test fun eachBusinessHasItsOwnScopeAndTheAccountStaysRecognisable(){
        assertNotEquals(WorkspaceBinding.scope(agency),WorkspaceBinding.scope(academy))
        assertTrue(WorkspaceBinding.sameEmployee(WorkspaceBinding.scope(academy),agency))
        assertTrue("queued by an older version",WorkspaceBinding.sameEmployee(WorkspaceBinding.scope(account),agency))
        assertFalse(WorkspaceBinding.sameEmployee(WorkspaceBinding.scope(agency),agency.copy(identity="employee-2")))
        assertFalse(WorkspaceBinding.sameEmployee(WorkspaceBinding.scope(agency),agency.copy(origin="https://other.example")))
        assertEquals("ws_academy",WorkspaceBinding.businessOf(WorkspaceBinding.scope(academy)))
        assertEquals("",WorkspaceBinding.businessOf(WorkspaceBinding.scope(account)))
    }
    @Test fun settingsComeFromTheOpenBusinessWhateverTheirId(){
        fun config(id:String,stage:String)=JSONObject("""{"id":"$id","kind":"studio_config","rev":2,"config":{"pipelines":[{"stages":[{"name":"$stage"}]}]}}""")
        assertEquals("Applied",CrmData(listOf(config("priority_studio_config_ws_academy","Applied"))).pipeline.first)
        assertEquals("a CRM without businesses open sends all of them","New",CrmData(listOf(config("priority_studio_config_ws_academy","Applied"),config("priority_studio_config","New"))).pipeline.first)
        assertNull(CrmData.EMPTY.studioConfig)
    }
    @Test fun stageRulesAcceptOwnAndExtraFieldsAndNameWhatIsMissing(){
        val config=JSONObject("""{"pipelines":[{"stages":[{"name":"Won","requiredFields":["email","budget"]}]}],"leadFields":[{"key":"budget","label":"Budget"}]}""")
        val lead=JSONObject("""{"email":"a@example.test","custom":{"budget":"5"}}""")
        assertNull(StageRules.problem(config,lead,"Won"))
        assertNull("a stage without rules",StageRules.problem(config,JSONObject(),"New"))
        assertEquals(listOf("email","budget"),StageRules.missing(config,JSONObject("""{"custom":{"budget":" "}}"""),"Won"))
        assertTrue(StageRules.problem(config,JSONObject("""{"email":"a@example.test"}"""),"Won")!!.contains("Budget"))
    }
    @Test fun extraFieldsAreMergedOneByOne(){
        val base=JSONObject("""{"id":"l","kind":"lead","rev":1,"name":"A","custom":{"budget":"1","area":"x"}}""")
        val local=JSONObject("""{"id":"l","kind":"lead","rev":1,"name":"A","custom":{"budget":"2","area":"x"}}""")
        val server=JSONObject("""{"id":"l","kind":"lead","rev":2,"name":"A","custom":{"budget":"1","area":"y","new":"z"}}""")
        val out=Conflicts.reapply("lead",base,local,server,emptyMap()).getJSONObject("custom")
        assertEquals("2",out.getString("budget"));assertEquals("y",out.getString("area"));assertEquals("z",out.getString("new"))
        val both=JSONObject("""{"id":"l","kind":"lead","rev":2,"name":"A","custom":{"budget":"3","area":"x"}}""")
        assertThrows(IllegalArgumentException::class.java){Conflicts.reapply("lead",base,local,both,emptyMap())}
        assertEquals("2",Conflicts.reapply("lead",base,local,both,mapOf("custom.budget" to Conflicts.Pick.LOCAL)).getJSONObject("custom").getString("budget"))
    }
    @Test fun memberConflictsKeepRightsTheEmployeeDidNotTouch(){
        val base=JSONObject("""{"id":"m","kind":"member","rev":1,"name":"A","role":"Sales","enabled":true}""")
        val local=JSONObject("""{"id":"m","kind":"member","rev":1,"name":"A B","role":"Sales","enabled":true}""")
        val server=JSONObject("""{"id":"m","kind":"member","rev":2,"name":"A","role":"Sales","enabled":true,"access":{"scope":"team"}}""")
        val out=Conflicts.reapply("member",base,local,server,emptyMap())
        assertEquals("A B",out.getString("name"));assertEquals("team",out.getJSONObject("access").getString("scope"))
    }
    @Test fun aBusinessAdminMaySetUpTheBusinessButIsNotTheOwner(){
        val a=Access.from(JSONObject("""{"owner":false,"admin":true,"memberId":"m1","access":{"scope":"all"}}"""),"acct")
        assertTrue(a.admin);assertFalse(a.owner);assertEquals("m1",a.memberId)
        assertFalse(Access.from(JSONObject("""{"owner":false,"memberId":"m2"}"""),"acct").admin)
        assertEquals("all",MemberRights.of(JSONObject("""{"role":"Business Admin"}"""),null).getString("scope"))
    }
    @Test fun onlyAProvenLossOfTheKeyCountsAsLost(){
        assertTrue(DataKey.permanent(javax.crypto.AEADBadTagException()))
        assertTrue(DataKey.permanent(RuntimeException(java.security.UnrecoverableKeyException())))
        assertFalse(DataKey.permanent(java.security.ProviderException("Keystore operation failed")))
        assertFalse(DataKey.permanent(java.security.KeyStoreException()))
    }
    @Test fun leadStatesUseTheWordsOfTheServer(){
        val source=generateSequence(File("").absoluteFile){it.parentFile}.map{File(it,"app/lead-lifecycle.mjs")}.first{it.isFile}.readText()
        val block=source.substringAfter("export const AI_STATES = {").substringBefore("\n};")
        val words=Regex("(\\w+): \\{ label: \"([^\"]+)\"").findAll(block).associate{it.groupValues[1] to it.groupValues[2]}
        assertEquals(words,LeadStates.AI)
        fun map(name:String)=Regex("(\\w+): \"([^\"]+)\"").findAll(source.substringAfter("export const $name = {").substringBefore("};")).associate{it.groupValues[1] to it.groupValues[2]}
        assertEquals(map("HANDOVER_STATUS"),LeadStates.HANDOVER);assertEquals(map("HANDOVER_REASONS"),LeadStates.REASON)
    }
    @Test fun factsKeepCustomerWordsApartFromSuggestions(){
        fun fact(json:String)=CallFact.from(JSONObject(json))
        assertTrue(fact("""{"field":"budget","value":"5","status":"confirmed","agreed":null,"excerpt":"five"}""").sure)
        assertFalse(fact("""{"field":"budget","value":"5","status":"inferred","suggested":true,"agreed":null}""").sure)
        assertFalse(fact("""{"field":"budget","value":"5","status":"verified","rejected":true,"reviewedBy":"x"}""").sure)
        val d=HandoverDetail.from(JSONObject("""{"handover":{"id":"h","lead":"l","status":"assigned","rev":1},"lead":{"name":"Asha","phone":"9"},"facts":[],"summary":{"requirement":"Kitchen","answers":[{"question":"When?","answer":"June"}]},"transcript":null}"""))
        assertNull("no access to the conversation",d.turns);assertEquals(listOf("Wants" to "Kitchen","When?" to "June"),d.summary);assertEquals("accepted",d.handover.next.first().first)
    }

    @Test fun rolesAreThoseOfTheServer(){
        val source=generateSequence(java.io.File("").absoluteFile){it.parentFile}.map{java.io.File(it,"app/config-studio.mjs")}.first{it.isFile}.readText().substringAfter("const SYSTEM_ROLES = [").substringBefore("];")
        assertEquals(Regex("\\[\"\\w+\", \"([^\"]+)\", \"(\\w+)\"\\]").findAll(source).map{it.groupValues[1] to it.groupValues[2]}.filter{it.first!="Owner"}.toMap(),MemberRights.ROLES.toMap())
        assertFalse("only the Super Admin makes admins","Business Admin" in MemberRights.choices(null,false,""));assertTrue("Business Admin" in MemberRights.choices(null,true,""))
        assertTrue("an older name stays","Business Owner" in MemberRights.choices(null,true,"Business Owner"))
    }
    @Test fun aNewPasswordIsCheckedOnThePhone(){
        assertNotNull(Rules.newPassword("short",""));assertNotNull(Rules.newPassword("long enough","long enougg"));assertNull(Rules.newPassword("long enough","long enough"))
    }
    @Test fun aTemporaryPasswordRemindsUntilTheAccountLocks(){
        val h=3_600_000L;val now=1_000*h
        assertEquals(24,PasswordReminder.hours(now+24*h,now));assertEquals(1,PasswordReminder.hours(now+1,now));assertEquals(0,PasswordReminder.hours(now-1,now))
        assertEquals(6*h,PasswordReminder.nextDelay(now+24*h,now));assertEquals("once more two hours before",3*h,PasswordReminder.nextDelay(now+5*h,now));assertNull(PasswordReminder.nextDelay(now-1,now))
        assertEquals(0L,PasswordReminder.until(org.json.JSONObject("{\"temporaryUntil\":null}")));assertEquals(5L,PasswordReminder.until(org.json.JSONObject("{\"temporaryUntil\":5}")));assertEquals(0L,PasswordReminder.until(null))
    }
}
