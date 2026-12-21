package com.priority.crm
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class OfflineSyncTest {
    private val base=JSONObject("""{"id":"l1","kind":"lead","rev":3,"name":"Asha","phone":"9876500001","stage":"New","owner":"me","value":0,"city":"Pune","tags":""}""")

    @Test fun consecutiveOfflineEditsCoalesceAndKeepFirstRevision(){
        val first=JSONObject(base.toString()).put("stage","Contacted")
        val second=JSONObject(base.toString()).put("stage","Qualified").put("city","Mumbai").put("rev",99)
        val merged=Outbox.coalesce(first,second)
        assertEquals("Qualified",merged.getString("stage"))
        assertEquals("Mumbai",merged.getString("city"))
        assertEquals("base revision of the first edit is kept",3,merged.getInt("rev"))
    }
    @Test fun createsStayRevisionless(){
        val a=JSONObject("""{"id":"n","kind":"task","title":"x"}""");val b=JSONObject("""{"id":"n","kind":"task","title":"y","rev":4}""")
        assertFalse(Outbox.coalesce(a,b).has("rev"))
    }
    @Test fun laterEntriesRebaseAfterEarlierSaveSucceeds(){
        val q=JSONObject(base.toString()).put("stage","Won")
        assertEquals(4,Outbox.rebase(q,3,4)!!.getInt("rev"))
        assertNull("entries based on another revision are left for conflict review",Outbox.rebase(q,2,4))
    }
    @Test fun overlayShowsLocalEditOnServerRowWithServerRevision(){
        val server=JSONObject(base.toString()).put("rev",5).put("company","Server Co")
        val o=Outbox.overlay(server,JSONObject(base.toString()).put("stage","Lost"))
        assertEquals("Lost",o.getString("stage"));assertEquals(5,o.getInt("rev"));assertEquals("Server Co",o.getString("company"));assertTrue(o.getBoolean("pendingSync"))
        assertTrue(Outbox.overlay(null,JSONObject("""{"id":"x","kind":"task"}""")).getBoolean("pendingSync"))
    }
    @Test fun compareClassifiesLocalServerAndConflictingFields(){
        val local=JSONObject(base.toString()).put("stage","Qualified").put("city","Mumbai").put("tags","vip")
        val server=JSONObject(base.toString()).put("rev",4).put("stage","Lost").put("name","Asha K").put("tags","vip")
        val f=Conflicts.compare("lead",base,local,server).associateBy{it.key}
        assertEquals(Conflicts.Change.CONFLICT,f["stage"]!!.change)
        assertEquals(Conflicts.Change.LOCAL,f["city"]!!.change)
        assertEquals(Conflicts.Change.SERVER,f["name"]!!.change)
        assertEquals(Conflicts.Change.BOTH_SAME,f["tags"]!!.change)
        assertEquals(Conflicts.Change.UNCHANGED,f["owner"]!!.change)
    }
    @Test fun reapplyKeepsServerChangesAndRequiresChoices(){
        val local=JSONObject(base.toString()).put("stage","Qualified").put("city","Mumbai")
        val server=JSONObject(base.toString()).put("rev",4).put("stage","Lost").put("name","Asha K").put("remote","x").put("normalized","9876500001")
        assertThrows(IllegalArgumentException::class.java){Conflicts.reapply("lead",base,local,server,emptyMap())}
        val mine=Conflicts.reapply("lead",base,local,server,mapOf("stage" to Conflicts.Pick.LOCAL))
        assertEquals(4,mine.getInt("rev"));assertEquals("Qualified",mine.getString("stage"));assertEquals("Mumbai",mine.getString("city"));assertEquals("Asha K",mine.getString("name"))
        assertFalse("server-only fields are never re-sent",mine.has("remote")||mine.has("normalized"))
        assertEquals("Lost",Conflicts.reapply("lead",base,local,server,mapOf("stage" to Conflicts.Pick.SERVER)).getString("stage"))
    }
    @Test fun missingBaseTreatsEveryDifferenceAsAConflict(){
        val local=JSONObject(base.toString()).put("stage","Won");val server=JSONObject(base.toString()).put("rev",4)
        assertEquals(Conflicts.Change.CONFLICT,Conflicts.compare("lead",null,local,server).first{it.key=="stage"}.change)
    }
    @Test fun numbersAndNestedObjectsCompareByValue(){
        assertTrue(Conflicts.same(1,1.0));assertTrue(Conflicts.same("",null));assertTrue(Conflicts.same(JSONObject.NULL,null))
        assertTrue(Conflicts.same(JSONObject("""{"a":"1","b":"2"}"""),JSONObject("""{"b":"2","a":"1"}""")))
        assertFalse(Conflicts.same(JSONObject("""{"a":"1"}"""),JSONObject("""{"a":"2"}""")))
    }
}
