package com.priority.crm
import org.junit.Assert.*
import org.junit.Test
class ReminderRulesTest {
    @Test fun onlyAssignedDueOpenTasksOnce(){
        val now=1_000_000L
        val tasks=listOf(DueTask("a","m1",now-1,false),DueTask("a","m1",now-1,false),DueTask("b","m2",now-1,false),DueTask("c","m1",now+1,false),DueTask("d","m1",now-1,true),DueTask("e","me",now-5,false))
        assertEquals(listOf("a"),ReminderRules.due(tasks,"m1",false,now).map{it.id})
        assertEquals(listOf("e"),ReminderRules.due(tasks,"owner-uid",true,now).map{it.id})
    }
}
