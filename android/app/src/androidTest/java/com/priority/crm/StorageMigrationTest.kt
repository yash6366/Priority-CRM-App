package com.priority.crm

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/** Upgrade path from app 1.0 (plaintext Room v1) to the encrypted v2 database. */
@RunWith(AndroidJUnit4::class)
class StorageMigrationTest {
    private val ctx:Context=ApplicationProvider.getApplicationContext()
    @Before fun clean(){CrmDatabase.resetForTest();ctx.deleteDatabase(CrmDatabase.NAME);ctx.deleteDatabase(CrmDatabase.LEGACY_NAME);File(ctx.filesDir,"recordings").deleteRecursively()}
    @After fun after(){CrmDatabase.resetForTest()}

    @Test fun legacyPlaintextCacheAndOutboxMoveIntoEncryptedDatabase()=runBlocking{
        // Exact table layout Room 2.6 generated for version 1.
        val legacy=ctx.getDatabasePath(CrmDatabase.LEGACY_NAME).apply{parentFile?.mkdirs()}
        android.database.sqlite.SQLiteDatabase.openOrCreateDatabase(legacy,null).use{db->
            db.execSQL("CREATE TABLE IF NOT EXISTS `records` (`id` TEXT NOT NULL, `kind` TEXT NOT NULL, `json` TEXT NOT NULL, PRIMARY KEY(`id`))")
            db.execSQL("CREATE TABLE IF NOT EXISTS `outbox` (`id` TEXT NOT NULL, `operation` TEXT NOT NULL, `payload` TEXT NOT NULL, `file` TEXT NOT NULL, `extension` TEXT NOT NULL, `error` TEXT NOT NULL, `created` INTEGER NOT NULL, PRIMARY KEY(`id`))")
            db.execSQL("INSERT INTO records VALUES('lead-1','lead','{\"id\":\"lead-1\",\"kind\":\"lead\",\"rev\":2,\"name\":\"Synthetic Lead\"}')")
            db.execSQL("INSERT INTO outbox VALUES('p1','save','{\"op\":\"save\",\"data\":{\"id\":\"lead-1\",\"kind\":\"lead\",\"rev\":2,\"stage\":\"Won\"}}','','','',1)")
            db.execSQL("INSERT INTO outbox VALUES('p2','save','{\"op\":\"save\",\"data\":{\"id\":\"t1\",\"kind\":\"task\"}}','','','Rejected by server',2)")
            db.version=1
        }
        val dir=File(ctx.filesDir,"recordings").apply{mkdirs()}
        File(dir,"r1.wav").writeBytes(ByteArray(64){7})
        android.database.sqlite.SQLiteDatabase.openDatabase(legacy.path,null,0).use{it.execSQL("INSERT INTO outbox VALUES('p3','upload','{\"id\":\"call-1\",\"version\":0}','r1.wav','wav','',3)")}

        val dao=CrmDatabase.get(ctx).dao()
        assertEquals("Synthetic Lead",JSONObject(dao.get("lead-1")!!.json).getString("name"))
        val pending=dao.pending().associateBy{it.id}
        assertEquals(setOf("p1","p2","p3"),pending.keys)
        assertEquals("lead-1",pending["p1"]!!.record)
        assertEquals("rejected",pending["p2"]!!.state)
        assertFalse("plaintext database removed",legacy.exists())
        val header=ctx.getDatabasePath(CrmDatabase.NAME).inputStream().use{val b=ByteArray(16);it.read(b);String(b)}
        assertFalse("encrypted file has no SQLite plaintext header",header.startsWith("SQLite format 3"))
        val rec=File(dir,"r1.wav")
        assertTrue("legacy recording encrypted in place",DataKey.isSealed(rec))
        val plain=DataKey.openToTemp(ctx,rec,"wav");try{assertArrayEquals(ByteArray(64){7},plain.readBytes())}finally{plain.delete()}
    }

    @Test fun encryptedDatabaseReopensAfterProcessRestart()=runBlocking{
        CrmDatabase.get(ctx).dao().upsert(listOf(Record("x","task","{\"id\":\"x\"}")))
        CrmDatabase.resetForTest();DataKey.forgetForTest()
        assertNotNull(CrmDatabase.get(ctx).dao().get("x"))
    }

