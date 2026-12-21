package com.priority.crm

import com.priority.crm.ui.validateField
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The Android form must accept exactly what the server's validEntry (app/workflows.mjs) accepts. */
class WorkflowValidationTest {
    private fun field(type:String,required:Boolean=false,options:List<String> = emptyList())=
        JSONObject().put("key","f1").put("label","Estimate").put("type",type).put("required",required).put("options",JSONArray(options))

    @Test fun amountAcceptsValidValues(){
        // Regression: a valid amount used to fall through `?.let{…null…} ?: error` and was always rejected.
        assertNull(validateField(field("Amount"),"4500"))
        assertNull(validateField(field("Amount"),"0"))
        assertNull(validateField(field("Amount"),"1999.50"))
        assertNull(validateField(field("Amount"),""))
    }
    @Test fun amountRejectsInvalidValues(){
        assertEquals("Check the amount",validateField(field("Amount"),"-1"))
        assertEquals("Check the amount",validateField(field("Amount"),"abc"))
        assertEquals("Check the amount",validateField(field("Amount"),"2e12"))
        assertEquals("Check the amount",validateField(field("Amount"),"NaN"))
    }
    @Test fun otherTypesMirrorServer(){
        assertEquals("Estimate is required",validateField(field("Text",required=true),""))
        assertNull(validateField(field("Number"),"-3.5"))
        assertEquals("Enter a number",validateField(field("Number"),"x"))
        assertNull(validateField(field("Date"),"2026-12-31"))
        assertEquals("Use YYYY-MM-DD",validateField(field("Date"),"2026-02-30"))
        assertNull(validateField(field("Choice",options=listOf("A","B")),"B"))
        assertEquals("Choose a listed option",validateField(field("Choice",options=listOf("A","B")),"C"))
        assertNull(validateField(field("Phone"),"+91 98765 01001"))
        assertEquals("Check the phone number",validateField(field("Phone"),"12"))
    }
}
