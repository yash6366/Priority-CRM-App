package com.priority.crm

import org.json.JSONObject

/** Three-way comparison of a queued offline edit against the server copy. Pure logic; unit tested. */
object Conflicts {
    enum class Change { UNCHANGED, LOCAL, SERVER, BOTH_SAME, CONFLICT }
    data class Field(val key:String,val base:Any?,val local:Any?,val server:Any?,val change:Change)
    enum class Pick { LOCAL, SERVER }

    /** Fields the app may edit per record kind; server-only fields are never re-sent. */
    fun editable(kind:String):List<String> = when(kind){
        "lead"->listOf("name","company","phone","email","city","service","channel","stage","value","owner","permission","archived","tags")
        "task"->listOf("title","due","done","lead","owner")
        "workitem"->listOf("board","title","contact","stage","due","amount","values","lead","owner","note","archived")
        "post"->listOf("channel","body","image","due")
        "note"->listOf("lead","body")
        "snippet"->listOf("title","body")
        "member"->listOf("name","email","role","enabled","access","work")
        else->emptyList()
    }
    fun same(a:Any?,b:Any?):Boolean {
        val x=if(a==JSONObject.NULL)null else a; val y=if(b==JSONObject.NULL)null else b
        if(x==null||y==null) return (x==null||x=="") && (y==null||y=="")
        if(x is Number && y is Number) return x.toDouble()==y.toDouble()
        if(x is JSONObject && y is JSONObject) return canonical(x)==canonical(y)
        return x.toString()==y.toString()
    }
    private fun canonical(o:JSONObject):String=o.keys().asSequence().sorted().joinToString(",","{","}"){k->val v=o.opt(k);k+"="+(if(v is JSONObject)canonical(v) else v?.toString())}
    private const val CUSTOM="custom."
    /** The configured extra fields of a lead are compared one by one, so that two people can fill in different ones. */
    private fun keys(kind:String,vararg rows:JSONObject?)=editable(kind)+if(kind!="lead")emptyList() else
        rows.flatMap{it?.optJSONObject("custom")?.keys()?.asSequence()?.toList().orEmpty()}.distinct().map{CUSTOM+it}
    private fun JSONObject.holds(k:String)=if(k.startsWith(CUSTOM))optJSONObject("custom")?.has(k.removePrefix(CUSTOM))==true else has(k)
    private fun JSONObject.value(k:String):Any?=if(k.startsWith(CUSTOM))optJSONObject("custom")?.opt(k.removePrefix(CUSTOM)) else opt(k)
    fun customKey(key:String)=key.takeIf{it.startsWith(CUSTOM)}?.removePrefix(CUSTOM)
    fun compare(kind:String,base:JSONObject?,local:JSONObject,server:JSONObject):List<Field> =
        keys(kind,local,server).filter{local.holds(it)||server.holds(it)}.map{k->
            val b=base?.value(k);val s=server.value(k)
            // A field that is not in the queued change was not touched by the employee.
            val l=if(local.holds(k))local.value(k) else if(base!=null)b else s
            // Without a base copy (items queued by app 1.0) nobody can tell who changed what: ask.
            val localChanged=base==null || !same(b,l)
            val serverChanged=base==null || !same(b,s)
            val change=when{
                same(l,s) && (localChanged||serverChanged)->Change.BOTH_SAME
                same(l,s)->Change.UNCHANGED
                localChanged && serverChanged->Change.CONFLICT
                localChanged->Change.LOCAL
                serverChanged->Change.SERVER
                else->Change.UNCHANGED
            }
            Field(k,b,l,s,change)
        }
    /** Fields where both sides changed to different values and the employee must choose. */
    fun unresolved(fields:List<Field>,picks:Map<String,Pick>)=fields.filter{it.change==Change.CONFLICT && it.key !in picks}

    /**
     * Builds the payload to resend: the current server copy (with its revision), plus the employee's own
     * changes, plus explicit picks for true conflicts. Server-side changes to other fields are preserved.
     */
    fun reapply(kind:String,base:JSONObject?,local:JSONObject,server:JSONObject,picks:Map<String,Pick>):JSONObject {
        val fields=compare(kind,base,local,server)
        require(unresolved(fields,picks).isEmpty()){"Choose a value for every conflicting field"}
        val out=JSONObject().put("id",server.getString("id")).put("kind",kind).put("rev",server.getInt("rev"))
        for(k in editable(kind)) if(server.has(k)) out.put(k,server.get(k))
        val custom=JSONObject(server.optJSONObject("custom")?.toString()?:"{}")
        for(f in fields){
            val useLocal=when(f.change){
                Change.LOCAL->true
                Change.CONFLICT->picks[f.key]==Pick.LOCAL
                else->false
            }
            if(useLocal) (if(customKey(f.key)!=null)custom else out).put(customKey(f.key)?:f.key,f.local?:JSONObject.NULL)
        }
        if(kind=="lead"&&custom.length()>0)out.put("custom",custom)
        return out
    }
}

/** Outbox coalescing: one pending entry per record, keeping the revision and base of the first edit. */
object Outbox {
    fun coalesce(existing:JSONObject,next:JSONObject):JSONObject {
        val merged=JSONObject(existing.toString())
        next.keys().forEach{k->if(k!="rev")merged.put(k,next.get(k))}
        if(existing.has("rev"))merged.put("rev",existing.get("rev")) else merged.remove("rev")
        return merged
    }
    /** After an earlier queued save of the same record succeeded, later entries move to the new revision. */
    fun rebase(data:JSONObject,fromRev:Int,toRev:Int):JSONObject? =
        if(data.optInt("rev")==fromRev) JSONObject(data.toString()).put("rev",toRev) else null
    /** Re-applies queued edits on top of fresh server rows so the cache keeps showing local changes. */
    fun overlay(server:JSONObject?,data:JSONObject):JSONObject {
        val o=JSONObject(server?.toString()?:"{}")
        data.keys().forEach{k->if(k!="rev" || server==null)o.put(k,data.get(k))}
        return o.put("pendingSync",true)
    }
    /** What the phone learned about a call after it began. Later knowledge replaces earlier, part by part. */
    fun joinCall(first:JSONObject,next:JSONObject):JSONObject {
        val out=JSONObject(first.toString())
        next.keys().forEach{k->
            val a=out.optJSONObject(k);val b=next.optJSONObject(k)
            if(k=="session"&&a!=null&&b!=null)b.keys().forEach{a.put(it,b.get(it))} else out.put(k,next.get(k))
        }
        return out
    }
    /** Shows such a change on the phone at once. Once the CRM holds a recording, only the server says how far it is. */
    fun overlayCall(record:JSONObject,patch:JSONObject):JSONObject {
        val p=JSONObject(patch.toString());val known=record.optJSONObject("recording")?.optString("state").orEmpty()
        if(known.isNotEmpty()&&known !in RecordingState.PHONE)p.remove("recording")
        val out=joinCall(record,p);patch.optJSONObject("session")?.optLong("startedAt")?.takeIf{it>0}?.let{out.put("created",it)}
        return out.put("pendingSync",true)
    }
}
