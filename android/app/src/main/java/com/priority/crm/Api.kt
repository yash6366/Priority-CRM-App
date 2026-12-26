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
    fun login(email:String,password:String)=signIn(JSONObject().put("action","login").put("email",email).put("password",password))
    /** First sign-in of a new person, or a forgotten password: the one-time code from an admin sets the password. */
    fun activate(email:String,code:String,password:String)=signIn(JSONObject().put("action","activate").put("email",email).put("code",code).put("password",password))
    /** Ends every other sign-in of this person. This phone goes on with the session it gets back. */
    fun changePassword(current:String,password:String)=signIn(JSONObject().put("action","password").put("current",current).put("password",password))
    private fun signIn(x:JSONObject):Session {
        val res=request("/api/auth",x)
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
    private fun raw(id:String,version:Int,ext:String,about:JSONObject,file:File,more:String="")=request("/api/voice?call=$id&v=$version&ext=$ext"+
        listOf("source","match","agreed").joinToString(""){k->about.optString(k).let{if(it.isBlank())"" else "&$k=$it"}}+more+(if(business.isEmpty())"" else "&business=$business"),null,file).json
    /** Sends a recording. A large one goes in parts; after an interruption only the missing ones are sent. */
    fun sendRecording(id:String,version:Int,ext:String,file:File,sha:String,about:JSONObject):JSONObject {
        if(file.length()<=Rules.PART_BYTES)return raw(id,version,ext,about,file)
        val count=((file.length()+Rules.PART_BYTES-1)/Rules.PART_BYTES).toInt()
        fun x(action:String)=JSONObject().put("action",action).put("id",id).put("version",version).put("sha",sha).put("consent",true).put("source",about.optString("source","manual"))
        repeat(2){
            val state=voice(x("parts"))
            // Another try already finished it and only the answer was lost.
            if(state.optJSONObject("audio")!=null)return state
            val there=state.getJSONArray("parts").let{a->(0 until a.length()).map{a.getJSONObject(it).getInt("part")}.toSet()}
            for(n in 0 until count)if(n !in there){
                val part=File(file.path+".part")
                try{
                    java.io.RandomAccessFile(file,"r").use{f->
                        val from=n.toLong()*Rules.PART_BYTES;val bytes=ByteArray(minOf(Rules.PART_BYTES.toLong(),file.length()-from).toInt())
                        f.seek(from);f.readFully(bytes);part.writeBytes(bytes)
                    }
                    raw(id,version,ext,about,part,"&sha=$sha&part=$n")
                }finally{part.delete()}
            }
            try{return voice(x("assemble").put("parts",count).put("name","recording.$ext").put("match",about.optString("match","employee")).put("agreedAt",about.optLong("agreed")))}
            catch(e:ApiError){if(e.code!="parts_missing")throw e}
        }
        throw IOException("The recording did not arrive complete")
    }
    fun downloadAudio(ctx:Context,id:String,version:Int,destination:File,action:String="audio") {
        try{
            val out=ByteArrayOutputStream();var total:Long
            // A long recording comes in parts. A server that does not know parts sends everything at once.
            do{
                val (bytes,size)=slice("/api/voice",JSONObject().put("action",action).put("id",id).put("version",version).put("from",out.size()))
                total=size;out.write(bytes)
                require(out.size()<=Rules.MAX_AUDIO_BYTES){"Recording exceeds limit"}
            }while(out.size()<total&&bytes.isNotEmpty())
            if(out.size()<total)throw IOException("The recording did not arrive complete")
            destination.writeBytes(DataKey.seal(ctx,out.toByteArray()))
        }
        catch(e:Exception){destination.delete();throw e}
    }
    private fun audio(path:String,payload:JSONObject)=slice(path,payload).first
    private fun slice(path:String,payload:JSONObject):Pair<ByteArray,Long> {
        val c=(URL(origin+path).openConnection() as HttpURLConnection).apply {
            requestMethod="POST";connectTimeout=15000;readTimeout=30000;instanceFollowRedirects=false;doOutput=true
            setRequestProperty("Origin",origin);setRequestProperty("X-Priority","1");setRequestProperty("Cookie",cookie);setRequestProperty("Content-Type","application/json")
        }
        try {
            c.outputStream.use{it.write(payload.here().toString().toByteArray())}
            if(c.responseCode!=200)throw ApiError(c.responseCode,"Recording not available to this account")
            require(c.contentType?.startsWith("audio/")==true){"Invalid audio response"}
            val total=c.getHeaderField("X-Audio-Size")?.toLongOrNull()?:0L
            return c.inputStream.use{input->ByteArrayOutputStream().use{out->
                var size=0L;val buf=ByteArray(8192)
                while(true){val n=input.read(buf);if(n<0)break;size+=n;require(size<=Rules.MAX_AUDIO_BYTES){"Recording exceeds limit"};out.write(buf,0,n)}
                out.toByteArray() to total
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
