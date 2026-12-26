package com.priority.crm

import android.content.Context
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Bottom navigation, screens and offline lead creation with a signed-in synthetic session and an unreachable server. */
@RunWith(AndroidJUnit4::class)
class NavigationUiTest {
    @get:Rule val compose=createEmptyComposeRule()
    private val ctx:Context=ApplicationProvider.getApplicationContext()
    private var scenario:ActivityScenario<MainActivity>?=null
    @Before fun seed()=runBlocking{
        val dao=CrmDatabase.get(ctx).dao()
        Sync.purge(ctx)
        Vault(ctx).save(Session("https://crm.invalid","__Host-crm=test","qa@example.invalid","qa-user",System.currentTimeMillis()+3_600_000))
        dao.upsert(listOf(
            Record("lead-1","lead","""{"id":"lead-1","kind":"lead","rev":1,"name":"Synthetic Customer","phone":"9876500001","service":"Repairs","stage":"Qualified","owner":"me","channel":"Other","permission":"Unknown","created":1700000000000}"""),
            Record("task-1","task","""{"id":"task-1","kind":"task","rev":1,"title":"Send quote","due":${System.currentTimeMillis()-60000},"done":false,"lead":"lead-1","owner":"me"}"""),
            Record("note-1","note","""{"id":"note-1","kind":"note","rev":1,"lead":"lead-1","body":"Prefers mornings","created":1700000100000,"authorName":"QA"}""")))
        scenario=ActivityScenario.launch(MainActivity::class.java)
    }
    @After fun close(){scenario?.close()}

