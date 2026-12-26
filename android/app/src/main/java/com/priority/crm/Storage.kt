package com.priority.crm

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.room.*
import kotlinx.coroutines.flow.Flow
import net.zetetic.database.sqlcipher.SupportOpenHelperFactory
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.security.KeyStore
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

@Entity(tableName="records")
data class Record(@PrimaryKey val id:String,val kind:String,val json:String)

/**
 * Outbox entry. One active entry per record: consecutive offline edits are coalesced into it.
 * [base] is the server copy the first edit started from; [server] is the server copy seen at conflict time.
 * [state]: "" = waiting, "conflict" = server changed, "rejected" = server refused the data.
 */
@Entity(tableName="outbox")
data class Pending(
    @PrimaryKey val id:String,
    val operation:String,
    val payload:String,
    @ColumnInfo(defaultValue="''") val file:String="",
    @ColumnInfo(defaultValue="''") val extension:String="",
    @ColumnInfo(defaultValue="''") val error:String="",
    val created:Long=System.currentTimeMillis(),
    @ColumnInfo(defaultValue="''") val record:String="",
    @ColumnInfo(defaultValue="''") val base:String="",
    @ColumnInfo(defaultValue="''") val server:String="",
    @ColumnInfo(defaultValue="''") val state:String="",
    @ColumnInfo(defaultValue="0") val attempts:Int=0,
    @ColumnInfo(defaultValue="0") val updated:Long=0,
    @ColumnInfo(defaultValue="''") val ownerScope:String="",
)
/**
 * One call the CRM follows on this phone: opened from the app, or found in the call list for a known customer.
 * [id] is the id of the call in the CRM. It holds no sound; candidates are only names of files the dialer made.
 */
@Entity(tableName="captures")
data class Capture(
    @PrimaryKey val id:String,
    val ownerScope:String,
    val lead:String,
    val number:String,
    val direction:String,
    val started:Long,
    val state:String,
    /** When the employee confirmed that the customer agreed to being recorded. 0 = not confirmed. */
    @ColumnInfo(defaultValue="0") val consentAt:Long=0,
    @ColumnInfo(defaultValue="''") val reason:String="",
    @ColumnInfo(defaultValue="0") val date:Long=0,
    @ColumnInfo(defaultValue="0") val duration:Long=0,
    @ColumnInfo(defaultValue="''") val candidates:String="",
)
@Dao interface CrmDao {
    @Query("SELECT * FROM captures ORDER BY started DESC") fun capturesFlow():Flow<List<Capture>>
    @Query("SELECT * FROM captures ORDER BY started") suspend fun captures():List<Capture>
    @Query("SELECT * FROM captures WHERE id=:id") suspend fun capture(id:String):Capture?
    @Insert(onConflict=OnConflictStrategy.REPLACE) suspend fun putCapture(c:Capture)
    @Query("DELETE FROM captures WHERE id=:id") suspend fun removeCapture(id:String)
    @Query("UPDATE captures SET state=:state,reason=:reason,candidates='' WHERE id=:id") suspend fun captureState(id:String,state:String,reason:String="")
    @Query("UPDATE captures SET ownerScope=:to WHERE ownerScope=:from") suspend fun moveCaptures(from:String,to:String):Int
    @Query("DELETE FROM captures") suspend fun clearCaptures()
    @Query("SELECT * FROM records ORDER BY kind,id") fun observe():Flow<List<Record>>
    @Query("SELECT * FROM records") suspend fun allRecords():List<Record>
    @Query("SELECT * FROM outbox ORDER BY created") fun pendingFlow():Flow<List<Pending>>
    @Query("SELECT * FROM outbox ORDER BY created") suspend fun pending():List<Pending>
    @Query("SELECT * FROM outbox WHERE id=:id") suspend fun pendingItem(id:String):Pending?
    @Query("SELECT * FROM outbox WHERE record=:record ORDER BY created") suspend fun pendingFor(record:String):List<Pending>
    @Query("SELECT * FROM records WHERE id=:id") suspend fun get(id:String):Record?
    @Insert(onConflict=OnConflictStrategy.REPLACE) suspend fun upsert(records:List<Record>)
    @Query("DELETE FROM records WHERE id=:id") suspend fun deleteRecord(id:String)
    @Insert(onConflict=OnConflictStrategy.ABORT) suspend fun enqueue(p:Pending)
    @Update suspend fun update(p:Pending)
    @Query("UPDATE outbox SET error=:message,state=:state,attempts=attempts+1,updated=:now WHERE id=:id") suspend fun error(id:String,message:String,state:String="rejected",now:Long=System.currentTimeMillis())
    @Query("UPDATE outbox SET error='',state='',updated=:now WHERE id=:id") suspend fun clearError(id:String,now:Long=System.currentTimeMillis())
    @Query("DELETE FROM outbox WHERE id=:id") suspend fun remove(id:String)
    @Query("UPDATE outbox SET ownerScope=:scope WHERE ownerScope=''") suspend fun bindUnscoped(scope:String):Int
    @Query("UPDATE outbox SET ownerScope=:to WHERE ownerScope=:from") suspend fun moveScope(from:String,to:String):Int
    @Query("SELECT * FROM voice_cache") fun voiceFlow():Flow<List<VoiceCache>>
    @Query("SELECT * FROM voice_cache") suspend fun voice():List<VoiceCache>
    @Insert(onConflict=OnConflictStrategy.REPLACE) suspend fun putVoice(v:VoiceCache)
    @Query("DELETE FROM voice_cache") suspend fun clearVoice()
    @Query("DELETE FROM records") suspend fun clearRecords()
    @Query("DELETE FROM outbox") suspend fun clearOutbox()
    @Insert(onConflict=OnConflictStrategy.REPLACE) fun importRecords(records:List<Record>)
    @Insert(onConflict=OnConflictStrategy.IGNORE) fun importPending(items:List<Pending>)
}

