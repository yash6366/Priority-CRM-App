package com.priority.crm

import android.content.Context
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.work.Configuration
import androidx.work.ListenableWorker
import androidx.work.testing.TestListenableWorkerBuilder
import androidx.work.testing.WorkManagerTestInitHelper
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The real sync worker against the local QA server (tools/qa-server.mjs) with two fictional businesses.
 * Skipped unless the app was built for that server.
 */
@RunWith(AndroidJUnit4::class)
class BusinessSwitchTest {
    @get:Rule val compose=createEmptyComposeRule()
    private val ctx:Context=ApplicationProvider.getApplicationContext()
    private val dao get()=CrmDatabase.get(ctx).dao()
    private val session get()=requireNotNull(Vault(ctx).load())
    companion object {
        // Accounts of the throwaway QA server, created in tools/qa-server.mjs.
        private val riya by lazy{Api(BuildConfig.CRM_BACKEND_URL).login("riya@qa.invalid","qa-own-pass-2026")}
        private val owner by lazy{Api(BuildConfig.CRM_BACKEND_URL).login("owner@qa.invalid","qa-owner-pass-2026")}
        private val academy by lazy{Profile.businesses(Api(owner).crm(JSONObject().put("op","load")).getJSONObject("user")).first{it.name.startsWith("QA Academy")}.id}
    }
    private fun admin(business:String="main")=Api(owner.copy(business=business))
    private fun onServer(id:String,business:String="main")=admin(business).snapshot().records.first{it.id==id}.let{JSONObject(it.json)}
    private fun save(row:JSONObject,business:String="main")=admin(business).crm(JSONObject().put("op","save").put("data",row))
    private fun sync()=runBlocking{TestListenableWorkerBuilder<SyncWorker>(ctx).build().doWork()}
    private fun ids()=runBlocking{dao.allRecords().map{it.id}.toSet()}
    private fun edit(id:String,vararg kv:Pair<String,Any>)=runBlocking{Sync.enqueue(ctx,com.priority.crm.ui.leadEdit(JSONObject(dao.get(id)!!.json)).also{j->kv.forEach{(k,v)->j.put(k,v)}})}

    @Before fun signIn()=runBlocking{
        assumeTrue("needs the QA server",listOf("10.0.2.2","127.0.0.1").any{it in BuildConfig.CRM_BACKEND_URL})
        try{WorkManagerTestInitHelper.initializeTestWorkManager(ctx,Configuration.Builder().build())}catch(_:Exception){}
        Vault(ctx).forget();Sync.purge(ctx);Vault(ctx).save(riya)
        for((id,o) in listOf("l-vikram" to "riya","l-anita" to "riya"))onServer(id).let{if(it.optString("owner")!=o)save(it.put("owner",o))}
        onServer("riya-academy",academy).let{if(!it.optBoolean("enabled"))save(it.put("enabled",true),academy)}
        Unit
    }

    @Test fun workQueuedByTheOlderAppGoesToTheFirstBusiness()=runBlocking{
        val before=onServer("l-anita");val note="Older app "+System.nanoTime()
        dao.enqueue(Pending("old-1","save",Sync.payload("save",com.priority.crm.ui.leadEdit(before).put("tags",note)).toString(),record="l-anita",base=before.toString(),ownerScope=WorkspaceBinding.account(riya)))
        assertTrue(sync() is ListenableWorker.Result.Success)
        assertEquals("main",session.business);assertTrue(dao.pending().isEmpty())
        assertEquals(note,onServer("l-anita").getString("tags"))
        assertTrue("l-anita" in ids());assertTrue("nothing of the other business",ids().none{it.startsWith("a-")||it.endsWith(academy)})
    }

    @Test fun eachBusinessKeepsItsOwnRecordsAndUnsentWork()=runBlocking{
        sync();val city="City "+System.nanoTime()
        edit("l-vikram","city" to city)
        Sync.open(ctx,session.copy(business=academy))
        assertTrue("the old records are gone before anything new arrives",ids().isEmpty())
        assertTrue(sync() is ListenableWorker.Result.Success)
        assertTrue(ids().containsAll(listOf("a-kiran","a-noor")));assertTrue(ids().none{it.startsWith("l-")})
        assertEquals("riya-academy",Access.from(Profile.user.value,riya.identity).memberId)
        assertEquals("the change waits and is not sent under the wrong business",1,dao.pending().size)
        assertNotEquals(city,onServer("l-vikram").getString("city"))
        Sync.open(ctx,session.copy(business="main"));sync()
        assertTrue(dao.pending().isEmpty());assertEquals(city,onServer("l-vikram").getString("city"));assertTrue(ids().none{it.startsWith("a-")})
    }

