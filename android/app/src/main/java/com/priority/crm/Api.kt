package com.priority.crm
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.io.IOException
import java.io.File
import java.io.ByteArrayOutputStream
import android.content.Context

class ApiError(val status:Int,message:String,val code:String=""):IOException(message) {
    /** The open business was deactivated, or this employee was taken out of it. */
    val businessClosed get()=code=="business_unavailable"
}
/** [business] goes with every request. It is only a wish: the server checks it against this person's memberships. */
class Api(private val origin:String,private val cookie:String="",private val business:String="") {
    constructor(s:Session):this(s.origin,s.cookie,s.business)
    private fun JSONObject.here()=if(business.isEmpty()||has("business"))this else put("business",business)
    data class Response(val json:JSONObject,val cookie:String?)
    private fun request(path:String, json:JSONObject?, file:File?=null):Response {
        val c=(URL(origin+path).openConnection() as HttpURLConnection).apply{
            requestMethod="POST"; connectTimeout=15000; readTimeout=if(json?.optString("action") in setOf("localAnalyse","localTranscribe","analyse","transcribe"))270000 else 30000
            instanceFollowRedirects=false; doOutput=true
            setRequestProperty("Origin",origin);setRequestProperty("X-Priority","1")
            if(cookie.isNotEmpty()) setRequestProperty("Cookie",cookie)
            setRequestProperty("Content-Type",if(file==null)"application/json" else "application/octet-stream")
            if(file!=null){setRequestProperty("X-Confirmed","yes");setFixedLengthStreamingMode(file.length())}
        }
        try {
            c.outputStream.use{out->if(file!=null)file.inputStream().use{it.copyTo(out)} else out.write(json.toString().toByteArray())}
            val status=c.responseCode
            val stream=if(status in 200..299)c.inputStream else c.errorStream
            val raw=stream?.bufferedReader()?.use{it.readText()}.orEmpty()
            val data=try{JSONObject(raw)}catch(_:Exception){JSONObject()}
            if(status !in 200..299)throw ApiError(status,data.optString("error","Request failed ($status)"),data.optString("code"))
            return Response(data,c.getHeaderField("Set-Cookie")?.substringBefore(';'))
        } finally { c.disconnect() }
    }
    fun login(email:String,password:String):Session {
        val res=request("/api/auth",JSONObject().put("action","login").put("email",email).put("password",password))
        val token=res.cookie?.takeIf{it.startsWith("__Host-crm=")}?:throw IOException("HTTPS session missing")
        val who=Api(origin,token).auth("status").getJSONObject("user")
        return Session(origin,token,who.getString("email"),who.getString("userId"),System.currentTimeMillis()+12*3600000)
    }
    fun leads(action:String,x:JSONObject=JSONObject())=crm(x.put("op","leads").put("action",action))
    fun auth(action:String)=request("/api/auth",JSONObject().put("action",action)).json
    fun auth(payload:JSONObject)=request("/api/auth",payload).json
    fun crm(payload:JSONObject)=request("/api/crm",payload.here()).json
    fun aiVoice(action:String,x:JSONObject=JSONObject())=crm(x.put("op","aivoice").put("action",action))
    /** AI call audio, kept in memory only. */
    fun aiVoiceRecording(id:String):ByteArray=audio("/api/crm",JSONObject().put("op","aivoice").put("action","recording_audio").put("id",id))
    fun voice(payload:JSONObject)=request("/api/voice",payload.here()).json
    fun upload(id:String,version:Int,ext:String,file:File)=request("/api/voice?call=$id&v=$version&ext=$ext"+(if(business.isEmpty())"" else "&business=$business"),null,file).json
    fun downloadAudio(ctx:Context,id:String,version:Int,destination:File,action:String="audio") {
        try{destination.writeBytes(DataKey.seal(ctx,audio("/api/voice",JSONObject().put("action",action).put("id",id).put("version",version))))}
        catch(e:Exception){destination.delete();throw e}
    }
    private fun audio(path:String,payload:JSONObject):ByteArray {
        val c=(URL(origin+path).openConnection() as HttpURLConnection).apply {
            requestMethod="POST";connectTimeout=15000;readTimeout=30000;instanceFollowRedirects=false;doOutput=true
            setRequestProperty("Origin",origin);setRequestProperty("X-Priority","1");setRequestProperty("Cookie",cookie);setRequestProperty("Content-Type","application/json")
        }
        try {
            c.outputStream.use{it.write(payload.here().toString().toByteArray())}
            if(c.responseCode!=200)throw ApiError(c.responseCode,"Recording not available to this account")
            require(c.contentType?.startsWith("audio/")==true){"Invalid audio response"}
            return c.inputStream.use{input->ByteArrayOutputStream().use{out->
                var size=0L;val buf=ByteArray(8192)
                while(true){val n=input.read(buf);if(n<0)break;size+=n;require(size<=Rules.MAX_AUDIO_BYTES){"Recording exceeds limit"};out.write(buf,0,n)}
                out.toByteArray()
            }}
        }finally{c.disconnect()}
    }
    data class Snapshot(val records:List<Record>,val user:JSONObject?,val channels:org.json.JSONArray?)
    fun snapshot():Snapshot {
        val all=mutableListOf<Record>();var after="";var user:JSONObject?=null;var channels:org.json.JSONArray?=null
        do {
            val data=crm(JSONObject().put("op","load").put("after",after))
            if(user==null){user=data.optJSONObject("user");channels=data.optJSONArray("channels")}
            val rows=data.getJSONArray("records")
            for(i in 0 until rows.length()){
                val r=rows.getJSONObject(i);all+=Record(r.getString("id"),r.getString("kind"),r.toString())
            }
            val next=if(data.isNull("next"))"" else data.optString("next")
            if(next.isNotEmpty() && next<=after)throw IOException("Invalid pagination")
            after=next
        }while(after.isNotEmpty())
        return Snapshot(all,user,channels)
    }
    /** Workspace-bound server cursor; a missing/expired cursor asks the server for a full page snapshot. */
    fun syncPage(cursor:String?=null,after:String="",snapshot:Boolean=false):JSONObject=
        crm(JSONObject().put("op","android_sync").put("cursor",cursor?:JSONObject.NULL).put("after",after).put("snapshot",snapshot))
    fun records():List<Record> = snapshot().records
    fun remove(id:String,rev:Int)=crm(JSONObject().put("op","remove").put("id",id).put("rev",rev))
    fun export(kind:String)=crm(JSONObject().put("op","export").put("kind",kind))
}