/**
 * Schema strategy:
 * - Version 1 (app 1.0) was a plaintext Room database. [LegacyImport] copies its cache and outbox into the
 *   encrypted version-2 database on first start, then deletes the plaintext file.
 * - From version 2 every change ships an explicit [Migration] in [CrmDatabase.MIGRATIONS]; schemas are
 *   exported to app/schemas and destructive fallback is never enabled, so queued offline edits survive upgrades.
 */
@Database(entities=[Record::class,Pending::class,VoiceCache::class,Capture::class],version=5,exportSchema=true)
abstract class CrmDatabase:RoomDatabase() {
    abstract fun dao():CrmDao
    companion object {
        const val NAME="priority-crm-secure.db"
        const val LEGACY_NAME="priority-crm.db"
        val MIGRATIONS:Array<androidx.room.migration.Migration> = arrayOf(object:androidx.room.migration.Migration(2,3){
            override fun migrate(db:androidx.sqlite.db.SupportSQLiteDatabase){
                db.execSQL("ALTER TABLE outbox ADD COLUMN ownerScope TEXT NOT NULL DEFAULT ''")
            }
        },object:androidx.room.migration.Migration(3,4){
            override fun migrate(db:androidx.sqlite.db.SupportSQLiteDatabase){
                db.execSQL("CREATE TABLE IF NOT EXISTS `voice_cache` (`id` TEXT NOT NULL, `ownerScope` TEXT NOT NULL, `json` TEXT NOT NULL, `fetched` INTEGER NOT NULL, PRIMARY KEY(`id`))")
            }
        },object:androidx.room.migration.Migration(4,5){
            override fun migrate(db:androidx.sqlite.db.SupportSQLiteDatabase){
                db.execSQL("CREATE TABLE IF NOT EXISTS `captures` (`id` TEXT NOT NULL, `ownerScope` TEXT NOT NULL, `lead` TEXT NOT NULL, `number` TEXT NOT NULL, `direction` TEXT NOT NULL, `started` INTEGER NOT NULL, `state` TEXT NOT NULL, `consentAt` INTEGER NOT NULL DEFAULT 0, `reason` TEXT NOT NULL DEFAULT '', `date` INTEGER NOT NULL DEFAULT 0, `duration` INTEGER NOT NULL DEFAULT 0, `candidates` TEXT NOT NULL DEFAULT '', PRIMARY KEY(`id`))")
            }
        })
        @Volatile private var instance:CrmDatabase?=null
        fun get(ctx:Context):CrmDatabase=instance?:synchronized(this) {
            instance?:open(ctx.applicationContext).also{instance=it}
        }
        private fun open(ctx:Context):CrmDatabase {
            System.loadLibrary("sqlcipher")
            var key=DataKey.passphrase(ctx)
            if(key==null){
                // No key yet, or Android confirmed that it is gone for good (phone restored or reset). Then the old
                // encrypted file can never be read again. A key that only does not answer now throws instead.
                if(ctx.getDatabasePath(NAME).exists())DataKey.markLost(ctx)
                ctx.deleteDatabase(NAME)
                key=DataKey.create(ctx)
            }
            val db=Room.databaseBuilder(ctx,CrmDatabase::class.java,NAME)
                .openHelperFactory(SupportOpenHelperFactory(QuickKey.of(ctx,ctx.getDatabasePath(NAME))?:key))
                .addMigrations(*MIGRATIONS)
                .build()
            LegacyImport.run(ctx,db)
            return db
        }
        /** Test hook: forget the singleton so a test can reopen from disk. */
        fun resetForTest(){synchronized(this){instance?.close();instance=null}}
    }
}

