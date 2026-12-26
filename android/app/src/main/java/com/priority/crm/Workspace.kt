package com.priority.crm

import org.json.JSONObject

/**
 * The stages of the sales pipeline as the business configured them. The same rules as pipelineOf in
 * app/config-studio.mjs, so that the phone and the web count the same leads as won, lost and open.
 */
class Pipeline(private val stages:List<Pair<String,String>>) {
    val names=stages.map{it.first}
    val first=names.first()
    private val ends=stages.toMap()
    fun outcome(name:String)=ends[name]?:byName(name)?:"open"
    fun isWon(name:String)=outcome(name)=="won"
    fun isOpen(name:String)=outcome(name)=="open"
    /** The configured stages, then any stage a lead still has although the settings no longer list it. */
    fun columns(leads:List<JSONObject>)=(names+leads.map{it.optString("stage")}).filter{it.isNotBlank()}.distinct()
    /** 0 to 3 for open stages in order, 4 for won, 5 for lost, 6 for a stage that is no longer listed. */
    fun tone(name:String)=when{isWon(name)->4;outcome(name)=="lost"->5;name in ends->names.indexOf(name).coerceAtMost(3);else->6}
    companion object {
        private val won=Regex("(closed )?(won|enrolled|booked|completed|handed over|delivered|converted|sold)",RegexOption.IGNORE_CASE)
        private val lost=Regex("(.*\\b)?lost(\\b.*)?|dropped|cancell?ed|rejected|not interested",RegexOption.IGNORE_CASE)
        private fun byName(name:String)=when{won.matches(name)->"won";lost.matches(name)->"lost";else->null}
        fun outcomeOf(stage:JSONObject)=stage.optString("outcome").takeIf{it in setOf("open","won","lost")}
            ?:byName(stage.optString("name"))?:stage.optString("id").takeIf{it=="won"||it=="lost"}?:"open"
        fun from(config:JSONObject?):Pipeline {
            val arr=config?.optJSONArray("pipelines")?.optJSONObject(0)?.optJSONArray("stages")
            val saved=(0 until (arr?.length()?:0)).mapNotNull{arr?.optJSONObject(it)}.filter{it.optString("name").isNotBlank()}
            return Pipeline(if(saved.isEmpty())listOf("New","Contacted","Qualified","Proposal","Won","Lost").map{it to (byName(it)?:"open")} else saved.map{it.optString("name") to outcomeOf(it)})
        }
    }
}

/**
 * What a team member may do, complete: their own rules where they have them and their role's everywhere else.
 * The same rules as memberAccess in app/config-studio.mjs. The server decides; this only shows it to the owner.
 */
