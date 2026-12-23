package com.priority.crm

import org.junit.Assert.*
import org.junit.Test

class WorkspaceBindingTest {
    private val one=Session("https://one.example","cookie","same@example.test","employee-1",1000)
    private val two=one.copy(origin="https://two.example")
    private val another=one.copy(identity="employee-2")

    @Test fun scopeIncludesOriginAndEmployee(){
        assertNotEquals(WorkspaceBinding.scope(one),WorkspaceBinding.scope(two))
        assertNotEquals(WorkspaceBinding.scope(one),WorkspaceBinding.scope(another))
        assertEquals(WorkspaceBinding.scope(one),WorkspaceBinding.scope(one.copy(cookie="rotated")))
    }
    @Test fun sameEmployeeOnAnotherInstallationRequiresCacheReset(){
        assertTrue(WorkspaceBinding.needsReset(one.identity,one.origin,true,two))
        assertTrue(WorkspaceBinding.needsReset(one.identity,one.origin,false,two))
        assertFalse(WorkspaceBinding.needsReset(one.identity,one.origin,true,one))
    }
    @Test fun unboundQueueCanOnlyBeAdoptedByItsVerifiedPriorSession(){
        val scope=WorkspaceBinding.scope(one)
        assertTrue(WorkspaceBinding.canAdoptUnscoped(one.identity,one.origin,scope,one))
        assertFalse(WorkspaceBinding.canAdoptUnscoped(one.identity,one.origin,scope,two))
        assertFalse(WorkspaceBinding.canAdoptUnscoped(one.identity,null,scope,one))
    }
}