/** Copies the plaintext v1 database (if any) into the encrypted database, preserving queued work. */
object LegacyImport {
    fun run(ctx:Context,db:CrmDatabase) {
        val legacy=ctx.getDatabasePath(CrmDatabase.LEGACY_NAME)
        if(!legacy.exists())return
        val records=mutableListOf<Record>();val outbox=mutableListOf<Pending>()
        try {
            android.database.sqlite.SQLiteDatabase.openDatabase(legacy.path,null,android.database.sqlite.SQLiteDatabase.OPEN_READONLY).use{plain->
                plain.rawQuery("SELECT id,kind,json FROM records",null).use{c->while(c.moveToNext())records+=Record(c.getString(0),c.getString(1),c.getString(2))}
                plain.rawQuery("SELECT id,operation,payload,file,extension,error,created FROM outbox",null).use{c->
                    while(c.moveToNext()){
                        val payload=c.getString(2)
                        val recordId=try{JSONObject(payload).optJSONObject("data")?.optString("id").orEmpty()}catch(_:Exception){""}
                        outbox+=Pending(c.getString(0),c.getString(1),payload,c.getString(3),c.getString(4),c.getString(5),c.getLong(6),record=recordId,
                            state=if(c.getString(5).isNullOrEmpty())"" else "rejected")
                    }
                }
            }
        } catch(_:Exception){ /* unreadable legacy cache: nothing recoverable */ }
        val dao=db.dao()
        db.runInTransaction { dao.importRecords(records); dao.importPending(outbox) }
        // Older recordings were stored in plaintext; encrypt them in place.
        outbox.filter{it.file.isNotEmpty()}.forEach{p->
            val f=File(ctx.filesDir,"recordings/"+p.file)
            if(f.isFile && !DataKey.isSealed(f)) DataKey.sealFile(ctx,f)
        }
        ctx.deleteDatabase(CrmDatabase.LEGACY_NAME)
    }
}

/**
 * SQLCipher turns its passphrase into the real key with 256,000 rounds, which takes seconds on a slow phone at every
 * start. The rounds protect passphrases that people think up; ours is 256 random bits already. So the result is worked
 * out once and kept, sealed with [DataKey]. The database file and its encryption stay as they are.
 */
