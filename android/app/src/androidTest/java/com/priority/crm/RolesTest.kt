package com.priority.crm

import android.content.Context
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.work.Configuration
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

/** Every kind of login on the phone against the local QA server: a new person of each role gets a code, sets a password and sees what the role allows. */
@RunWith(AndroidJUnit4::class)
class RolesTest {
    @get:Rule val compose=createEmptyComposeRule()
    private val ctx:Context=ApplicationProvider.getApplicationContext()
    private val url=BuildConfig.CRM_BACKEND_URL
    private val run=System.nanoTime().toString().takeLast(8)
    companion object{private val boss by lazy{Api(BuildConfig.CRM_BACKEND_URL).login("owner@qa.invalid","qa-owner-pass-2026").copy(business="main")}}
    private val owner get()=Api(boss)
    private fun save(row:JSONObject)=owner.crm(JSONObject().put("op","save").put("data",row))
    private class Person(val id:String,val email:String,val code:String,val lead:String)
    private fun hire(role:String):Person{
        val id="r-"+role.lowercase().replace(' ','-')+"-"+run;val email="$id@qa.invalid";val lead="Customer of $role $run"
        save(JSONObject().put("id",id).put("kind","member").put("name","New $role").put("email",email).put("role",role).put("enabled",true))
        save(JSONObject().put("id","l-$id").put("kind","lead").put("name",lead).put("phone","9"+(role.hashCode().toLong().and(0x7fffffff)*31+run.toLong()).toString().takeLast(9).padStart(9,'1')).put("service","Kitchen").put("stage","New").put("owner",id).put("city","").put("value",0).put("channel","Other").put("permission","Unknown").put("company","").put("email","").put("tags",""))
        return Person(id,email,owner.auth(JSONObject().put("action","issue").put("id",id)).getString("code"),lead)
    }
    private fun exists(tag:String)=runCatching{compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()}.getOrDefault(false)
    private fun shown(tag:String)=compose.waitUntil(30_000){exists(tag)}
    @Before fun ready()=runBlocking{
        assumeTrue("needs the QA server",listOf("10.0.2.2","127.0.0.1").any{it in url})
        try{WorkManagerTestInitHelper.initializeTestWorkManager(ctx,Configuration.Builder().build())}catch(_:Exception){}
        Vault(ctx).forget();Sync.purge(ctx)
    }
    private data class Sees(val tabs:Set<String>,val calls:Boolean,val newLead:Boolean,val admin:Boolean,val label:String)
    /** Signs [who] in and compares the screens with what the role allows. */
    private fun check(session:Session,lead:String,want:Sees){
        runBlocking{Vault(ctx).forget();Sync.purge(ctx)};Vault(ctx).save(session)
        runBlocking{TestListenableWorkerBuilder<SyncWorker>(ctx).build().doWork()}
        ActivityScenario.launch(MainActivity::class.java).use{
            shown("tab-more");shown("home")
            assertEquals(want.label+": tabs",want.tabs,setOf("leads","inbox","calls").filter{exists("tab-$it")}.toSet())
            compose.onNodeWithTag("tab-leads").performClick();shown("lead-list")
            assertEquals(want.label+": may add leads",want.newLead,exists("fab-new-lead"))
            compose.onNodeWithTag("lead-list").performScrollToNode(hasText(lead));compose.waitForIdle();compose.onNodeWithText(lead).performClick();shown("lead-detail")
            assertEquals(want.label+": may call",want.calls,exists("lead-call-now"))
            compose.onNodeWithTag("tab-more").performClick();shown("more-profile")
            compose.onNodeWithTag("my-role",useUnmergedTree=true).assertTextEquals(want.label)
            for(tag in listOf("more-studio","more-team","more-channels"))assertEquals(want.label+": "+tag,want.admin,exists(tag))
        }
    }
    private val everything=setOf("leads","inbox","calls")
    private fun role(name:String,want:Sees){
        val p=hire(name);val password="qa-$run-password"
        check(Api(url).activate(p.email,p.code,password),p.lead,want.copy(label=name))
        assertTrue("a code works once",runCatching{Api(url).activate(p.email,p.code,password+"2")}.isFailure)
        assertEquals("the password was set",p.email,Api(url).login(p.email,password).email)
    }
    private val worker=Sees(everything,true,true,false,"");private val viewer=Sees(setOf("leads"),false,false,false,"")

    @Test fun superAdmin(){hire("Sales").let{check(boss,it.lead,Sees(everything,true,true,true,"Super Admin"))}}
    @Test fun businessAdmin()=role("Business Admin",worker.copy(admin=true))
    @Test fun manager()=role("Manager",worker)
    @Test fun teamLeader()=role("Team Leader",worker)
    @Test fun sales()=role("Sales",worker)
    @Test fun salesExecutive()=role("Sales Executive",worker)
    @Test fun socialMedia()=role("Social media",Sees(everything,false,false,false,""))
    @Test fun accounts()=role("Accounts",viewer)
    @Test fun client()=role("Client",viewer)