    @Test fun version3KeepsQueuedWorkWhenAiVoiceCacheIsAdded()=upgrade(3)
    @Test fun version4KeepsQueuedWorkWhenCallsAreFollowed()=upgrade(4)
    /** Builds an older version from its exported schema, then opens it with the current app. */
    private fun upgrade(version:Int)=runBlocking{
        CrmDatabase.get(ctx);CrmDatabase.resetForTest();ctx.deleteDatabase(CrmDatabase.NAME)
        val schema=JSONObject(androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().context.assets.open("com.priority.crm.CrmDatabase/$version.json").bufferedReader().readText()).getJSONObject("database")
        net.zetetic.database.sqlcipher.SQLiteDatabase.openOrCreateDatabase(ctx.getDatabasePath(CrmDatabase.NAME),DataKey.passphrase(ctx)!!,null,null).use{db->
            val tables=schema.getJSONArray("entities")
            for(i in 0 until tables.length())tables.getJSONObject(i).let{db.execSQL(it.getString("createSql").replace("\${TABLE_NAME}",it.getString("tableName")))}
            val setup=schema.getJSONArray("setupQueries");for(i in 0 until setup.length())db.execSQL(setup.getString(i))
            db.execSQL("INSERT INTO records VALUES('lead-1','lead','{\"id\":\"lead-1\"}')")
            db.execSQL("INSERT INTO outbox(id,operation,payload,created,ownerScope) VALUES('p1','save','{}',1,'scope')")
            db.version=version
        }
        val dao=CrmDatabase.get(ctx).dao()
        assertNotNull(dao.get("lead-1"));assertEquals("scope",dao.pending().single().ownerScope);assertTrue(dao.voice().isEmpty())
        dao.putVoice(VoiceCache(AiVoice.CACHE_ID,"scope","{}",5));assertEquals(5L,dao.voice().single().fetched)
        dao.putCapture(Capture("c","scope","l","9","Outgoing",1,"dialling"));assertEquals(0L,dao.captures().single().consentAt)
    }

    @Test fun securePrefsAreNotStoredInPlaintext(){
        SecurePrefs(ctx,"qa_secure").put("user","""{"name":"Synthetic Employee"}""")
        val raw=ctx.getSharedPreferences("qa_secure",Context.MODE_PRIVATE).getString("user","")!!
        assertFalse(raw.contains("Synthetic"))
        assertEquals("""{"name":"Synthetic Employee"}""",SecurePrefs(ctx,"qa_secure").get("user"))
    }

    /** The quick key opens the same file with the same data; a wrong one is noticed, forgotten and harms nothing. */
    @Test fun theQuickKeyOpensTheSameDatabaseAndAWrongOneLosesNothing()=runBlocking{
        val file=ctx.getDatabasePath(CrmDatabase.NAME);CrmDatabase.resetForTest()
        CrmDatabase.get(ctx).dao().upsert(listOf(Record("quick","lead","{}")));CrmDatabase.resetForTest()
        ctx.getSharedPreferences("quick_key",Context.MODE_PRIVATE).edit().clear().commit()
        assertNull("nothing kept yet",QuickKey.of(ctx,file));QuickKey.prepare(ctx)
        val at=System.nanoTime();assertNotNull(QuickKey.of(ctx,file));assertTrue("quick",System.nanoTime()-at<1_000_000_000L)
        assertEquals("quick",CrmDatabase.get(ctx).dao().get("quick")!!.id);CrmDatabase.resetForTest()
        assertFalse("sealed, never readable in the settings file",ctx.getSharedPreferences("quick_key",Context.MODE_PRIVATE).all.values.any{(it as String).matches(Regex("[0-9a-f]{64}"))})
        val salt=ctx.getSharedPreferences("quick_key",Context.MODE_PRIVATE).all.keys.single();SecurePrefs(ctx,"quick_key").put(salt,"00".repeat(32));Thread.sleep(200)
        assertNull("a wrong key is refused",QuickKey.of(ctx,file));assertTrue("the file is still there",file.length()>4096)
        assertEquals("and opens as before","quick",CrmDatabase.get(ctx).dao().get("quick")!!.id)
    }
}