object QuickKey {
    private const val PREFS="quick_key"
    private fun salt(db:File):ByteArray?=if(db.length()<4096)null else db.inputStream().use{i->ByteArray(16).takeIf{i.read(it)==16}}
    private fun hex(b:ByteArray)=b.joinToString(""){"%02x".format(it.toInt() and 255)}
    /** The key for this very file, tried out first. Null means: open it with the passphrase, as always. */
    fun of(ctx:Context,db:File):ByteArray?{
        val salt=salt(db)?:return null
        val kept=SecurePrefs(ctx,PREFS).get(hex(salt))?:return null
        val key="x'$kept${hex(salt)}'".toByteArray()
        return try{
            // A handler of our own: the usual one deletes a file it cannot read.
            net.zetetic.database.sqlcipher.SQLiteDatabase.openDatabase(db.path,key,null,net.zetetic.database.sqlcipher.SQLiteDatabase.OPEN_READWRITE,net.zetetic.database.DatabaseErrorHandler{},null).use{d->d.rawQuery("SELECT count(*) FROM sqlite_master",null).use{it.moveToFirst()}}
            key
        }catch(_:Exception){SecurePrefs(ctx,PREFS).clear();null}
    }
    /** Works the key out for the next start. Takes a few seconds once, so it is called when nobody waits. */
    fun prepare(ctx:Context){
        val db=ctx.getDatabasePath(CrmDatabase.NAME);val salt=salt(db)?:return;val prefs=SecurePrefs(ctx,PREFS)
        if(prefs.get(hex(salt))!=null)return
        val pass=DataKey.passphrase(ctx)?:return
        val spec=javax.crypto.spec.PBEKeySpec(String(pass,Charsets.US_ASCII).toCharArray(),salt,256_000,256)
        prefs.clear();prefs.put(hex(salt),hex(javax.crypto.SecretKeyFactory.getInstance("PBKDF2WithHmacSHA512").generateSecret(spec).encoded))
    }
}

/** Android's key store did not answer. The encrypted data is intact and must not be deleted. */
class DataKeyUnavailable(cause:Throwable):IllegalStateException("Secure storage is not answering. Restart the phone if this stays.",cause)

/**
 * 256-bit data key for the encrypted database, recordings and private preferences.
 * Stored only wrapped by a non-exportable Android Keystore AES-GCM key.
 */