    @Test fun aMemberTakenOutOfABusinessLosesItsDataAndContinuesInTheOther()=runBlocking{
        Sync.open(ctx,session.copy(business=academy));sync();assertTrue("a-kiran" in ids())
        edit("a-kiran","city" to "Secret city")
        save(onServer("riya-academy",academy).put("enabled",false),academy)
        sync();assertTrue("its customers left the phone",ids().none{it.startsWith("a-")})
        sync();assertEquals("main",session.business);assertTrue("l-anita" in ids())
        assertEquals("the unsent change is kept under its own business",academy,WorkspaceBinding.businessOf(dao.pending().single().ownerScope))
        assertNotEquals("Secret city",onServer("a-kiran",academy).getString("city"))
    }

    @Test fun anotherBusinessCannotBeOpenedByNamingIt()=runBlocking{
        try{Api(riya.copy(business="ws_does_not_exist")).crm(JSONObject().put("op","load"));fail("must be refused")}catch(e:ApiError){assertTrue(e.businessClosed);assertEquals(400,e.status)}
    }

    @Test fun anEmployeeIsToldWhenUnsentWorkIsWithdrawn()=runBlocking{
        sync();edit("l-vikram","city" to "Never sent")
        save(onServer("l-vikram").put("owner","arjun"))
        assertTrue(sync() is ListenableWorker.Result.Success)
        assertTrue(dao.pending().isEmpty());assertFalse("l-vikram" in ids());assertEquals(1,Sync.state.value.withdrawn)
        Sync.withdrawnSeen(ctx);assertEquals(0,Sync.state.value.withdrawn)
    }

    @Test fun correctingARefusedChangeSendsItAndADamagedEntryBlocksNothing()=runBlocking{
        sync();dao.enqueue(Pending("broken","save","{}",record="x-broken",ownerScope=requireNotNull(Vault(ctx).scopeId())))
        edit("l-anita","stage" to "No such stage")
        assertTrue(sync() is ListenableWorker.Result.Success)
        assertEquals("rejected",dao.pendingFor("l-anita").single().state);assertEquals("rejected",dao.pendingItem("broken")!!.state)
        edit("l-anita","stage" to "Contacted");assertEquals("",dao.pendingFor("l-anita").single().state)
        sync();assertTrue(dao.pendingFor("l-anita").isEmpty());assertEquals("Contacted",onServer("l-anita").getString("stage"))
    }

    @Test fun aCallAddedLaterKeepsItsRealTime()=runBlocking{
        sync();val at=System.currentTimeMillis()-6*3_600_000L;val id=java.util.UUID.randomUUID().toString()
        Sync.enqueue(ctx,JSONObject().put("id",id).put("kind","call").put("lead","l-anita").put("direction","Outgoing").put("outcome","Connected").put("minutes",2.0).put("note","").put("at",at).put("created",at))
        sync();assertEquals(at,onServer(id).getLong("created"));assertTrue(dao.pending().isEmpty())
    }

    @Test fun aCustomerFromTheAiIsAcceptedOnThePhone(){
        runBlocking{Sync.open(ctx,session.copy(business=academy))};sync()
        ActivityScenario.launch(MainActivity::class.java).use{
            // A slower phone has no screen at all for a moment.
            fun shown(tag:String)=compose.waitUntil(30_000){runCatching{compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()}.getOrDefault(false)}
            shown("tab-more");compose.onNodeWithTag("tab-more").performClick()
            shown("more-notices");shown("more-handovers");compose.onNodeWithTag("more-handovers").performClick()
            shown("handovers");val open=Handover.list(Api(session).leads("handovers")).first{it.status=="assigned"}
            compose.onNodeWithTag("handovers").performScrollToNode(hasTestTag("handover-"+open.id));compose.waitForIdle()
            compose.onNodeWithTag("handover-"+open.id).performClick()
            shown("handover-of-"+open.id);compose.onNodeWithTag("handover-accepted").performScrollTo().performClick()
            compose.waitUntil(20_000){compose.onAllNodesWithText("Accepted").fetchSemanticsNodes().isNotEmpty()}
            assertEquals("accepted",Handover.list(Api(session).leads("handovers")).first{it.id==open.id}.status)
        }
    }

    @Test fun theEmployeeOpensTheOtherBusinessOnTheScreen(){
        sync()
        ActivityScenario.launch(MainActivity::class.java).use{
            // A slower phone has no screen at all for a moment.
            fun shown(tag:String)=compose.waitUntil(30_000){runCatching{compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()}.getOrDefault(false)}
            shown("tab-more");compose.onNodeWithTag("tab-more").performClick()
            shown("more-businesses");compose.onNodeWithTag("more-businesses").performClick()
            shown("business-$academy");compose.onNodeWithTag("business-$academy").onChildren().filterToOne(hasClickAction()).performClick()
            // Everything starts again from Home, now with the other business.
            compose.waitUntil(20_000){Vault(ctx).load()?.business==academy}
            sync()
            shown("tab-leads");compose.onNodeWithTag("tab-leads").performClick()
            shown("lead-list");compose.onNodeWithTag("lead-list").performScrollToNode(hasText("Kiran (academy)"))
            assertTrue(compose.onAllNodesWithText("Anita Rao").fetchSemanticsNodes().isEmpty())
        }
    }
}
