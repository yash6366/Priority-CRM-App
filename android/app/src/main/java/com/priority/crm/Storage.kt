package com.priority.crm

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.room.*
import kotlinx.coroutines.flow.Flow
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@Entity(tableName="records")
data class Record(@PrimaryKey val id:String,val kind:String,val json:String)
@Entity(tableName="outbox")
data class Pending(@PrimaryKey val id:String,val operation:String,val payload:String,val file:String="",val extension:String="",val error:String="",val created:Long=System.currentTimeMillis())
@Dao interface CrmDao {
    @Query("SELECT * FROM records ORDER BY kind,id") fun observe():Flow<List<Record>>
    @Query("SELECT * FROM outbox ORDER BY created") fun pendingFlow():Flow<List<Pending>>
    @Query("SELECT * FROM outbox ORDER BY created") suspend fun pending():List<Pending>
    @Query("SELECT * FROM records WHERE id=:id") suspend fun get(id:String):Record?
    @Insert(onConflict=OnConflictStrategy.REPLACE) suspend fun upsert(records:List<Record>)
    @Insert(onConflict=OnConflictStrategy.ABORT) suspend fun enqueue(p:Pending)
    @Query("UPDATE outbox SET error=:message WHERE id=:id") suspend fun error(id:String,message:String)
    @Query("DELETE FROM outbox WHERE id=:id") suspend fun remove(id:String)
    @Query("DELETE FROM records") suspend fun clearRecords()
    @Query("DELETE FROM outbox") suspend fun clearOutbox()
}
@Database(entities=[Record::class,Pending::class],version=1,exportSchema=false)
abstract class CrmDatabase:RoomDatabase() {
    abstract fun dao():CrmDao
    companion object {
        @Volatile private var instance:CrmDatabase?=null
        fun get(ctx:Context)=instance?:synchronized(this) {
            instance?:Room.databaseBuilder(ctx.applicationContext,CrmDatabase::class.java,"priority-crm.db").build().also{instance=it}
        }
    }
}
data class Session(val origin:String,val cookie:String,val email:String,val identity:String,val expiry:Long)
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
        val json=JSONObject().put("origin",s.origin).put("cookie",s.cookie).put("email",s.email).put("identity",s.identity).put("expiry",s.expiry)
        val data=c.iv+c.doFinal(json.toString().toByteArray())
        check(prefs.edit().putString("session",Base64.encodeToString(data,Base64.NO_WRAP)).commit())
    }
    fun load():Session? = try {
        val raw=prefs.getString("session",null)
        if(raw==null) null else {
            val b=Base64.decode(raw,Base64.NO_WRAP)
            val c=Cipher.getInstance("AES/GCM/NoPadding").apply{init(Cipher.DECRYPT_MODE,key(),GCMParameterSpec(128,b.copyOfRange(0,12)))}
            val j=JSONObject(String(c.doFinal(b.copyOfRange(12,b.size))))
            Session(j.getString("origin"),j.getString("cookie"),j.getString("email"),j.getString("identity"),j.getLong("expiry"))
        }
    } catch (_:Exception){null}
    fun clear(){prefs.edit().clear().commit()}
}
