package com.priority.crm

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.provider.MediaStore
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.work.Configuration
import androidx.work.ListenableWorker
import androidx.work.testing.TestListenableWorkerBuilder
import androidx.work.testing.WorkManagerTestInitHelper
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/** From the dialer's file to the stored recording: the real sync worker against the local QA server. */
@RunWith(AndroidJUnit4::class)
class CallUploadTest {
    private val ctx:Context=ApplicationProvider.getApplicationContext()
    private val dao get()=CrmDatabase.get(ctx).dao()
    private val now=System.currentTimeMillis()
    private var media:Uri?=null
    companion object{
        private val riya by lazy{Api(BuildConfig.CRM_BACKEND_URL).login("riya@qa.invalid","qa-own-pass-2026")}
        private val owner by lazy{Api(Api(BuildConfig.CRM_BACKEND_URL).login("owner@qa.invalid","qa-owner-pass-2026").copy(business="main"))}
    }
    private fun sync()=runBlocking{TestListenableWorkerBuilder<SyncWorker>(ctx).build().doWork()}
    private fun onServer(id:String)=owner.snapshot().records.first{it.id==id}.let{JSONObject(it.json)}
    @Before fun signIn()=runBlocking{
        assumeTrue("needs the QA server",listOf("10.0.2.2","127.0.0.1").any{it in BuildConfig.CRM_BACKEND_URL})
        try{WorkManagerTestInitHelper.initializeTestWorkManager(ctx,Configuration.Builder().build())}catch(_:Exception){}
        Vault(ctx).forget();Sync.purge(ctx);Vault(ctx).save(riya);AutoCallCapture.setLogEnabled(ctx,true);sync();Unit
    }
    @After fun clean(){media?.let{ctx.contentResolver.delete(it,null,null)}}
    private fun record(bytes:Int):DialerRecording {
        val name="Call_${System.nanoTime()}.wav"
        val uri=ctx.contentResolver.insert(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,ContentValues().apply{put(MediaStore.MediaColumns.DISPLAY_NAME,name);put(MediaStore.MediaColumns.MIME_TYPE,"audio/x-wav");put(MediaStore.MediaColumns.RELATIVE_PATH,"Music/Call Recordings/")})!!
        media=uri;val body=kotlin.random.Random(System.nanoTime()).nextBytes(bytes)
        val head=java.nio.ByteBuffer.allocate(44).order(java.nio.ByteOrder.LITTLE_ENDIAN).put("RIFF".toByteArray()).putInt(36+bytes).put("WAVEfmt ".toByteArray()).putInt(16).putShort(1).putShort(1).putInt(8000).putInt(16000).putShort(2).putShort(16).put("data".toByteArray()).putInt(bytes).array()
        ctx.contentResolver.openOutputStream(uri)!!.use{it.write(head);it.write(body)}
        return DialerRecording(uri,name,now-10_000,bytes/16L,44L+bytes,"Music/Call Recordings/")
    }
    private suspend fun follow(lead:String,number:String,file:DialerRecording):String {
        val id=AutoCallCapture.begin(ctx,lead,number,Phone.Sim(2,"Work","x",null),true,now-620_000)
        val h=HistoryCall(now-610_000,file.duration/1000,"Outgoing","Connected",number)
        AutoCallCapture.process(ctx,CrmData(dao.allRecords().map{JSONObject(it.json)}),requireNotNull(Vault(ctx).load()),now,{listOf(h)},{listOf(file)})
        return id
    }
    @Test fun aLongRecordingArrivesCompleteAndIsHeardAgain()=runBlocking{
        val file=record(9_000_000);val id=follow("l-anita","9876501001",file)
        assertEquals(listOf("save","call","upload"),dao.pending().filter{it.record==id}.map{it.operation}.sortedBy{listOf("save","call","upload").indexOf(it)})
        assertTrue(sync() is ListenableWorker.Result.Success)
        assertTrue(dao.pending().map{it.operation+it.error}.toString(),dao.pending().isEmpty())
        val row=onServer(id)
        assertEquals("Connected",row.getString("outcome"));assertEquals("ended",row.getJSONObject("session").getString("state"));assertEquals("uploaded",RecordingState.of(row));assertEquals("uploaded",RecordingState.of(JSONObject(dao.get(id)!!.json)))
        assertEquals("riya",riya.identity.let{row.getString("loggedBy").let{b->if(b==it)"riya" else b}})
        assertTrue("the copy on the phone is gone",File(ctx.filesDir,"recordings").listFiles().orEmpty().isEmpty());assertEquals(CaptureState.UPLOADED,dao.capture(id)!!.state)
        val back=File(ctx.cacheDir,"back.sealed");val original=ctx.contentResolver.openInputStream(media!!)!!.use{it.readBytes()}
        Api(requireNotNull(Vault(ctx).load())).downloadAudio(ctx,id,1,back);assertArrayEquals(original,DataKey.open(ctx,back.readBytes()));back.delete()
        // Sending the same file again after a lost answer is confirmed and stores nothing twice.
        val plain=File(ctx.cacheDir,"again.wav").apply{writeBytes(original)}
        val again=Api(requireNotNull(Vault(ctx).load())).sendRecording(id,0,"wav",plain,Sync.hash(plain),JSONObject().put("source","native_dialer"));plain.delete()
        assertEquals(1,again.getInt("version"))
    }
    @Test fun aCustomerTakenAwayTakesTheirCallAndRecordingFromThePhone()=runBlocking{
        val id=follow("l-vikram","9876501002",record(16_000*20))
        val lead=onServer("l-vikram");owner.crm(JSONObject().put("op","save").put("data",com.priority.crm.ui.leadEdit(lead).put("owner","arjun")))
        try{
            sync();assertNull(dao.get("l-vikram"))
            assertNull("nothing of this customer reached the server",owner.snapshot().records.firstOrNull{it.id==id}?.let{JSONObject(it.json).optJSONObject("recording")?.optString("state")}?.takeIf{it=="uploaded"})
        }finally{owner.crm(JSONObject().put("op","save").put("data",com.priority.crm.ui.leadEdit(onServer("l-vikram")).put("owner","riya")))}
    }
}
