package com.priority.crm

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.work.Configuration
import androidx.work.testing.WorkManagerTestInitHelper
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeout
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/** Offline queue behaviour on the real encrypted Room database (no network involved). */
@RunWith(AndroidJUnit4::class)
class SyncQueueTest {
    private val ctx:Context=ApplicationProvider.getApplicationContext()
    private val dao get()=CrmDatabase.get(ctx).dao()
    @Before fun setUp()=runBlocking{
        try{WorkManagerTestInitHelper.initializeTestWorkManager(ctx,Configuration.Builder().build())}catch(_:Exception){}
        Vault(ctx).save(Session("https://crm.invalid","__Host-crm=test","qa@example.invalid","qa-user",System.currentTimeMillis()+3_600_000))
        Sync.purge(ctx)
        dao.upsert(listOf(Record("lead-1","lead","""{"id":"lead-1","kind":"lead","rev":3,"name":"Synthetic","stage":"New","city":"Pune"}""")))
    }
    private fun edit(vararg kv:Pair<String,Any>)=JSONObject("""{"id":"lead-1","kind":"lead","rev":3,"name":"Synthetic","stage":"New","city":"Pune"}""").also{j->kv.forEach{(k,v)->j.put(k,v)}}

    @Test fun consecutiveEditsUpdateCacheImmediatelyAndCoalesce()=runBlocking{
        Sync.enqueue(ctx,edit("stage" to "Contacted"))
        assertEquals("Contacted",JSONObject(dao.get("lead-1")!!.json).getString("stage"))
        Sync.enqueue(ctx,edit("stage" to "Qualified","city" to "Mumbai"))
        val cached=JSONObject(dao.get("lead-1")!!.json)
        assertEquals("Qualified",cached.getString("stage"));assertEquals("Mumbai",cached.getString("city"));assertTrue(cached.getBoolean("pendingSync"))
        val queue=dao.pending()
        assertEquals("one outbox entry per record",1,queue.size)
        val data=JSONObject(queue[0].payload).getJSONObject("data")
        assertEquals("Qualified",data.getString("stage"));assertEquals(3,data.getInt("rev"))
        assertEquals("New",JSONObject(queue[0].base).getString("stage"))
        assertEquals(requireNotNull(Vault(ctx).scopeId()),queue[0].ownerScope)
    }

    @Test fun pendingQueueSurvivesDatabaseReopen()=runBlocking{
        Sync.enqueue(ctx,edit("stage" to "Won"))
        CrmDatabase.resetForTest();DataKey.forgetForTest()
        assertEquals(1,dao.pending().size)
        assertEquals("Won",JSONObject(dao.get("lead-1")!!.json).getString("stage"))
    }

    @Test fun discardRestoresServerCopy()=runBlocking{
        Sync.enqueue(ctx,edit("stage" to "Lost"))
        Sync.discard(ctx,dao.pending().single().id)
        assertTrue(dao.pending().isEmpty())
        val restored=JSONObject(dao.get("lead-1")!!.json)
        assertEquals("New",restored.getString("stage"));assertFalse(restored.has("pendingSync"))
    }

    @Test fun deletingANeverSyncedRecordNeedsNoServerCall()=runBlocking{
        val task=JSONObject("""{"id":"t-new","kind":"task","title":"Call","due":1,"done":false,"lead":"","owner":"qa-user"}""")
        Sync.enqueue(ctx,task)
        Sync.enqueueRemove(ctx,JSONObject(dao.get("t-new")!!.json))
        assertTrue(dao.pending().isEmpty());assertNull(dao.get("t-new"))
    }

    @Test fun deletingASyncedRecordQueuesRemoveWithServerRevision()=runBlocking{
        dao.upsert(listOf(Record("t1","task","""{"id":"t1","kind":"task","rev":7,"title":"x"}""")))
        Sync.enqueue(ctx,JSONObject("""{"id":"t1","kind":"task","rev":7,"title":"edited"}"""))
        Sync.enqueueRemove(ctx,JSONObject(dao.get("t1")!!.json))
        val q=dao.pending().single()
        assertEquals("remove",q.operation);assertEquals(7,JSONObject(q.payload).getInt("rev"));assertNull(dao.get("t1"))
    }

