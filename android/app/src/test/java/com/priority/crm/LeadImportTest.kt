package com.priority.crm

import com.priority.crm.ui.parseCsvRows
import com.priority.crm.ui.parseLeadCsv
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class LeadImportTest {
    @Test fun quotedValuesAndDuplicatePhonesMatchWebImportRules(){
        val batch=parseLeadCsv(
            "Name,Phone,Company,Service,Channel,Date\n\"Rao, Ananya\",9876500001,\"Acme, India\",Design,instagram,24/12/2026\nOther,+91 9876500001,Acme,Design,Other,24/12/2026",
            emptyList(),"member-7","leads.csv",
        )
        val lead=batch.rows.getJSONObject(0)
        assertEquals(1,batch.rows.length())
        assertEquals(1,batch.duplicates)
        assertEquals("Rao, Ananya",lead.getString("name"))
        assertEquals("Acme, India",lead.getString("company"))
        assertEquals("Instagram",lead.getString("channel"))
        assertEquals("member-7",lead.getString("owner"))
        assertEquals("Unknown",lead.getString("permission"))
    }

    @Test fun existingTenDigitPhoneMatchesIndiaPrefixedCsvNumber(){
        val existing=listOf(JSONObject().put("phone","9876500001"))
        assertThrows(IllegalArgumentException::class.java){
            parseLeadCsv("Name,Phone\nAsha,+91 9876500001",existing,"me","leads.csv")
        }
    }

    @Test fun malformedQuotesAndOversizeImportsAreRejected(){
        assertThrows(IllegalArgumentException::class.java){parseCsvRows("Name,Phone\n\"Asha,123")}
        assertThrows(IllegalArgumentException::class.java){parseLeadCsv("Name,Phone\nAsha,"+"1".repeat(800_001),emptyList(),"me","leads.csv")}
    }
}
