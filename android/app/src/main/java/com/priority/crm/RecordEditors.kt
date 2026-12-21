package com.priority.crm

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

@Composable
fun LeadEditor(record:JSONObject, defaultOwner:String,onSave:(JSONObject)->Unit,onClose:()->Unit){
    var name by remember{mutableStateOf(record.optString("name"))}
    var phone by remember{mutableStateOf(record.optString("phone"))}
    var company by remember{mutableStateOf(record.optString("company"))}
    var email by remember{mutableStateOf(record.optString("email"))}
    var city by remember{mutableStateOf(record.optString("city"))}
    var service by remember{mutableStateOf(record.optString("service","General enquiry"))}
    var value by remember{mutableStateOf(record.optString("value","0"))}
    var channel by remember{mutableStateOf(record.optString("channel","Other"))}
    var permission by remember{mutableStateOf(record.optString("permission","Unknown"))}
    var error by remember{mutableStateOf("")}
    var archive by remember{mutableStateOf(record.optBoolean("archived"))}
    var confirmOptIn by remember{mutableStateOf(false)}
    AlertDialog(onDismissRequest=onClose,title={Text(if(record.has("id"))"Edit customer / lead" else "New customer / lead")},text={
        Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(6.dp)){
            OutlinedTextField(name,{name=it},label={Text("Name")})
            OutlinedTextField(phone,{phone=it},label={Text("Phone")},enabled=!record.has("remote")||channel!="WhatsApp")
            OutlinedTextField(company,{company=it},label={Text("Company")})
            OutlinedTextField(email,{email=it},label={Text("Email")})
            OutlinedTextField(city,{city=it},label={Text("City")})
            OutlinedTextField(service,{service=it},label={Text("Service")})
            OutlinedTextField(value,{value=it},label={Text("Value")})
            Text("Channel")
            Row(Modifier.horizontalScroll(rememberScrollState())){listOf("Other","WhatsApp","Facebook","Instagram").forEach{c->FilterChip(selected=channel==c,onClick={channel=c},enabled=!record.has("remote"),label={Text(c)})}}
            Text("Contact permission")
            Row(Modifier.horizontalScroll(rememberScrollState())){listOf("Unknown","Opted in","Opted out").forEach{c->FilterChip(selected=permission==c,onClick={permission=c;confirmOptIn=false},label={Text(c)})}}
            if(permission=="Opted in"&&record.optString("permission")!="Opted in")Row{Checkbox(confirmOptIn,{confirmOptIn=it});Text("Customer explicitly agreed to receive messages.",Modifier.padding(top=8.dp))}
            Row{Checkbox(archive,{archive=it});Text("Archived",Modifier.padding(top=8.dp))}
            if(error.isNotEmpty())Text(error,color=MaterialTheme.colorScheme.error)
        }
    },confirmButton={Button(enabled=name.isNotBlank()&&service.isNotBlank()&&(permission!="Opted in"||record.optString("permission")=="Opted in"||confirmOptIn),onClick={
        try{
            val data=JSONObject().put("kind","lead").put("id",record.optString("id").ifBlank{UUID.randomUUID().toString()})
            if(record.has("rev"))data.put("rev",record.getInt("rev"))
            val n=if(phone.isBlank())"" else Rules.phone(phone)
            val amount=value.toDoubleOrNull()?:throw IllegalArgumentException("Check value")
            require(amount.isFinite()&&amount in 0.0..1e9){"Check value"}
            data.put("name",name.trim()).put("phone",n).put("company",company.trim()).put("email",email.trim()).put("city",city.trim()).put("service",service.trim()).put("value",amount).put("channel",channel).put("permission",permission).put("archived",archive).put("owner",record.optString("owner",defaultOwner)).put("stage",record.optString("stage","New")).put("tags",record.optString("tags"))
            onSave(data);onClose()
        }catch(e:Exception){error=e.message?:"Check customer details"}
    }){Text("Save")}},dismissButton={TextButton(onClick=onClose){Text("Cancel")}})
}
@Composable
fun WorkflowEditor(board:JSONObject,entry:JSONObject?,defaultOwner:String, onSave:(JSONObject)->Unit,onClose:()->Unit){
    val cfg=board.optJSONObject("config")?:return
    val stages=cfg.optJSONArray("stages")?:JSONArray()
    val fields=cfg.optJSONArray("fields")?:JSONArray()
    var title by remember{mutableStateOf(entry?.optString("title").orEmpty())}
    var contact by remember{mutableStateOf(entry?.optString("contact").orEmpty())}
    var stage by remember{mutableStateOf(entry?.optString("stage")?:stages.optString(0))}
    var amount by remember{mutableStateOf(entry?.optString("amount")?:"0")}
    var note by remember{mutableStateOf(entry?.optString("note").orEmpty())}
    var error by remember{mutableStateOf("")}
    val values=remember{mutableStateMapOf<String,String>().apply{for(i in 0 until fields.length()){val k=fields.getJSONObject(i).getString("key");put(k,entry?.optJSONObject("values")?.optString(k).orEmpty())}}}
    AlertDialog(onDismissRequest=onClose,title={Text(cfg.optString("record","Record"))},text={
        Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(6.dp)){
            OutlinedTextField(title,{title=it},label={Text("Title")})
            OutlinedTextField(contact,{contact=it},label={Text(cfg.optString("party","Contact"))})
            Row(Modifier.horizontalScroll(rememberScrollState())){for(i in 0 until stages.length()){val st=stages.getString(i);FilterChip(selected=stage==st,onClick={stage=st},label={Text(st)})}}
            if(cfg.optBoolean("trackValue"))OutlinedTextField(amount,{amount=it},label={Text("Amount")})
            for(i in 0 until fields.length()){
                val f=fields.getJSONObject(i);val k=f.getString("key");val label=f.optString("label")+(if(f.optBoolean("required"))" *" else "")
                if(f.optString("type")=="Choice"){
                    Text(label)
                    val opts=f.optJSONArray("options")?:JSONArray()
                    Row(Modifier.horizontalScroll(rememberScrollState())){for(j in 0 until opts.length()){val opt=opts.getString(j);FilterChip(selected=values[k]==opt,onClick={values[k]=opt},label={Text(opt)})}}
                }else OutlinedTextField(values[k].orEmpty(),{values[k]=it},label={Text(label+(if(f.optString("type")=="Date")" (YYYY-MM-DD)" else ""))})
            }
            OutlinedTextField(note,{note=it},label={Text("Notes")})
            if(error.isNotEmpty())Text(error,color=MaterialTheme.colorScheme.error)
        }
    },confirmButton={Button(enabled=title.isNotBlank()&&stage.isNotBlank(),onClick={
        try {
            for(i in 0 until fields.length()){val f=fields.getJSONObject(i);require(!f.optBoolean("required")||!values[f.getString("key")].isNullOrBlank()){f.optString("label")+" is required"}}
            val price=if(cfg.optBoolean("trackValue"))amount.toDoubleOrNull()?:throw IllegalArgumentException("Invalid amount") else 0.0
            require(price.isFinite()&&price>=0){"Invalid amount"}
            val data=JSONObject().put("kind","workitem").put("id",entry?.optString("id")?:UUID.randomUUID().toString()).put("board",board.getString("id")).put("title",title.trim()).put("contact",contact.trim()).put("stage",stage).put("due",entry?.opt("due")?:JSONObject.NULL).put("amount",price).put("note",note).put("lead",entry?.optString("lead").orEmpty()).put("owner",entry?.optString("owner")?:defaultOwner).put("archived",entry?.optBoolean("archived")?:false)
            if(entry?.has("rev")==true)data.put("rev",entry.getInt("rev"))
            val json=JSONObject();values.forEach{(k,v)->json.put(k,v)};data.put("values",json)
            onSave(data);onClose()
        }catch(e:Exception){error=e.message?:"Check record"}
    }){Text("Save offline")}},dismissButton={TextButton(onClick=onClose){Text("Cancel")}})
}