    @Test fun deletingCallCancelsAndRemovesItsPendingEncryptedRecordingUpload()=runBlocking{
        dao.upsert(listOf(Record("call-1","call","""{"id":"call-1","kind":"call","rev":4,"lead":"lead-1"}""")))
        val dir=java.io.File(ctx.filesDir,"recordings").apply{mkdirs()}
        val recording=java.io.File(dir,"pending.m4a").apply{writeBytes(DataKey.seal(ctx,ByteArray(40){7}))}
        dao.enqueue(Pending("upload-1","upload","""{"id":"call-1","version":0}""",recording.name,"m4a",record="call-1",ownerScope=requireNotNull(Vault(ctx).scopeId())))
        Sync.enqueueRemove(ctx,JSONObject(dao.get("call-1")!!.json))
        assertFalse("orphaned encrypted upload is removed",recording.exists())
        assertEquals("remove",dao.pending().single().operation)
    }

    @Test fun revocationClearsCustomerDataButKeepsEncryptedQueue()=runBlocking{
        Sync.enqueue(ctx,edit("stage" to "Won"))
        Sync.lockOut(ctx,"Access revoked")
        assertNull(Vault(ctx).load());assertEquals("qa-user",Vault(ctx).lastIdentity())
        assertTrue(dao.allRecords().isEmpty());assertEquals(1,dao.pending().size)
        assertEquals("Access revoked",Sync.state.value.lockedReason)
    }

    @Test fun signOutAndRevocationRemoveTheAiVoiceCopy()=runBlocking{
        val copy=VoiceCache(AiVoice.CACHE_ID,requireNotNull(Vault(ctx).scopeId()),"{}",1)
        dao.putVoice(copy);Sync.lockOut(ctx,"Access revoked");assertTrue(dao.voice().isEmpty())
        dao.putVoice(copy);Sync.purge(ctx);assertTrue(dao.voice().isEmpty())
    }

    @Test fun aiVoiceCopyIsRemovedWhenThePermissionIsWithdrawn()=runBlocking{
        val scope=requireNotNull(Vault(ctx).scopeId());val on=JSONObject("""{"modules":{"aivoice":{"enabled":true}}}""")
        val yes=Access.from(JSONObject("""{"memberId":"qa-user","access":{"voice":{"view":true}}}"""),"qa-user");val no=Access.from(JSONObject("""{"memberId":"qa-user","access":{"voice":{}}}"""),"qa-user")
        val offline=Api("https://crm.invalid","x")
        dao.putVoice(VoiceCache(AiVoice.CACHE_ID,scope,"{}",1))
        AiVoice.refresh(ctx,offline,scope,yes,on);assertEquals("offline keeps the copy",1,dao.voice().size)
        AiVoice.refresh(ctx,offline,scope,no,on);assertTrue(dao.voice().isEmpty())
    }

    @Test fun conflictResolutionReappliesOnLatestRevision()=runBlocking{
        Sync.enqueue(ctx,edit("stage" to "Qualified"))
        val p=dao.pending().single()
        val server=JSONObject("""{"id":"lead-1","kind":"lead","rev":4,"name":"Renamed","stage":"New","city":"Pune"}""")
        dao.update(p.copy(state="conflict",server=server.toString()))
        val local=JSONObject(p.payload).getJSONObject("data")
        val merged=Conflicts.reapply("lead",JSONObject(p.base),local,server,emptyMap())
        Sync.resolve(ctx,p.id,merged)
        val after=dao.pending().single()
        assertEquals("",after.state)
        val sent=JSONObject(after.payload).getJSONObject("data")
        assertEquals(4,sent.getInt("rev"));assertEquals("Qualified",sent.getString("stage"));assertEquals("Renamed",sent.getString("name"))
    }

