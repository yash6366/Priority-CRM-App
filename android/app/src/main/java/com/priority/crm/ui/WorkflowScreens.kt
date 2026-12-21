package com.priority.crm.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.priority.crm.CrmViewModel
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.*

@Composable
fun WorkflowsScreen(vm:CrmViewModel,nav:NavHostController){
    val data by vm.data.collectAsStateWithLifecycle()
    ScreenFrame(vm,nav,"Workflows",subtitle="${data.workflows.size} installed",back=true){
        if(data.workflows.isEmpty())EmptyState(Icons.Filled.AccountTree,"No workflows","The owner installs workflows in CRM Studio on the web.")
        else LazyColumn(contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            items(data.workflows,key={it.optString("id")}){w->
                val cfg=w.optJSONObject("config")?:JSONObject()
                val entries=data.workitems.filter{it.optString("board")==w.optString("id")&&!it.optBoolean("archived")}
                val stages=cfg.optJSONArray("stages")?:JSONArray()
                CrmCard(onClick={nav.navigate(Routes.board(w.optString("id")))}){
                    Text(cfg.optString("name","Workflow"),style=MaterialTheme.typography.titleMedium)
                    Text("${entries.size} active ${cfg.optString("record","record").lowercase()}(s)",color=Brand.Sub,style=MaterialTheme.typography.bodySmall)
                    Row(Modifier.padding(top=6.dp),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                        (0 until stages.length()).take(4).forEach{i->val s=stages.getString(i);Pill("$s · ${entries.count{it.optString("stage")==s}}",Brand.Slate,Brand.SlateBg)}
                    }
                }
            }
        }
    }
}