    @Test fun bottomNavigationReachesEveryTopLevelScreen(){
        compose.waitUntil(10_000){compose.onAllNodesWithTag("bottom-nav").fetchSemanticsNodes().isNotEmpty()||compose.onAllNodesWithTag("nav-rail").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithTag("tab-leads").performClick()
        compose.waitUntil(5_000){compose.onAllNodesWithText("Synthetic Customer").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithTag("tab-inbox").performClick();compose.onNodeWithText("No conversations").assertIsDisplayed()
        compose.onNodeWithTag("tab-calls").performClick();compose.onNodeWithText("No calls").assertIsDisplayed()
        compose.onNodeWithTag("tab-more").performClick();compose.onNodeWithTag("more-tasks").assertIsDisplayed()
        compose.onNodeWithTag("tab-home").performClick();compose.onNodeWithText("Follow-ups today").assertIsDisplayed()
    }

    @Test fun leadDetailShowsTimelineAndBackReturnsToList(){
        compose.waitUntil(10_000){compose.onAllNodesWithTag("tab-leads").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithTag("tab-leads").performClick()
        compose.waitUntil(5_000){compose.onAllNodesWithText("Synthetic Customer").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithText("Synthetic Customer").performClick()
        compose.onNodeWithTag("lead-detail").performScrollToNode(hasText("Prefers mornings"))
        compose.onNodeWithText("Prefers mornings").assertIsDisplayed()
        compose.onNodeWithTag("lead-detail").performScrollToNode(hasText("Send quote"))
        compose.onNodeWithTag("back").performClick()
        compose.onNodeWithTag("lead-list").assertIsDisplayed()
    }

    @Test fun aCustomerCanBeCalledWithOneTapButOnlyAfterTheTick(){
        compose.waitUntil(10_000){compose.onAllNodesWithTag("tab-leads").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithTag("tab-leads").performClick()
        compose.waitUntil(5_000){compose.onAllNodesWithText("Synthetic Customer").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithText("Synthetic Customer").performClick()
        compose.onNodeWithTag("section-details").performClick();compose.onNodeWithTag("owner-picker").performScrollTo().assertIsDisplayed()
        compose.onNodeWithTag("section-calls").performScrollTo().performClick();compose.onNodeWithText("No calls yet").performScrollTo().assertIsDisplayed()
        compose.onNodeWithTag("lead-call-now").performScrollTo().performClick()
        compose.waitUntil(5_000){compose.onAllNodesWithTag("dial-sheet").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithTag("dial").assertIsNotEnabled()
        // Nothing is dialled here: the button is only looked at.
        compose.onNodeWithText("I am authorised to contact this customer.").performClick();compose.onNodeWithTag("dial").assertIsEnabled()
    }

    @Test fun offlineLeadCreationQueuesAndShowsInSyncQueue(){
        compose.waitUntil(10_000){compose.onAllNodesWithTag("tab-leads").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithTag("tab-leads").performClick()
        compose.onNodeWithTag("fab-new-lead").performClick()
        compose.onNodeWithTag("lead-name").performTextInput("Offline Created")
        compose.onNodeWithTag("lead-phone").performTextInput("9876500077")
        compose.onNodeWithTag("lead-save").performScrollTo().performClick()
        compose.waitUntil(5_000){compose.onAllNodesWithTag("lead-detail").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithTag("lead-detail").assertIsDisplayed()
        compose.onNodeWithTag("sync-badge").performClick()
        compose.waitUntil(5_000){compose.onAllNodesWithTag("pending-waiting").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithText("New lead · Offline Created",substring=true).assertIsDisplayed()
    }

    @Test fun profileShowsPermissionMatrix(){
        compose.waitUntil(10_000){compose.onAllNodesWithTag("tab-more").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithTag("tab-more").performClick()
        compose.onNodeWithTag("more-profile").performScrollTo().performClick()
        compose.waitUntil(5_000){compose.onAllNodesWithTag("perm-leads").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithTag("perm-leads").assertExists()
        compose.onNodeWithText("All business records").assertExists()
    }

    @Test fun ownerAdminScreensOpenFromMore(){
        Profile.save(ctx,org.json.JSONObject().put("owner",true).put("name","QA Owner"),org.json.JSONArray())
        compose.waitUntil(10_000){compose.onAllNodesWithTag("tab-more").fetchSemanticsNodes().isNotEmpty()}
        fun open(tag:String,title:String){
            compose.onNodeWithTag("tab-more").performClick()
            compose.waitUntil(10_000){compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()}
            compose.onNodeWithTag(tag).performScrollTo().performClick()
            compose.waitUntil(10_000){compose.onAllNodesWithText(title).fetchSemanticsNodes().isNotEmpty()}
            compose.onNodeWithText(title).assertExists()
        }
        open("more-reports","Sales reports")
        open("more-studio","CRM Studio")
        open("more-team","Team")
        open("more-quick-replies","Quick replies")
        open("more-channels","Channels")
    }

    @Test fun aiVoiceIsHiddenUntilTheModuleAndPermissionAllowIt()=runBlocking<Unit>{
        compose.waitUntil(10_000){compose.onAllNodesWithTag("tab-more").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithTag("tab-more").performClick()
        compose.onNodeWithTag("more-ai-voice").assertDoesNotExist()
        val scope=requireNotNull(Vault(ctx).scopeId());val dao=CrmDatabase.get(ctx).dao()
        dao.upsert(listOf(Record(CrmData.STUDIO_CONFIG_ID,"studio_config","""{"id":"${CrmData.STUDIO_CONFIG_ID}","kind":"studio_config","config":{"modules":{"aivoice":{"enabled":true}}}}""")))
        dao.putVoice(VoiceCache(AiVoice.CACHE_ID,scope,"""{"workspace":"Synthetic","permissions":{},"simulation":{"calls":6},"live":{"calls":0},"attention":{},"campaigns":[],"appointments":[],
            "calls":[{"id":"k1","lead":"lead-1","leadName":"Synthetic Caller","mode":"simulation","direction":"outbound","status":"completed","outcome":"handoff","startedAt":1700000000000,"seconds":20,"handoff":"requested","summary":"Wants a quote","reviewed":false}]}""",System.currentTimeMillis()))
        Profile.save(ctx,org.json.JSONObject("""{"owner":false,"name":"QA","memberId":"qa-user","access":{"scope":"all","modules":{},"voice":{"view":true}}}"""),org.json.JSONArray())
        compose.waitUntil(5_000){compose.onAllNodesWithTag("more-ai-voice").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithTag("more-ai-voice").performScrollTo().performClick()
        compose.waitUntil(5_000){compose.onAllNodesWithTag("voice-request-k1").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithTag("voice-list").performScrollToNode(hasTestTag("voice-simulation"))
        compose.onNodeWithTag("voice-list").performScrollToNode(hasTestTag("voice-sim-note"))
        compose.onAllNodesWithText("Calls").filterToOne(hasAnyAncestor(hasTestTag("voice-tabs"))).performClick()
        compose.onNodeWithText("AI summary, not checked").assertIsDisplayed()
        Profile.save(ctx,org.json.JSONObject("""{"owner":false,"name":"QA","memberId":"qa-user","access":{"scope":"all","modules":{},"voice":{}}}"""),org.json.JSONArray())
        compose.waitUntil(5_000){compose.onAllNodesWithText("AI Voice is not available").fetchSemanticsNodes().isNotEmpty()}
    }

    @Test fun aiVoiceShowsServiceStatesFollowUpsAndQualifiedCustomers()=runBlocking<Unit>{
        val scope=requireNotNull(Vault(ctx).scopeId());val dao=CrmDatabase.get(ctx).dao()
        dao.upsert(listOf(Record(CrmData.STUDIO_CONFIG_ID,"studio_config","""{"id":"${CrmData.STUDIO_CONFIG_ID}","kind":"studio_config","config":{"modules":{"aivoice":{"enabled":true}}}}""")))
        dao.putVoice(VoiceCache(AiVoice.CACHE_ID,scope,"""{"workspace":"Synthetic","permissions":{},"simulation":{},"live":{},"attention":{},"campaigns":[],"appointments":[],"followUps":2,
            "voice":{"realCalls":false,"engine":{"state":"ready"},"providers":[{"kind":"stt","name":"Own recognition","enabled":true,"health":"failing"}]},
            "calls":[{"id":"k1","leadName":"Keen Customer","mode":"simulation","status":"completed","outcome":"qualified","startedAt":1700000000000,"seconds":20},{"id":"k2","leadName":"Other Customer","mode":"simulation","status":"completed","outcome":"not_interested","startedAt":1700000000000,"seconds":9}]}""",System.currentTimeMillis()))
        Profile.save(ctx,org.json.JSONObject("""{"owner":false,"name":"QA","memberId":"qa-user","access":{"scope":"all","modules":{},"voice":{"view":true}}}"""),org.json.JSONArray())
        compose.waitUntil(20_000){compose.onAllNodesWithTag("tab-more").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithTag("tab-more").performClick()
        compose.waitUntil(10_000){compose.onAllNodesWithTag("more-ai-voice").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithTag("more-ai-voice").performScrollTo().performClick()
        compose.waitUntil(10_000){compose.onAllNodesWithTag("voice-list").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithText("2 open follow-up task(s) from AI calls").assertIsDisplayed()
        compose.onNodeWithTag("voice-list").performScrollToNode(hasTestTag("voice-services"))
        compose.onNodeWithText("Voice engine").assertExists();compose.onNodeWithText("Test failed").assertExists()
        compose.onAllNodesWithText("Qualified").filterToOne(hasAnyAncestor(hasTestTag("voice-tabs"))).performClick()
        compose.waitUntil(5_000){compose.onAllNodesWithTag("voice-call-k1").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithTag("voice-call-k2").assertDoesNotExist()
    }

    @Test fun aiVoiceNoticeOpensUnderMoreAndLeavesHomeReachable()=runBlocking<Unit>{
        compose.waitUntil(10_000){compose.onAllNodesWithTag("tab-home").fetchSemanticsNodes().isNotEmpty()}
        CrmDatabase.get(ctx).dao().upsert(listOf(Record(CrmData.STUDIO_CONFIG_ID,"studio_config","""{"id":"${CrmData.STUDIO_CONFIG_ID}","kind":"studio_config","config":{"modules":{"aivoice":{"enabled":true}}}}""")))
        Profile.save(ctx,org.json.JSONObject("""{"owner":false,"name":"QA","memberId":"qa-user","access":{"scope":"all","modules":{},"voice":{"view":true}}}"""),org.json.JSONArray())
        ctx.startActivity(android.content.Intent(ctx,MainActivity::class.java).putExtra(AiVoice.EXTRA,true).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK or android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP or android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP))
        compose.waitUntil(10_000){compose.onAllNodesWithTag("voice-refresh").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithTag("tab-home").performClick()
        compose.waitUntil(5_000){compose.onAllNodesWithTag("voice-refresh").fetchSemanticsNodes().isEmpty()}
        compose.onNodeWithTag("home").assertIsDisplayed()
    }

    @Test fun leadsScreenOpensCsvImportDialog(){
        compose.waitUntil(10_000){compose.onAllNodesWithTag("tab-leads").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithTag("tab-leads").performClick()
        compose.onNodeWithTag("import-leads").performClick()
        compose.onNodeWithText("Import leads").assertIsDisplayed()
        compose.onNodeWithTag("choose-lead-csv").assertExists()
    }
}