    private fun data(p:Pending)=JSONObject(p.payload).getJSONObject("data")
    private fun note(id:String)=JSONObject("""{"id":"$id","kind":"note","lead":"lead-1","body":"$id"}""")

    @Test fun savesAreStoredWhileASyncIsWaitingForTheServer()=runBlocking{
        // The worker keeps this lock for as long as the server takes.
        Sync.lock.withLock{
            withTimeout(5_000){
                (1..3).forEach{Sync.enqueue(ctx,note("note-$it"))}
                Sync.enqueue(ctx,edit("stage" to "Contacted"))
            }
        }
        assertEquals(4,dao.pending().size);assertEquals(3,dao.allRecords().count{it.kind=="note"})
    }

    @Test fun anEditMadeWhileTheRecordIsBeingSentIsKept()=runBlocking{
        Sync.enqueue(ctx,edit("stage" to "Contacted"))
        val sent=requireNotNull(Sync.claim(ctx,dao.pending().single().id))
        Sync.enqueue(ctx,edit("stage" to "Contacted","city" to "Mysuru"))
        assertEquals("the edit waits behind it",2,dao.pending().size);assertEquals("Contacted",data(dao.pendingItem(sent.id)!!).getString("stage"))
        val saved=JSONObject("""{"id":"lead-1","kind":"lead","rev":4,"name":"Synthetic","stage":"Contacted","city":"Pune"}""")
        Sync.delivered(ctx,sent,data(sent),saved);Sync.release(ctx,sent)
        val left=dao.pending().single()
        assertEquals("Mysuru",data(left).getString("city"));assertEquals(4,data(left).getInt("rev"));assertEquals(4,JSONObject(left.base).getInt("rev"))
        val shown=JSONObject(dao.get("lead-1")!!.json);assertEquals("Mysuru",shown.getString("city"));assertEquals(4,shown.getInt("rev"))
    }

    @Test fun anEditAfterDeliveryStartsFromTheSavedRevision()=runBlocking{
        Sync.enqueue(ctx,edit("stage" to "Contacted"))
        val sent=requireNotNull(Sync.claim(ctx,dao.pending().single().id))
        Sync.delivered(ctx,sent,data(sent),JSONObject("""{"id":"lead-1","kind":"lead","rev":4,"name":"Synthetic","stage":"Contacted","city":"Pune"}"""));Sync.release(ctx,sent)
        val row=JSONObject(dao.get("lead-1")!!.json)
        assertEquals(4,row.getInt("rev"));assertFalse(row.has("pendingSync"))
        Sync.enqueue(ctx,row.put("city","Hubballi"))
        assertEquals(4,data(dao.pending().single()).getInt("rev"));assertTrue(dao.pending().single().base.isNotEmpty())
    }

    @Test fun aFailedSendKeepsBothEditsAsOne()=runBlocking{
        Sync.enqueue(ctx,edit("stage" to "Contacted"))
        val sent=requireNotNull(Sync.claim(ctx,dao.pending().single().id))
        Sync.enqueue(ctx,edit("stage" to "Contacted","city" to "Mysuru"));Sync.release(ctx,sent)
        val left=dao.pending().single()
        assertEquals("Contacted",data(left).getString("stage"));assertEquals("Mysuru",data(left).getString("city"));assertEquals(3,data(left).getInt("rev"))
    }

    @Test fun deletingARecordThatIsBeingCreatedDeletesItOnTheServerToo()=runBlocking{
        Sync.enqueue(ctx,note("note-1"))
        val sent=requireNotNull(Sync.claim(ctx,dao.pending().single().id))
        Sync.enqueueRemove(ctx,JSONObject(dao.get("note-1")!!.json))
        Sync.delivered(ctx,sent,data(sent),note("note-1").put("rev",1));Sync.release(ctx,sent)
        val left=dao.pending().single()
        assertEquals("remove",left.operation);assertEquals(1,JSONObject(left.payload).getInt("rev"));assertNull("it does not come back on the phone",dao.get("note-1"))
    }
}
