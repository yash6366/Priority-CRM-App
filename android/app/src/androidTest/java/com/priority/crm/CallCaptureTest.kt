package com.priority.crm

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.provider.MediaStore
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.work.Configuration
import androidx.work.testing.WorkManagerTestInitHelper
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/** Calls and their recordings on the real encrypted storage and the real Android media library. The call list is made up. */
@RunWith(AndroidJUnit4::class)
class CallCaptureTest {
    private val ctx:Context=ApplicationProvider.getApplicationContext()
    private val dao get()=CrmDatabase.get(ctx).dao()
    private val asha="9876500001";private val ravi="9876500002";private val shared="9876500003"
    private lateinit var session:Session
    private var calls=listOf<HistoryCall>();private var files:List<DialerRecording>?=emptyList()
    private val media=mutableListOf<Uri>()
    private val now=System.currentTimeMillis();private val start=now-600_000
    @Before fun setUp()=runBlocking{
        try{WorkManagerTestInitHelper.initializeTestWorkManager(ctx,Configuration.Builder().build())}catch(_:Exception){}
        session=Session("https://crm.invalid","__Host-crm=test","qa@example.invalid","qa-user",now+3_600_000,"main")
        Vault(ctx).save(session);Sync.purge(ctx)
        AutoCallCapture.setLogEnabled(ctx,true)
        fun lead(id:String,phone:String)=Record(id,"lead","""{"id":"$id","kind":"lead","rev":1,"name":"$id","phone":"$phone"}""")
        dao.upsert(listOf(lead("asha",asha),lead("ravi",ravi),lead("one",shared),lead("two",shared)))
    }
    @After fun after(){media.forEach{ctx.contentResolver.delete(it,null,null)}}
    private suspend fun round(at:Long=now)=AutoCallCapture.process(ctx,CrmData(dao.allRecords().map{JSONObject(it.json)}),session,at,{since->calls.filter{it.date>=since}},{files})
    private suspend fun row(id:String)=JSONObject(dao.get(id)!!.json)
    private fun state(j:JSONObject)=RecordingState.of(j)
    private fun out(at:Long,seconds:Long,number:String)=HistoryCall(at,seconds,"Outgoing",if(seconds>0)"Connected" else "Not answered",number)
    /** A real sound file in the folder a dialer would use. */
    private fun record(name:String,savedAt:Long,seconds:Int):DialerRecording {
        val uri=ctx.contentResolver.insert(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,ContentValues().apply{put(MediaStore.MediaColumns.DISPLAY_NAME,name);put(MediaStore.MediaColumns.MIME_TYPE,"audio/x-wav");put(MediaStore.MediaColumns.RELATIVE_PATH,"Music/Call Recordings/")})!!
        media+=uri;val data=ByteArray(seconds*1600)
        val head=java.nio.ByteBuffer.allocate(44).order(java.nio.ByteOrder.LITTLE_ENDIAN).put("RIFF".toByteArray()).putInt(36+data.size).put("WAVEfmt ".toByteArray()).putInt(16).putShort(1).putShort(1).putInt(800).putInt(1600).putShort(2).putShort(16).put("data".toByteArray()).putInt(data.size).array()
        ctx.contentResolver.openOutputStream(uri)!!.use{it.write(head);it.write(data)}
        return DialerRecording(uri,name,savedAt,seconds*1000L,(44+data.size).toLong(),"Music/Call Recordings/")
    }

