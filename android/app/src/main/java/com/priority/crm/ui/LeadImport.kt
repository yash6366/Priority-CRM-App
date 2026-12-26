package com.priority.crm.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.priority.crm.CrmViewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

internal data class CsvLeadBatch(val rows:JSONArray,val duplicates:Int,val filename:String)

internal fun parseCsvRows(text:String):List<List<String>> {
    val rows=mutableListOf<List<String>>()
    val row=mutableListOf<String>()
    val field=StringBuilder()
    var quoted=false
    var i=0
    while(i<=text.length){
        val c=if(i==text.length)'\n' else text[i]
        if(c=='"'){
            if(quoted&&i+1<text.length&&text[i+1]=='"'){field.append('"');i++}else quoted=!quoted
        }else if(!quoted&&(c==','||c=='\n')){
            row.add(field.toString().trim());field.setLength(0)
            if(c=='\n'){if(row.any{it.isNotBlank()})rows.add(row.toList());row.clear()}
        }else if(c!='\r')field.append(c)
        i++
    }
    require(!quoted){"Close the quoted value in your CSV."}
    return rows
}

private fun parseCsvDate(raw:String):Long {
    if(raw.isBlank())return System.currentTimeMillis()
    val patterns=listOf("dd/MM/yyyy","dd-MM-yyyy","yyyy-MM-dd'T'HH:mm:ss.SSSX","yyyy-MM-dd'T'HH:mm:ssX","yyyy-MM-dd")
    val result=patterns.firstNotNullOfOrNull{pattern->runCatching{
        SimpleDateFormat(pattern,Locale.US).apply{isLenient=false;timeZone=TimeZone.getTimeZone("Asia/Kolkata")}.parse(raw)?.time
    }.getOrNull()}
    require(result!=null&&result in 1..System.currentTimeMillis()){"Check the enquiry date. Use DD/MM/YYYY or YYYY-MM-DD, up to today."}
    return result
}

internal fun parseLeadCsv(text:String,existing:List<JSONObject>,owner:String,filename:String,stage:String="New"):CsvLeadBatch {
    require(text.toByteArray(Charsets.UTF_8).size<=800_000){"Use a file under 800 KB."}
    val rows=parseCsvRows(text)
    require(rows.size>=2){"Use a CSV with column names and at least one contact."}
    require(rows.size<=201){"Import up to 200 leads at a time."}
    val headers=rows.first().map{it.lowercase(Locale.ROOT).filter(Char::isLetter)}
    require(headers.any{it in setOf("name","fullname","phone","phonenumber","mobile")}){"Include a Name or Phone column."}
    fun value(row:List<String>,vararg keys:String)=headers.indexOfFirst{it in keys}.takeIf{it>=0}?.let{row.getOrNull(it)}.orEmpty()
    fun normalized(phone:String)=phone.filter(Char::isDigit).let{if(it.length==10)"91$it" else it}
    val known=existing.map{normalized(it.optString("phone"))}.filter{it.isNotBlank()}.toMutableSet()
    var duplicates=0
    val leads=JSONArray()
    for(row in rows.drop(1)){
        val phone=value(row,"phone","phonenumber","mobile").replace(Regex("^'?(p:)?",RegexOption.IGNORE_CASE),"").trim()
        val phoneKey=normalized(phone)
        if(phoneKey.isNotBlank()&&!known.add(phoneKey)){duplicates++;continue}
        val channelInput=value(row,"channel","source").trim()
        val channel=listOf("WhatsApp","Instagram","Facebook","Other").firstOrNull{it.equals(channelInput,true)}
            ?:if(channelInput.isBlank()&&phone.isNotBlank())"WhatsApp" else "Other"
        val amount=value(row,"value").replace(Regex("[^\\d.]"),"").toDoubleOrNull()?:0.0
        leads.put(JSONObject()
            .put("id",UUID.randomUUID().toString()).put("kind","lead")
            .put("created",parseCsvDate(value(row,"created","date","createdtime","enquirydate")))
            .put("name",value(row,"name","fullname").ifBlank{phone}).put("phone",phone)
            .put("channel",channel).put("service",value(row,"service","requirement").ifBlank{"General enquiry"})
            .put("stage",stage).put("owner",owner).put("company",value(row,"company","business"))
            .put("email",value(row,"email")).put("city",value(row,"city")).put("tags",value(row,"tags"))
            .put("permission","Unknown").put("value",amount))
    }
    require(leads.length()>0){"No new leads to import. All rows were duplicates."}
    return CsvLeadBatch(leads,duplicates,filename.take(120).ifBlank{"csv-import"})
}

@Composable
fun LeadImportDialog(vm:CrmViewModel,onDismiss:()->Unit) {
    val ctx=LocalContext.current
    val data by vm.data.collectAsStateWithLifecycle()
    val access by vm.access.collectAsStateWithLifecycle()
    val online by vm.online.collectAsStateWithLifecycle()
    var preview by remember{mutableStateOf<CsvLeadBatch?>(null)}
    var error by remember{mutableStateOf("")}
    val picker=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){uri->
        if(uri!=null)vm.run{
            error="";preview=null
            try{
                val content=withContext(Dispatchers.IO){ctx.contentResolver.openInputStream(uri)?.bufferedReader()?.use{it.readText()}?:error("Could not read the CSV file.")}
                val filename=withContext(Dispatchers.IO){ctx.contentResolver.query(uri,arrayOf(android.provider.OpenableColumns.DISPLAY_NAME),null,null,null)?.use{if(it.moveToFirst())it.getString(0) else null}}?:"csv-import"
                preview=parseLeadCsv(content,data.leads,access.memberId,filename,data.pipeline.first)
            }catch(e:Exception){error=e.message?:"Could not read this CSV file."}
        }
    }
    val current=preview
    AlertDialog(
        onDismissRequest=onDismiss,
        title={Text("Import leads")},
        text={Column(Modifier.heightIn(max=360.dp).verticalScroll(rememberScrollState())){
            Text("Choose a CSV with Name, Phone, Company, Service, Channel, Email, City, Tags, Value and optional Date columns. Import up to 200 leads per file.")
            OutlinedButton(onClick={picker.launch(arrayOf("text/csv","text/plain","application/vnd.ms-excel"))},modifier=Modifier.fillMaxWidth().testTag("choose-lead-csv")){Text(if(current==null)"Choose CSV file" else "Choose another CSV")}
            if(current!=null)Text("${current.filename}: ${current.rows.length()} new lead(s); ${current.duplicates} duplicate phone number(s) skipped.")
            if(!online)Text("Connect to the internet to import leads.",color=androidx.compose.material3.MaterialTheme.colorScheme.error)
            if(error.isNotBlank())Text(error,color=androidx.compose.material3.MaterialTheme.colorScheme.error)
            Text("Imported leads start with unknown messaging permission. Verify consent individually.",style=androidx.compose.material3.MaterialTheme.typography.bodySmall)
        }},
        confirmButton={Button(enabled=current!=null&&online,onClick={val batch=current?:return@Button;vm.run{
            val result=withContext(Dispatchers.IO){vm.api().crm(JSONObject().put("op","batch").put("rows",batch.rows).put("filename",batch.filename))}
            val count=result.optJSONArray("saved")?.length()?:0
            onDismiss();vm.syncNow();vm.say("$count leads imported")
        }},modifier=Modifier.testTag("commit-lead-import")){Text(if(current==null)"Import" else "Import ${current.rows.length()} leads")}},
        dismissButton={TextButton(onClick=onDismiss){Text("Cancel")}}
    )
}
