package com.priority.crm
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class AccessTest {
    @Test fun olderServersWithoutAccessModelMeanFullAccess(){
        val a=Access.from(JSONObject("""{"owner":false,"role":"Sales"}"""),"member-1")
        assertEquals("member-1",a.memberId);assertEquals("all",a.scope)
        Access.MODULES.forEach{m->Access.ACTIONS.forEach{x->assertTrue("$m $x",a.can(m,x))}}
    }
    @Test fun ownerUsesMeAsAssignee(){assertEquals("me",Access.from(JSONObject("""{"owner":true}"""),"uid").memberId)}
    @Test fun resolvedServerPermissionsAreMirrored(){
        val a=Access.from(JSONObject("""{"owner":false,"memberId":"m2","access":{"scope":"own","team":"","modules":{"leads":{"create":true,"read":true,"edit":false,"delete":false,"export":false}}}}"""),"m2")
        assertEquals("own",a.scope);assertEquals("Own records",a.scopeLabel)
        assertTrue(a.can("leads","read"));assertFalse(a.can("leads","edit"));assertFalse(a.can("leads","export"))
        assertTrue("unspecified modules default to allowed; server is authoritative",a.can("tasks","delete"))
    }
    @Test fun moduleMapping(){
        assertEquals("leads",Access.moduleFor("note"));assertEquals("inbox",Access.moduleFor("msg"));assertEquals("workflows",Access.moduleFor("workitem"));assertEquals("",Access.moduleFor("profile"))
    }
}