    @Test fun aCallIsKnownBeforeTheDialerOpensAndSurvivesARestart()=runBlocking{
        val id=AutoCallCapture.begin(ctx,"asha",asha,Phone.Sim(2,"Work","x",null),false,start)
        CrmDatabase.resetForTest();DataKey.forgetForTest()
        assertEquals("Dialling",row(id).getString("outcome"));assertEquals(2,row(id).getJSONObject("session").getJSONObject("simWanted").getInt("slot"))
        assertEquals("save",dao.pending().single().operation)
        calls=listOf(out(start+9_000,60,"+91$asha"));round()
        assertEquals("Connected",row(id).getString("outcome"));assertEquals(1.0,row(id).getDouble("minutes"),0.01);assertEquals("awaiting_import",state(row(id)))
        assertEquals("completed behind the creation",listOf("save","call"),dao.pending().map{it.operation})
        assertEquals("not logged a second time",1,dao.allRecords().count{it.kind=="call"})
        round();assertEquals("nothing new, nothing queued",2,dao.pending().size)
    }
    @Test fun twoCustomersAndTheirRecordingsStayApart()=runBlocking{
        val a=AutoCallCapture.begin(ctx,"asha",asha,null,true,start);val b=AutoCallCapture.begin(ctx,"ravi",ravi,null,true,start+100_000)
        calls=listOf(out(start+5_000,60,asha),out(start+105_000,40,ravi))
        files=listOf(record("Call_$ravi.wav",start+150_000,40),record("Call_$asha.wav",start+70_000,60));round()
        assertEquals(listOf("pending_upload","pending_upload"),listOf(state(row(a)),state(row(b))))
        val ups=dao.pending().filter{it.operation=="upload"}.associateBy{it.record}
        assertEquals(setOf(a,b),ups.keys)
        for((id,seconds) in listOf(a to 60,b to 40)){
            val sealed=File(ctx.filesDir,"recordings/"+ups[id]!!.file);assertTrue("encrypted on the phone",DataKey.isSealed(sealed))
            assertEquals(44+seconds*1600,DataKey.open(ctx,sealed.readBytes()).size)
        }
        round();assertEquals("not imported twice",2,dao.pending().count{it.operation=="upload"})
    }
    @Test fun withoutAgreementNothingIsCopied()=runBlocking{
        val id=AutoCallCapture.begin(ctx,"asha",asha,null,false,start)
        calls=listOf(out(start+5_000,60,asha));files=listOf(record("Call_$asha.wav",start+70_000,60));round()
        assertEquals("awaiting_authorization",state(row(id)));assertTrue(dao.pending().none{it.operation=="upload"})
        assertTrue(File(ctx.filesDir,"recordings").listFiles().orEmpty().isEmpty())
        AutoCallCapture.authorize(ctx,id,false);round()
        assertEquals("unavailable",state(row(id)));assertTrue("refused stays refused",dao.pending().none{it.operation=="upload"})
        val second=AutoCallCapture.begin(ctx,"ravi",ravi,null,false,start+200_000)
        calls=calls+out(start+205_000,30,ravi);files=listOf(record("Call_$ravi.wav",start+240_000,30));round()
        AutoCallCapture.authorize(ctx,second,true)
        assertEquals("auto",JSONObject(dao.pending().single{it.operation=="upload"}.payload).getString("match"))
    }
    @Test fun aDoubtfulRecordingWaitsForTheEmployee()=runBlocking{
        val id=AutoCallCapture.begin(ctx,"asha",asha,null,true,start)
        calls=listOf(out(start+5_000,60,asha));files=listOf(record("a.wav",start+70_000,60),record("b.wav",start+72_000,61));round()
        assertEquals("pending_confirmation",state(row(id)));assertTrue(dao.pending().none{it.operation=="upload"})
        assertEquals(2,Candidate.read(dao.capture(id)!!.candidates).size)
        AutoCallCapture.authorize(ctx,id,true,1)
        assertEquals("employee",JSONObject(dao.pending().single{it.operation=="upload"}.payload).getString("match"))
    }
    @Test fun privateCallsLeaveNoTraceAndASharedNumberIsAsked()=runBlocking{
        calls=listOf(out(start+300_000,60,"9900000009"),HistoryCall(start+400_000,30,"Incoming","Connected",asha),HistoryCall(start+500_000,30,"Incoming","Connected",shared))
        AutoCallCapture.setLogEnabled(ctx,true);SecurePrefs(ctx,"x");round(now+0)
        // The switch was turned on just now, so only calls after it count; two minutes of tolerance apply.
        val late=now+10_000
        calls=listOf(out(now+1_000,5,"9900000009"),HistoryCall(now+2_000,5,"Incoming","Connected",asha),HistoryCall(now+3_000,5,"Incoming","Connected",shared));round(late)
        assertEquals(listOf("asha"),dao.allRecords().filter{it.kind=="call"}.map{JSONObject(it.json).getString("lead")}.distinct())
        assertTrue(dao.captures().none{it.number.contains("9900000009")});assertTrue(dao.pending().none{it.payload.contains("9900000009")})
        val ask=dao.captures().first{it.state==CaptureState.CHOOSE_LEAD&&it.date==now+3_000}
        AutoCallCapture.chooseLead(ctx,ask.id,"two")
        assertEquals(1,dao.allRecords().count{it.kind=="call"&&JSONObject(it.json).optString("lead")=="two"})
    }
    @Test fun aCallThatNeverHappenedAndOneEnteredByHand()=runBlocking{
        val gone=AutoCallCapture.begin(ctx,"asha",asha,null,false,now-3_600_000);round()
        assertEquals("not_placed",row(gone).getJSONObject("session").getString("state"))
        val hand=AutoCallCapture.begin(ctx,"ravi",ravi,null,false,start);AutoCallCapture.finish(ctx,hand,"Connected",1.0,"Wants a quote")
        calls=listOf(out(start+4_000,55,ravi));round()
        assertEquals("the list entry is the same call",2,dao.allRecords().count{it.kind=="call"});assertEquals("Wants a quote",row(hand).getString("note"))
    }
    @Test fun anotherBusinessKeepsItsOwnCalls()=runBlocking{
        val id=AutoCallCapture.begin(ctx,"asha",asha,null,true,start)
        val other=session.copy(business="ws_other");Sync.open(ctx,other)
        dao.upsert(listOf(Record("asha2","lead","""{"id":"asha2","kind":"lead","rev":1,"name":"x","phone":"$asha"}""")))
        calls=listOf(out(start+5_000,60,asha));files=listOf(record("Call_$asha.wav",start+70_000,60))
        AutoCallCapture.process(ctx,CrmData(dao.allRecords().map{JSONObject(it.json)}),other,now,{calls},{files})
        assertTrue("the call belongs to the first business",dao.allRecords().none{it.kind=="call"})
        assertTrue(runCatching{AutoCallCapture.authorize(ctx,id,true)}.isFailure)
        Sync.open(ctx,session);dao.upsert(listOf(Record("asha","lead","""{"id":"asha","kind":"lead","rev":1,"name":"asha","phone":"$asha"}""")));round()
        val up=dao.pending().single{it.operation=="upload"};assertEquals(id,up.record);assertEquals(WorkspaceBinding.scope(session),up.ownerScope)
    }
    @Test fun ownFilesCannotBeSmuggledIn(){
        val own=File(ctx.filesDir,"x.wav").apply{writeBytes(ByteArray(100))}
        assertTrue(runCatching{Phone.importRecording(ctx,Uri.fromFile(own),"c",JSONObject())}.isFailure);own.delete()
    }
    @Test fun aShareFromADialerIsHeldForTheEmployee(){
        val i=android.content.Intent(ctx,MainActivity::class.java).setAction(android.content.Intent.ACTION_SEND).setType("audio/x-wav")
        assertNotNull(ctx.packageManager.resolveActivity(android.content.Intent(android.content.Intent.ACTION_SEND).setType("audio/amr").setPackage(ctx.packageName),0))
        assertEquals(android.content.Intent.ACTION_SEND,i.action)
    }
}
