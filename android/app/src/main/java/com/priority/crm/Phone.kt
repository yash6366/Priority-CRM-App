package com.priority.crm
import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.CallLog
import android.provider.OpenableColumns
import org.json.JSONObject
import java.io.File
import java.util.UUID
data class HistoryCall(val date:Long,val duration:Long,val direction:String,val outcome:String)
object Phone {
    fun dial(ctx:Context,number:String) {
        ctx.startActivity(Intent(Intent.ACTION_DIAL,Uri.fromParts("tel",Rules.phone(number),null)))
    }
    // Only a user-requested scan, on the internal build, restricted to the selected lead.
    fun history(ctx:Context,number:String):List<HistoryCall> {
        if(!BuildConfig.CALL_LOG_ENABLED || ctx.checkSelfPermission(Manifest.permission.READ_CALL_LOG)!=PackageManager.PERMISSION_GRANTED)return emptyList()
        val rows=mutableListOf<HistoryCall>()
        val cols=arrayOf(CallLog.Calls.NUMBER,CallLog.Calls.DATE,CallLog.Calls.DURATION,CallLog.Calls.TYPE)
        val since=System.currentTimeMillis()-30L*86400000
        ctx.contentResolver.query(CallLog.Calls.CONTENT_URI,cols,"${CallLog.Calls.DATE} >= ?",arrayOf(since.toString()),"${CallLog.Calls.DATE} DESC")?.use { c ->
            while(c.moveToNext() && rows.size<30){
                if(!Rules.matchIndian(c.getString(0).orEmpty(),number))continue
                val type=c.getInt(3)
                if(type !in listOf(CallLog.Calls.INCOMING_TYPE,CallLog.Calls.OUTGOING_TYPE,CallLog.Calls.MISSED_TYPE))continue
                rows+=HistoryCall(c.getLong(1),c.getLong(2),if(type==CallLog.Calls.OUTGOING_TYPE)"Outgoing" else "Incoming",if(type==CallLog.Calls.MISSED_TYPE)"Missed" else if(c.getLong(2)>0)"Connected" else "Not answered")
            }
        }
        return rows
    }
    fun importRecording(ctx:Context,uri:Uri,call:String,version:Int):Pending {
        val resolver=ctx.contentResolver
        val name=resolver.query(uri,arrayOf(OpenableColumns.DISPLAY_NAME),null,null,null)?.use{if(it.moveToFirst())it.getString(0) else null}?:throw IllegalArgumentException("Choose an audio file")
        val ext=Rules.audioExtension(name)
        val dir=File(ctx.filesDir,"recordings").apply{mkdirs()}
        val id=UUID.randomUUID().toString();val file=File(dir,"$id.$ext")
        try {
            resolver.openInputStream(uri)?.use{input->file.outputStream().use{out->
                var total=0L;val buf=ByteArray(8192)
                while(true){val n=input.read(buf);if(n<0)break;total+=n;require(total<=Rules.MAX_AUDIO_BYTES){"Maximum recording size is 4 MB"};out.write(buf,0,n)}
                require(total>=32){"Recording is empty"}
            }} ?: throw IllegalArgumentException("Recording is unreadable")
            return Pending(id,"upload",JSONObject().put("id",call).put("version",version).toString(),file.name,ext)
        }catch(e:Exception){file.delete();throw e}
    }
}