@Composable
fun BoardScreen(vm:CrmViewModel,nav:NavHostController,id:String){
    val data by vm.data.collectAsStateWithLifecycle()
    val access by vm.access.collectAsStateWithLifecycle()
    val board=data.byId[id]
    val cfg=board?.optJSONObject("config")?:JSONObject()
    val stages=cfg.optJSONArray("stages")?:JSONArray()
    var stage by rememberSaveable{mutableStateOf("All")}
    var query by rememberSaveable{mutableStateOf("")}
    var mine by rememberSaveable{mutableStateOf(false)}
    val list=data.workitems.filter{it.optString("board")==id&&!it.optBoolean("archived")&&(stage=="All"||it.optString("stage")==stage)&&(!mine||it.optString("owner")==access.memberId)&&
        (query.isBlank()||(it.optString("title")+it.optString("contact")).contains(query,true))}.sortedByDescending{it.optLong("updated").takeIf{u->u>0}?:it.optLong("created")}
    ScreenFrame(vm,nav,cfg.optString("name","Workflow"),back=true,
        fab={if(board!=null&&access.can("workflows","create"))ExtendedFloatingActionButton(onClick={nav.navigate(Routes.entry(id))},icon={Icon(Icons.Filled.Add,null)},text={Text("New "+cfg.optString("record","record").lowercase())},containerColor=Brand.Green,contentColor=Color.White)}){
        if(board==null){EmptyState(Icons.Filled.AccountTree,"Workflow not available","It may have been removed.");return@ScreenFrame}
        Column(Modifier.padding(horizontal=16.dp,vertical=8.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            SearchField(query,{query=it},"Search "+cfg.optString("record","records").lowercase())
            FilterRow(listOf("All" to "All")+(0 until stages.length()).map{stages.getString(it).let{s->s to s}},stage,{stage=it})
            FilterRow(listOf(false to "Everyone's",true to "Assigned to me"),mine,{mine=it})
        }
        if(list.isEmpty())EmptyState(Icons.Filled.Inbox,"No records","Create one with the button below.")
        else LazyColumn(contentPadding=PaddingValues(start=16.dp,end=16.dp,bottom=96.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            items(list,key={it.optString("id")}){e->
                ListRow(e.optString("title"),listOf(e.optString("contact"),data.ownerLabel(e.optString("owner"))).filter{it.isNotBlank()}.joinToString(" · "),
                    meta=(if(e.optLong("due")>0)"Due "+when_(e.optLong("due")) else "")+(if(e.optBoolean("pendingSync"))" · waiting to sync" else ""),
                    trailing={Pill(e.optString("stage"),Brand.Slate,Brand.SlateBg)}){nav.navigate(Routes.entry(id,e.optString("id")))}
            }
        }
    }
}

private val ISO=SimpleDateFormat("yyyy-MM-dd",Locale.US).apply{isLenient=false}
/** Client-side mirror of app/workflows.mjs validEntry so errors appear before queueing. */
fun validateField(f:JSONObject,v:String):String?{
    val label=f.optString("label")
    if(v.isBlank())return if(f.optBoolean("required"))"$label is required" else null
    return when(f.optString("type")){
        "Date"->if(Regex("\\d{4}-\\d\\d-\\d\\d").matches(v)&&try{ISO.format(ISO.parse(v)!!)==v}catch(_:Exception){false})null else "Use YYYY-MM-DD"
        "Choice"->{val o=f.optJSONArray("options")?:JSONArray();if((0 until o.length()).any{o.getString(it)==v})null else "Choose a listed option"}
        "Phone"->if(Regex("[+\\d ()-]{7,24}").matches(v)&&v.filter(Char::isDigit).length in 7..15)null else "Check the phone number"
        "Amount"->if(v.toDoubleOrNull()?.let{it.isFinite()&&it>=0&&it<=1e12}==true)null else "Check the amount"
        "Number"->if(v.toDoubleOrNull()?.isFinite()==true)null else "Enter a number"
        "Notes"->if(v.length>2400)"Too long" else null
        else->if(v.length>250)"Too long" else null
    }
}

@Composable
fun EntryEditScreen(vm:CrmViewModel,nav:NavHostController,boardId:String,id:String?){
    val data by vm.data.collectAsStateWithLifecycle()
    val access by vm.access.collectAsStateWithLifecycle()
    val board=data.byId[boardId]
    val cfg=board?.optJSONObject("config")
    val entry=id?.let{data.byId[it]}
    val creating=entry==null
    val key=(id?:"new")+(entry?.optInt("rev")?:0)
    val stages=cfg?.optJSONArray("stages")?:JSONArray()
    val fields=cfg?.optJSONArray("fields")?:JSONArray()
    var title by remember(key){mutableStateOf(entry?.optString("title").orEmpty())}
    var contact by remember(key){mutableStateOf(entry?.optString("contact").orEmpty())}
    var stage by remember(key){mutableStateOf(entry?.optString("stage")?:stages.optString(0))}
    var amount by remember(key){mutableStateOf(entry?.optDouble("amount",0.0)?.takeIf{it>0}?.toString().orEmpty())}
    var note by remember(key){mutableStateOf(entry?.optString("note").orEmpty())}
    var due by remember(key){mutableStateOf(entry?.optLong("due")?.takeIf{it>0})}
    var owner by remember(key){mutableStateOf(entry?.optString("owner")?:(if(access.owner)"me" else access.memberId))}
    var lead by remember(key){mutableStateOf(entry?.optString("lead").orEmpty())}
    var archived by remember(key){mutableStateOf(entry?.optBoolean("archived")==true)}
    var pickLead by remember{mutableStateOf(false)}
    var showErrors by remember(key){mutableStateOf(false)}
    val values=remember(key){mutableStateMapOf<String,String>().apply{for(i in 0 until fields.length()){val k=fields.getJSONObject(i).getString("key");put(k,entry?.optJSONObject("values")?.optString(k).orEmpty())}}}
    val canEdit=if(creating)access.can("workflows","create") else access.can("workflows","edit")
    ScreenFrame(vm,nav,if(creating)"New "+(cfg?.optString("record")?:"record").lowercase() else entry!!.optString("title"),subtitle=cfg?.optString("name"),back=true){
        if(cfg==null){EmptyState(Icons.Filled.AccountTree,"Workflow not available","It may have been removed.");return@ScreenFrame}
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp).widthIn(max=640.dp).testTag("workflow-form"),verticalArrangement=Arrangement.spacedBy(8.dp)){
            FormSection("Details"){
                Field(title,{title=it.take(200)},"Title *",enabled=canEdit,error=if(showErrors&&title.isBlank())"Title is required" else null)
                Field(contact,{contact=it.take(200)},cfg.optString("party","Contact"),enabled=canEdit)
                Text("Stage",style=MaterialTheme.typography.labelMedium,color=Brand.Sub)
                FilterRow((0 until stages.length()).map{stages.getString(it).let{s->s to s}},stage,{if(canEdit)stage=it})
                if(cfg.optBoolean("trackValue"))Field(amount,{amount=it.filter{c->c.isDigit()||c=='.'}},"Amount",number=true,enabled=canEdit)
                DateTimeField("Follow-up",due,{due=it},allowClear=true)
            }
            if(fields.length()>0)FormSection("Fields"){
                for(i in 0 until fields.length()){
                    val f=fields.getJSONObject(i);val k=f.getString("key");val label=f.optString("label")+if(f.optBoolean("required"))" *" else ""
                    val err=if(showErrors)validateField(f,values[k].orEmpty()) else null
                    when(f.optString("type")){
                        "Choice"->{
                            Text(label,style=MaterialTheme.typography.labelMedium,color=if(err!=null)Brand.Danger else Brand.Sub)
                            val o=f.optJSONArray("options")?:JSONArray()
                            FilterRow(listOf("" to "None")+(0 until o.length()).map{o.getString(it).let{s->s to s}},values[k].orEmpty(),{if(canEdit)values[k]=it})
                            if(err!=null)Text(err,color=Brand.Danger,style=MaterialTheme.typography.bodySmall)
                        }
                        "Date"->{
                            val ms=values[k]?.takeIf{it.isNotBlank()}?.let{try{ISO.parse(it)?.time}catch(_:Exception){null}}
                            DateTimeField(label,ms,{values[k]=it?.let{t->ISO.format(Date(t))}.orEmpty()},allowClear=true,withTime=false)
                            if(err!=null)Text(err,color=Brand.Danger,style=MaterialTheme.typography.bodySmall)
                        }
                        "Notes"->Field(values[k].orEmpty(),{values[k]=it.take(2400)},label,lines=3,enabled=canEdit,error=err)
                        "Number","Amount"->Field(values[k].orEmpty(),{values[k]=it},label,number=true,enabled=canEdit,error=err)
                        "Phone"->Field(values[k].orEmpty(),{values[k]=it},label,phone=true,enabled=canEdit,error=err)
                        else->Field(values[k].orEmpty(),{values[k]=it.take(250)},label,enabled=canEdit,error=err)
                    }
                }
            }
            FormSection("Assignment"){
                OwnerPicker(if(creating&&access.scope=="own")data.owners.filter{it.first==owner} else data.owners,owner,{owner=it},enabled=canEdit)
                OutlinedButton(onClick={pickLead=true},enabled=canEdit,modifier=Modifier.fillMaxWidth()){Text(data.leadName(lead)?.let{"Customer: $it"}?:"Link a customer")}
                Field(note,{note=it.take(2500)},"Notes",lines=3,enabled=canEdit)
                if(!creating)CheckRow(archived,{archived=it},"Archived",enabled=canEdit&&access.can("workflows","delete"))
            }
            Button(enabled=canEdit,modifier=Modifier.fillMaxWidth().height(48.dp).testTag("entry-save"),onClick={
                showErrors=true
                val fieldErrors=(0 until fields.length()).mapNotNull{validateField(fields.getJSONObject(it),values[fields.getJSONObject(it).getString("key")].orEmpty())}
                val price=if(cfg.optBoolean("trackValue"))(if(amount.isBlank())0.0 else amount.toDoubleOrNull()) else 0.0
                when{
                    title.isBlank()->vm.say("Enter a title")
                    fieldErrors.isNotEmpty()->vm.say(fieldErrors.first())
                    price==null||price<0||price>1e12->vm.say("Check the amount")
                    else->{
                        val out=JSONObject().put("kind","workitem").put("id",entry?.optString("id")?:UUID.randomUUID().toString()).put("board",boardId)
                            .put("title",title.trim()).put("contact",contact.trim()).put("stage",stage).put("due",due?:JSONObject.NULL).put("amount",price)
                            .put("note",note).put("lead",lead).put("owner",owner).put("archived",archived)
                            .put("values",JSONObject().also{j->values.forEach{(k,v)->j.put(k,v.trim())}})
                        if(entry?.has("rev")==true)out.put("rev",entry.getInt("rev"))
                        vm.queue(out,"studio",done=if(creating)"Record created" else "Record updated"){nav.popBackStack()}
                    }
                }
            }){Text(if(creating)"Create" else "Save changes")}
            Text("Workflow designs are changed by the owner in CRM Studio on the web.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
        }
    }
    if(pickLead)LeadPicker(data,{pickLead=false}){lead=it}
}