object MemberRights {
    val REVIEW=listOf("listen","transcript","aiReview","download")
    /** The roles every installation has and whose records they see, as SYSTEM_ROLES in app/config-studio.mjs. */
    val ROLES=linkedMapOf("Business Admin" to "all","Business Owner" to "all","Manager" to "all","Team Leader" to "team","Sales" to "own","Sales Executive" to "own","Telecaller" to "own","Social media" to "own","Accounts" to "all","Client" to "all")
    val ADMINS=setOf("Business Admin","Business Owner")
    /** Roles this person may give somebody. Only the Super Admin makes another admin. */
    fun choices(config:JSONObject?,owner:Boolean,now:String):List<String>{
        val saved=config?.optJSONArray("roles")?.let{a->(0 until a.length()).mapNotNull{a.optJSONObject(it)?.optString("name")}}?.filter{it.isNotBlank()}.orEmpty()
        return (ROLES.keys+saved).distinct().filter{it!="Owner"&&it!="Business Owner"&&(owner||it !in ADMINS)}.let{if(now.isBlank()||now in it)it else it+now}
    }
    private fun flags(module:String,allowed:Set<String>)=JSONObject().also{j->(Access.ACTIONS+if(module=="calls")REVIEW else emptyList()).forEach{a->j.put(a,a in allowed)}}
    private fun complete(module:String,given:JSONObject)=flags(module,given.keys().asSequence().filter{given.optBoolean(it)}.toSet())
    private fun builtIn(role:String,module:String):Set<String>{
        val all=(Access.ACTIONS+REVIEW).toSet();val work=setOf("create","read","edit");val read=setOf("read")
        return when(role){
            "Manager","Business Owner","Business Admin"->all
            "Social media"->if(module in setOf("tasks","inbox"))work else read
            "Accounts","Client"->if(module in setOf("leads","tasks"))read else emptySet()
            else->work
        }
    }
    fun of(member:JSONObject,config:JSONObject?):JSONObject {
        val role=member.optString("role");val own=member.optJSONObject("access")
        val roles=config?.optJSONArray("roles")
        val set=if(role=="Owner")null else (0 until (roles?.length()?:0)).mapNotNull{roles?.optJSONObject(it)}.firstOrNull{it.optString("name")==role}
        val modules=JSONObject()
        Access.MODULES.forEach{m->
            val given=own?.optJSONObject("modules")?.optJSONObject(m)
            val base=set?.optJSONObject("modules")?.optJSONObject(m)?.let{complete(m,it)}?:flags(m,builtIn(role,m))
            // Listening to and reading calls is granted by name, never by leaving calls out.
            if(m=="calls"&&own!=null&&given==null)REVIEW.forEach{base.put(it,false)}
            modules.put(m,if(given!=null)complete(m,given) else base)
        }
        val scope=own?.optString("scope")?.takeIf{it.isNotBlank()}?:set?.optString("scope")?.takeIf{it.isNotBlank()}?:ROLES[role]?:"own"
        return JSONObject().put("scope",scope).put("team",own?.optString("team").orEmpty()).put("modules",modules)
    }
}

/** Fields a stage asks for before a lead may enter it. The server has the same rule and decides. */
object StageRules {
    fun required(config:JSONObject?,stage:String):List<String>{
        val pipelines=config?.optJSONArray("pipelines")?:return emptyList()
        return (0 until pipelines.length()).asSequence().mapNotNull{pipelines.optJSONObject(it)?.optJSONArray("stages")}
            .flatMap{a->(0 until a.length()).asSequence().mapNotNull{a.optJSONObject(it)}}.firstOrNull{it.optString("name")==stage}
            ?.optJSONArray("requiredFields")?.let{a->(0 until a.length()).map{a.optString(it)}.filter{it.isNotBlank()}}.orEmpty()
    }
    /** A field may be one of the lead's own or a configured extra one; the extra one comes first, as on the server. */
    fun missing(config:JSONObject?,lead:JSONObject,stage:String):List<String> = required(config,stage).filter{k->
        val v=lead.optJSONObject("custom")?.opt(k)?.takeIf{it!=JSONObject.NULL}?:lead.opt(k)
        v==null||v==JSONObject.NULL||(v is org.json.JSONArray&&v.length()==0)||v.toString().isBlank()
    }
    /** The message for the employee, or null when the lead may move. */
    fun problem(config:JSONObject?,lead:JSONObject,stage:String):String?{
        val names=missing(config,lead,stage).ifEmpty{return null}
        val fields=config?.optJSONArray("leadFields")
        val labels=names.map{k->(0 until (fields?.length()?:0)).mapNotNull{fields?.optJSONObject(it)}.firstOrNull{it.optString("key")==k}?.optString("label")?.ifBlank{null}?:k}
        return "Fill in ${labels.joinToString(", ")} before moving this lead to $stage."
    }
}

/** What is known about an audio file on the phone. `savedAt` is when Android listed it. */
data class CallAudio(val name:String,val path:String,val savedAt:Long,val millis:Long)
/**
 * Decides which file, if any, is the recording of a call. A wrong match would put one customer's voice under another
 * customer, so whatever leaves a doubt matches nothing. The employee can still attach a recording by hand.
 */
