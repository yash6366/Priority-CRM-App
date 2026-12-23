package com.priority.crm

/** Pure policy for top-level Android navigation; server authorization remains authoritative. */
object NavigationRules {
    fun visibleTabRoutes(data:CrmData,access:Access):Set<String> = buildSet {
        add("home");add("more")
        if(data.isModuleEnabled("leads")&&access.can("leads","read"))add("leads")
        if(data.isModuleEnabled("inbox")&&access.can("inbox","read"))add("inbox")
        if(data.isModuleEnabled("calls")&&access.can("calls","read"))add("calls")
    }
}