    /** The Super Admin appoints the admin of another business on the phone; that admin sees this business only and sets the own password. */
    @Test fun theSuperAdminAppointsAnAdminWhoStaysInTheOwnBusiness(){
        val academy=Profile.businesses(Api(boss).crm(JSONObject().put("op","load")).getJSONObject("user")).first{it.name.startsWith("QA Academy")}.id
        runBlocking{Vault(ctx).forget();Sync.purge(ctx)};Vault(ctx).save(boss);runBlocking{TestListenableWorkerBuilder<SyncWorker>(ctx).build().doWork()}
        val email="boss-$run@qa.invalid";var code=""
        ActivityScenario.launch(MainActivity::class.java).use{
            shown("tab-more");compose.onNodeWithTag("tab-more").performClick();shown("more-businesses");compose.onNodeWithTag("more-businesses").performScrollTo().performClick();shown("businesses")
            shown("business-admins");compose.waitUntil(30_000){exists("appoint-$academy")}
            compose.onNodeWithTag("appoint-$academy").performScrollTo().performClick();shown("admin-name")
            compose.onNodeWithTag("admin-name").performTextInput("Boss $run");compose.onNodeWithTag("admin-email").performTextInput(email);compose.onNodeWithTag("admin-save").performClick()
            shown("admin-code");code=compose.onNodeWithTag("admin-code").fetchSemanticsNode().config[androidx.compose.ui.semantics.SemanticsProperties.EditableText].text
        }
        val admin=Api(url).activate(email,code,"qa-first-pass");val user=Api(admin).crm(JSONObject().put("op","load")).getJSONObject("user")
        assertEquals(listOf(academy),Profile.businesses(user).map{it.id});assertEquals("Business Admin",user.getString("role"))
        assertTrue("another business stays closed",runCatching{Api(admin.copy(business="main")).crm(JSONObject().put("op","load"))}.isFailure)
        assertTrue("only the Super Admin sees all businesses",runCatching{Api(admin).crm(JSONObject().put("op","businesses").put("action","list"))}.isFailure)
        // On the own phone: only the own business, and a new password.
        runBlocking{Vault(ctx).forget();Sync.purge(ctx)};Vault(ctx).save(admin);runBlocking{TestListenableWorkerBuilder<SyncWorker>(ctx).build().doWork()}
        ActivityScenario.launch(MainActivity::class.java).use{
            shown("tab-more");compose.onNodeWithTag("tab-more").performClick();shown("more-team");assertFalse(exists("more-businesses"))
            compose.onNodeWithTag("more-profile").performScrollTo().performClick();shown("change-password");compose.onNodeWithTag("change-password").performScrollTo().performClick();shown("password-old")
            compose.onNodeWithTag("password-old").performTextInput("qa-first-pass");compose.onNodeWithTag("password-new").performTextInput("qa-second-pass");compose.onNodeWithTag("password-again").performTextInput("qa-second-pass")
            compose.onNodeWithTag("password-save").performClick();compose.waitUntil(30_000){!exists("password-old")}
        }
        assertEquals(email,Api(url).login(email,"qa-second-pass").email);assertTrue(runCatching{Api(url).login(email,"qa-first-pass")}.isFailure)
        assertTrue("this phone stays signed in",runCatching{Api(requireNotNull(Vault(ctx).load())).crm(JSONObject().put("op","load"))}.isSuccess)
    }

    /** The way a new employee really does it, on the screen. */
    @Test fun telecallerWithACodeOnTheSignInScreen(){
        val p=hire("Telecaller")
        ActivityScenario.launch(MainActivity::class.java).use{
            shown("login-use-code");compose.onNodeWithTag("login-use-code").performScrollTo().performClick();shown("login-code")
            compose.onNodeWithTag("login-email").performScrollTo().performTextClearance();compose.onNodeWithTag("login-email").performTextInput(p.email)
            compose.onNodeWithTag("login-code").performScrollTo().performTextInput(p.code)
            compose.onNodeWithTag("login-password").performScrollTo().performTextInput("qa-screen-pass")
            compose.onNodeWithTag("login-again").performScrollTo().performTextInput("something else")
            compose.onNodeWithText("The two passwords are not the same").assertExists();compose.onNodeWithTag("login-submit").assertIsNotEnabled()
            compose.onNodeWithTag("login-again").performTextReplacement("qa-screen-pass")
            compose.onNodeWithTag("login-submit").performScrollTo().performClick()
            shown("tab-more");compose.onNodeWithTag("tab-more").performClick()
            compose.waitUntil(30_000){compose.onAllNodesWithTag("my-role",useUnmergedTree=true).fetchSemanticsNodes().isNotEmpty()};compose.onNodeWithTag("my-role",useUnmergedTree=true).assertTextEquals("Telecaller")
        }
        assertEquals(p.email,Api(url).login(p.email,"qa-screen-pass").email)
    }
}