object RecordingMatch {
    private val folder=Regex("call[ _-]?rec|phone[ _-]?rec|records?(ings?)?/calls?(/|$)",RegexOption.IGNORE_CASE)
    fun isCallRecording(name:String,path:String)=folder.containsMatchIn(path)||folder.containsMatchIn(name)
    /** Mobile numbers written in the file name. A date and time written as digits is not one. */
    private val mobile=Regex("(?<!\\d)(?:\\+?91|0)?([6-9]\\d{9})(?!\\d)")
    private fun numbers(name:String)=listOf(name,name.replace(Regex("(?<=\\d)[ -](?=\\d)"),"")).flatMap{n->mobile.findAll(n).map{it.groupValues[1]}}.toSet()
    private fun fits(call:HistoryCall,f:CallAudio):Boolean {
        if(call.duration<=0||f.millis<=0||!isCallRecording(f.name,f.path))return false
        val talk=call.duration*1000L
        // The call log counts the conversation only, so ringing and saving the file come on top.
        if(f.savedAt !in (call.date-5_000)..(call.date+talk+180_000))return false
        if(f.millis>talk+15_000)return false
        val named=numbers(f.name)
        if(named.isNotEmpty())return named.any{Rules.matchIndian(it,call.number)}
        // Nothing in the file says who was called, so its length has to be that of the call.
        return f.millis>=talk-15_000
    }
    private fun names(call:HistoryCall,f:CallAudio)=numbers(f.name).any{Rules.matchIndian(it,call.number)}
    /** Index of the recording in [files], or null. [calls] are all recent calls, also those of other customers. */
    fun pick(call:HistoryCall,files:List<CallAudio>,calls:List<HistoryCall>):Int? {
        val possible=files.indices.filter{fits(call,files[it])}
        val named=possible.filter{names(call,files[it])}
        val best=(named.ifEmpty{possible}).singleOrNull()?:return null
        return best.takeIf{calls.none{o->(o.date!=call.date||o.number!=call.number)&&fits(o,files[best])}}
    }
    sealed interface Verdict
    data class Sure(val index:Int):Verdict
    /** These may be it. [elsewhere] are those that fit another call just as well, perhaps a private one. */
    data class Unsure(val indices:List<Int>,val elsewhere:Set<Int>):Verdict
    object None:Verdict
    /** Like [pick], but says what an employee could decide by hand. A file that clearly belongs to another call is never offered. */
    fun judge(call:HistoryCall,files:List<CallAudio>,calls:List<HistoryCall>):Verdict {
        pick(call,files,calls)?.let{return Sure(it)}
        if(call.duration<=0)return None
        val others=calls.filter{it.date!=call.date||it.number!=call.number}
        val maybe=files.indices.filter{i->
            val f=files[i];val named=numbers(f.name)
            isCallRecording(f.name,f.path)&&f.millis>0&&f.savedAt in (call.date-5_000)..(call.date+call.duration*1000+900_000)&&
                (named.isEmpty()||names(call,f))&&(fits(call,f)||others.none{fits(it,f)})
        }.take(5)
        return if(maybe.isEmpty())None else Unsure(maybe,maybe.filter{i->others.any{fits(it,files[i])}}.toSet())
    }
}

/** Finds the entry of the phone's call list that belongs to a call the employee started from the CRM. */
object CallSessions {
    const val WAIT=30*60_000L
    data class Open(val id:String,val number:String,val started:Long)
    /**
     * The first outgoing call to that number after the dialer was opened. The time ends where the same customer was
     * dialled again, so two calls to one customer are never mixed up. [claimed] are entries that already have a call.
     */
    fun match(open:List<Open>,calls:List<HistoryCall>,claimed:Set<Long>):Map<String,HistoryCall> {
        val taken=claimed.toMutableSet();val out=mutableMapOf<String,HistoryCall>()
        val sorted=open.sortedBy{it.started}
        sorted.forEachIndexed{i,s->
            val next=sorted.drop(i+1).firstOrNull{Rules.matchIndian(it.number,s.number)}?.started
            val until=minOf(s.started+WAIT,next?.minus(5_000)?:Long.MAX_VALUE)
            calls.sortedBy{it.date}.firstOrNull{it.direction=="Outgoing"&&it.date !in taken&&it.date in (s.started-5_000)..until&&Rules.matchIndian(it.number,s.number)}
                ?.let{taken+=it.date;out[s.id]=it}
        }
        return out
    }
}
