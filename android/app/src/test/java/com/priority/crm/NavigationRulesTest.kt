package com.priority.crm

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

class NavigationRulesTest {
    @Test fun disabledOrUnreadableModulesDoNotAppearInTopLevelNavigation(){
        val config=JSONObject("""{"id":"priority_studio_config","kind":"studio_config","config":{"modules":{"leads":{"enabled":true},"inbox":{"enabled":true},"calls":{"enabled":false}}}}""")
        val data=CrmData(listOf(config))
        val access=Access(owner=false,memberId="staff",scope="own",team="",modules=mapOf(
            "leads" to ModuleAccess.NONE,
            "inbox" to ModuleAccess.FULL,
            "calls" to ModuleAccess.FULL,
        ))
        assertEquals(setOf("home","more","inbox"),NavigationRules.visibleTabRoutes(data,access))
    }
}