object DataKey {
    private const val ALIAS="priority.crm.data"
    private const val PREFS="private_data_key"
    private val MAGIC=byteArrayOf(0x50,0x43,0x52,0x31) // "PCR1"
    @Volatile private var cached:ByteArray?=null
    private fun keystore():SecretKey {
        val store=KeyStore.getInstance("AndroidKeyStore").apply{load(null)}
        return (store.getKey(ALIAS,null) as? SecretKey) ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build())
        }.generateKey()
    }
    private fun raw(ctx:Context):ByteArray? {
        cached?.let{return it}
        val stored=ctx.getSharedPreferences(PREFS,Context.MODE_PRIVATE).getString("wrapped",null)?:return null
        var last:Exception?=null
        repeat(3){attempt->
            try {
                val b=Base64.decode(stored,Base64.NO_WRAP)
                // Asking for the key must not create a new one here: that would turn a passing fault into a lost key.
                val key=KeyStore.getInstance("AndroidKeyStore").apply{load(null)}.getKey(ALIAS,null) as? SecretKey?:return null
                val c=Cipher.getInstance("AES/GCM/NoPadding").apply{init(Cipher.DECRYPT_MODE,key,GCMParameterSpec(128,b.copyOfRange(0,12)))}
                return c.doFinal(b.copyOfRange(12,b.size)).also{cached=it}
            } catch(e:Exception){if(permanent(e))return null;last=e}
            if(attempt<2)Thread.sleep(150L*(attempt+1))
        }
        throw DataKeyUnavailable(last!!)
    }
    /** Only these prove that the key can never open the data again. Everything else may work on the next try. */
    internal fun permanent(e:Throwable):Boolean=generateSequence(e){it.cause}.take(5).any{
        it is android.security.keystore.KeyPermanentlyInvalidatedException||it is javax.crypto.AEADBadTagException||it is java.security.UnrecoverableKeyException
    }
    /** Remembers that unsent work was lost with the key, so the employee is told instead of finding out later. */
    fun markLost(ctx:Context){ctx.getSharedPreferences(PREFS,Context.MODE_PRIVATE).edit().putBoolean("lost",true).commit()}
    fun lost(ctx:Context)=ctx.getSharedPreferences(PREFS,Context.MODE_PRIVATE).getBoolean("lost",false)
    fun lostSeen(ctx:Context){ctx.getSharedPreferences(PREFS,Context.MODE_PRIVATE).edit().remove("lost").apply()}
    fun create(ctx:Context):ByteArray {
        val key=ByteArray(32).also{SecureRandom().nextBytes(it)}
        val c=Cipher.getInstance("AES/GCM/NoPadding").apply{init(Cipher.ENCRYPT_MODE,keystore())}
        val wrapped=c.iv+c.doFinal(key)
        check(ctx.getSharedPreferences(PREFS,Context.MODE_PRIVATE).edit().putString("wrapped",Base64.encodeToString(wrapped,Base64.NO_WRAP)).commit())
        cached=key
        return passphraseOf(key)
    }
    private fun passphraseOf(key:ByteArray)=key.joinToString(""){"%02x".format(it.toInt() and 255)}.toByteArray()
    /** SQLCipher passphrase, or null when no usable key exists yet. */
    fun passphrase(ctx:Context):ByteArray?=raw(ctx)?.let(::passphraseOf)
    private fun spec(ctx:Context)=SecretKeySpec(raw(ctx)?:error("Data key unavailable"),"AES")
    fun seal(ctx:Context,plain:ByteArray):ByteArray {
        val c=Cipher.getInstance("AES/GCM/NoPadding").apply{init(Cipher.ENCRYPT_MODE,spec(ctx))}
        return MAGIC+c.iv+c.doFinal(plain)
    }
    fun open(ctx:Context,sealed:ByteArray):ByteArray {
        require(sealed.size>16 && sealed.copyOfRange(0,4).contentEquals(MAGIC)){"Not sealed"}
        val c=Cipher.getInstance("AES/GCM/NoPadding").apply{init(Cipher.DECRYPT_MODE,spec(ctx),GCMParameterSpec(128,sealed.copyOfRange(4,16)))}
        return c.doFinal(sealed.copyOfRange(16,sealed.size))
    }
    fun isSealed(f:File):Boolean=f.inputStream().use{val h=ByteArray(4);it.read(h)==4 && h.contentEquals(MAGIC)}
    /** Encrypts a stream into [dest] (bounded by the caller; recordings are capped at 20 MB). */
    fun sealStream(ctx:Context,input:InputStream,dest:File,limit:Long):Long {
        val bytes=java.io.ByteArrayOutputStream()
        var total=0L;val buf=ByteArray(8192)
        while(true){val n=input.read(buf);if(n<0)break;total+=n;require(total<=limit){"Maximum recording size is ${limit/1_000_000} MB"};bytes.write(buf,0,n)}
        dest.writeBytes(seal(ctx,bytes.toByteArray()))
        return total
    }
    fun sealFile(ctx:Context,f:File){f.writeBytes(seal(ctx,f.readBytes()))}
    /** A process death can interrupt a decrypted upload temp; clear it before the next worker. */
    fun clearUploadTemps(ctx:Context){ctx.cacheDir.listFiles()?.filter{it.isFile&&(it.name.startsWith("upload-")||it.name.startsWith("recording-download-"))}?.forEach{it.delete()}}
    /** Decrypts a sealed file to a temporary plaintext copy that the caller must delete. */
    fun openToTemp(ctx:Context,f:File,ext:String):File {
        val out=File.createTempFile("upload-",".$ext",ctx.cacheDir)
        out.writeBytes(if(isSealed(f))open(ctx,f.readBytes()) else f.readBytes())
        return out
    }
    fun copy(input:InputStream,out:OutputStream){input.copyTo(out)}
    fun forgetForTest(){cached=null}
}

/** Small preference store whose values are encrypted with [DataKey]. Used for the cached employee profile. */
class SecurePrefs(private val ctx:Context,name:String) {
    private val prefs=ctx.getSharedPreferences(name,Context.MODE_PRIVATE)
    fun put(key:String,value:String?){
        if(value==null){prefs.edit().remove(key).apply();return}
        prefs.edit().putString(key,Base64.encodeToString(DataKey.seal(ctx,value.toByteArray()),Base64.NO_WRAP)).apply()
    }
    fun get(key:String):String?=try{prefs.getString(key,null)?.let{String(DataKey.open(ctx,Base64.decode(it,Base64.NO_WRAP)))}}catch(_:Exception){null}
    fun clear(){prefs.edit().clear().commit()}
}

