package com.priority.crm

import org.json.JSONObject

/**
 * Mirror of the server's resolved access (server/access.mjs). The server is the authority: it filters
 * records and rejects writes. The app uses this only to hide actions the employee cannot perform.
 */
data class ModuleAccess(val create:Boolean,val read:Boolean,val edit:Boolean,val delete:Boolean,val export:Boolean) {
    companion object {
        val FULL=ModuleAccess(true,true,true,true,true)
        val NONE=ModuleAccess(false,false,false,false,false)
        fun from(j:JSONObject?)=if(j==null)FULL else ModuleAccess(j.optBoolean("create",true),j.optBoolean("read",true),j.optBoolean("edit",true),j.optBoolean("delete",true),j.optBoolean("export",true))
    }
}
data class CallReviewAccess(val listen:Boolean=false,val transcript:Boolean=false,val aiReview:Boolean=false,val download:Boolean=false) {
    companion object { fun from(j:JSONObject?)=CallReviewAccess(j?.optBoolean("listen")?:false,j?.optBoolean("transcript")?:false,j?.optBoolean("aiReview")?:false,j?.optBoolean("download")?:false) }
}
data class Access(
    val owner:Boolean,
    val memberId:String,
    val scope:String,
    val team:String,
    val modules:Map<String,ModuleAccess>,
    val callReview:CallReviewAccess=CallReviewAccess(),
    val voice:Set<String> = emptySet(),
    /** May set up the open business: the Super Admin and its Business Admins. */
    val admin:Boolean=owner,
) {
    /** AI Voice permission. Servers without the module send none, which means no access. */
    fun canVoice(action:String)=action in voice
    fun module(name:String)=modules[name]?:ModuleAccess.FULL
    fun can(module:String,action:String):Boolean { val m=module(module); return when(action){"create"->m.create;"read"->m.read;"edit"->m.edit;"delete"->m.delete;"export"->m.export;else->false} }
    /** What the app calls a role. The web uses the same words. */
    fun roleLabel(role:String)=if(owner||role=="Owner")"Super Admin" else role.ifBlank{"Employee"}
    val scopeLabel get()=when(scope){"own"->"Own records";"team"->if(team.isBlank())"Team records" else "Team records · $team";else->"All business records"}
    companion object {
        val MODULES=listOf("leads","tasks","calls","inbox","workflows")
        val ACTIONS=listOf("create","read","edit","delete","export")
        fun moduleFor(kind:String)=when(kind){"lead","note"->"leads";"task"->"tasks";"call"->"calls";"msg","snippet"->"inbox";"workitem","workflow"->"workflows";else->""}
        /** Servers without the access model (older deployments) are treated as legacy full access. */
        fun from(user:JSONObject?,identity:String):Access {
            val owner=user?.optBoolean("owner")==true
            val access=user?.optJSONObject("access")
            val mods=access?.optJSONObject("modules")
            return Access(
                owner=owner,
                memberId=user?.optString("memberId")?.takeIf{it.isNotBlank()}?:(if(owner)"me" else identity),
                scope=access?.optString("scope","all")?:"all",
                team=access?.optString("team").orEmpty(),
                modules=MODULES.associateWith{ModuleAccess.from(mods?.optJSONObject(it))},
                callReview=CallReviewAccess.from(mods?.optJSONObject("calls")),
                admin=owner||user?.optBoolean("admin")==true,
                voice=access?.optJSONObject("voice")?.let{v->v.keys().asSequence().filter{v.optBoolean(it)}.toSet()}.orEmpty()
            )
        }
    }
}