/** [business] is the business that is open on this phone. Empty until the server has said which one it is. */
data class Session(val origin:String,val cookie:String,val email:String,val identity:String,val expiry:Long,val business:String="")
class Vault(private val ctx:Context) {
    private val prefs=ctx.getSharedPreferences("private_session",Context.MODE_PRIVATE)
    private val alias="priority.crm.session"
    private fun key():SecretKey {
        val store=KeyStore.getInstance("AndroidKeyStore").apply{load(null)}
        return (store.getKey(alias,null) as? SecretKey) ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }
    fun save(s:Session) {
        val c=Cipher.getInstance("AES/GCM/NoPadding").apply{init(Cipher.ENCRYPT_MODE,key())}
        val json=JSONObject().put("origin",s.origin).put("cookie",s.cookie).put("email",s.email).put("identity",s.identity).put("expiry",s.expiry).put("business",s.business)
        val data=c.iv+c.doFinal(json.toString().toByteArray())
        check(prefs.edit().putString("session",Base64.encodeToString(data,Base64.NO_WRAP)).putString("last_identity",s.identity).putString("last_email",s.email).putString("last_origin",s.origin).putString("last_scope",WorkspaceBinding.scope(s)).putString("last_business",s.business).commit())
        SessionStore.set(s)
    }
    fun load():Session? = try {
        val raw=prefs.getString("session",null)
        if(raw==null) null else {
            val b=Base64.decode(raw,Base64.NO_WRAP)
            val c=Cipher.getInstance("AES/GCM/NoPadding").apply{init(Cipher.DECRYPT_MODE,key(),GCMParameterSpec(128,b.copyOfRange(0,12)))}
            val j=JSONObject(String(c.doFinal(b.copyOfRange(12,b.size))))
            Session(j.getString("origin"),j.getString("cookie"),j.getString("email"),j.getString("identity"),j.getLong("expiry"),j.optString("business"))
        }
    } catch (_:Exception){null}
    /** Identity of the last signed-in employee; kept after sign-out so queued work is only replayed for them. */
    fun lastIdentity():String?=prefs.getString("last_identity",null)
    fun lastEmail():String?=prefs.getString("last_email",null)
    fun lastOrigin():String?=prefs.getString("last_origin",null)
    fun lastScope():String?=prefs.getString("last_scope",null)
    fun lastBusiness():String=prefs.getString("last_business","").orEmpty()
    fun scopeId():String?=load()?.let{WorkspaceBinding.scope(it)}
    /** Ends the session but keeps the identity marker (session expiry / revocation). */
    fun clear(){prefs.edit().remove("session").commit();SessionStore.set(null)}
    /** Forgets everything including the identity marker (explicit "clear local data"). */
    fun forget(){prefs.edit().clear().commit();SessionStore.set(null)}
}

/** Pure workspace ownership rules shared by login and regression tests. */
object WorkspaceBinding {
    /**
     * Whose data something is: one employee at one CRM, in one business. Everything stored on the phone carries it, so
     * what was typed in one business is never shown in or sent to another. Before the business is known it is the
     * account alone, which is also what older versions of the app wrote.
     */
    fun scope(session:Session):String=account(session)+(if(session.business.isEmpty())"" else "."+session.business)
    /** Queued work of the same employee, in whichever business. */
    fun sameEmployee(scope:String,session:Session)=scope==account(session)||scope.startsWith(account(session)+".")
    fun businessOf(scope:String)=scope.substringAfter('.',"")
    fun account(session:Session):String=java.security.MessageDigest.getInstance("SHA-256")
        .digest((session.origin.trimEnd('/')+"\n"+session.identity).toByteArray())
        .joinToString(""){"%02x".format(it.toInt() and 255)}
    fun sameAccount(lastIdentity:String?,lastOrigin:String?,next:Session)=
        lastIdentity==next.identity && lastOrigin==next.origin
    fun needsReset(lastIdentity:String?,lastOrigin:String?,hasLocalData:Boolean,next:Session)=
        (lastIdentity!=null&&lastIdentity!=next.identity) ||
            (lastOrigin!=null&&lastOrigin!=next.origin) ||
            ((lastOrigin==null||lastIdentity==null)&&hasLocalData)
    fun canAdoptUnscoped(lastIdentity:String?,lastOrigin:String?,lastScope:String?,next:Session)=
        sameAccount(lastIdentity,lastOrigin,next) && lastScope!=null && sameEmployee(lastScope,next)
}

/** Process-wide session state shared by the UI and background workers. */
object SessionStore {
    val state=kotlinx.coroutines.flow.MutableStateFlow<Session?>(null)
    fun set(s:Session?){state.value=s}
}
