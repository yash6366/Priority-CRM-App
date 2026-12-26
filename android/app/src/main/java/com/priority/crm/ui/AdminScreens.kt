package com.priority.crm.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.priority.crm.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import android.content.Intent
import android.net.Uri
import androidx.compose.ui.text.input.PasswordVisualTransformation

private fun jsonCopy(value:JSONObject)=JSONObject(value.toString())
private fun csvCell(value:Any?):String="\""+(value?.toString().orEmpty().replace("\"","\"\""))+"\""

@Composable
fun ReportsScreen(vm:CrmViewModel,nav:NavHostController){
    val data by vm.data.collectAsStateWithLifecycle()
    val access by vm.access.collectAsStateWithLifecycle()
    var days by remember{mutableIntStateOf(30)}
    var insights by remember{mutableStateOf<JSONObject?>(null)}
    var busy by remember{mutableStateOf(false)}
    val ctx=LocalContext.current
    var exportRows by remember{mutableStateOf<JSONArray?>(null)}
    val exportFile=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/csv")){uri->
        val rows=exportRows
        if(uri!=null&&rows!=null)vm.run{withContext(Dispatchers.IO){
            val keys=rows.optJSONObject(0)?.let{r->r.keys().asSequence().toList()}?:emptyList()
            ctx.contentResolver.openOutputStream(uri)?.bufferedWriter()?.use{out->
                out.appendLine(keys.joinToString(","){csvCell(it)})
                for(i in 0 until rows.length()){val row=rows.optJSONObject(i)?:JSONObject();out.appendLine(keys.joinToString(","){k->csvCell(row.opt(k)?.takeUnless{it==JSONObject.NULL})})}
            }?:error("Could not create the CSV file")
        };vm.say("Lead report exported")}
    }
    val today=startOfToday();val start=today-(days-1)*86_400_000L
    val current=data.leads.filter{it.optLong("created") in start until today+86_400_000L}
    val previous=data.leads.filter{it.optLong("created") in (start-days*86_400_000L) until start}
    val open=current.count{data.pipeline.isOpen(it.optString("stage"))}
    val won=current.count{data.pipeline.isWon(it.optString("stage"))}
    val value=current.filter{data.pipeline.isWon(it.optString("stage"))}.sumOf{it.optDouble("value")}
    val canInsights=access.owner||access.scope=="all"
    ScreenFrame(vm,nav,"Sales reports","Results for leads created in the selected period",actions={
        IconButton(onClick={vm.run{val r=withContext(Dispatchers.IO){vm.api().export("leads")};val all=r.optJSONArray("records")?:JSONArray();val ids=current.map{it.optString("id")}.toSet();val filtered=JSONArray();for(i in 0 until all.length()){val row=all.optJSONObject(i)?:continue;if(row.optString("id") in ids)filtered.put(row)};exportRows=filtered;exportFile.launch("priority-crm-leads.csv")}},modifier=Modifier.testTag("report-export")){Icon(Icons.Filled.FileDownload,"Export CSV")}
    }){
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            CrmCard{
                Text("Reporting period",style=MaterialTheme.typography.titleSmall)
                Row(horizontalArrangement=Arrangement.spacedBy(6.dp),modifier=Modifier.padding(top=8.dp)){
                    listOf(7,14,30,90).forEach{n->FilterChip(selected=days==n,onClick={days=n},label={Text("$n days")})}
                }
            }
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                StatCard("Total leads",current.size.toString(),Icons.Filled.People,Brand.Blue,Modifier.weight(1f))
                StatCard("Open deals",open.toString(),Icons.Filled.Work,Brand.Green,Modifier.weight(1f))
            }
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                StatCard("Conversion",if(current.isEmpty())"0%" else "${(100.0*won/current.size).toInt()}%",Icons.Filled.TrackChanges,Brand.Purple,Modifier.weight(1f))
                StatCard("Won value",money(value),Icons.Filled.AttachMoney,Brand.Warn,Modifier.weight(1f))
            }
            CrmCard{
                Text("Pipeline by stage",style=MaterialTheme.typography.titleMedium)
                data.pipeline.columns(current).forEach{stage->val rows=current.filter{it.optString("stage")==stage};Row(Modifier.fillMaxWidth().padding(vertical=5.dp),verticalAlignment=Alignment.CenterVertically){Text(stage,Modifier.weight(1f));Text(rows.size.toString(),style=MaterialTheme.typography.titleSmall);Text("  Â·  "+money(rows.sumOf{it.optDouble("value")}),style=MaterialTheme.typography.bodySmall,color=Brand.Sub)}}
            }
            CrmCard{
                Text("Period comparison",style=MaterialTheme.typography.titleMedium)
                KeyValue("Previous period", "${previous.size} leads")
                KeyValue("Lead change",if(previous.isEmpty())"â€”" else "${current.size-previous.size} (${((current.size-previous.size)*100.0/previous.size).toInt()}%)")
                KeyValue("Won this period","$won")
                KeyValue("Open follow-ups",data.tasks.count{!it.optBoolean("done")}.toString())
            }
            if(canInsights&&data.members.isNotEmpty())CrmCard{
                Row(verticalAlignment=Alignment.CenterVertically){Text("Employee performance insights",Modifier.weight(1f),style=MaterialTheme.typography.titleMedium);Text("Advisory only",style=MaterialTheme.typography.labelSmall,color=Brand.Sub)}
                Text("Team metrics and coaching suggestions. Never used for automated employment decisions.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                Button(enabled=!busy,onClick={
                    busy=true;vm.run{try{insights=withContext(Dispatchers.IO){vm.api().crm(JSONObject().put("op","ai").put("action","employee_insights"))}}finally{busy=false}}
                }){Text(if(busy)"Loadingâ€¦" else if(insights==null)"Load insights" else "Refresh insights")}
                insights?.let{r->
                    Text(r.optString("coaching"),style=MaterialTheme.typography.bodySmall)
                    val rows=r.optJSONArray("metrics")?:JSONArray()
                    for(i in 0 until rows.length()){val m=rows.optJSONObject(i)?:continue;CrmCard{Text(m.optString("name"),style=MaterialTheme.typography.titleSmall);Text("${m.optString("role")} Â· Leads ${m.optInt("leadsCount")} Â· Won ${m.optInt("wonCount")} (${m.optInt("conversionRate")}%)",style=MaterialTheme.typography.bodySmall);Text("Calls ${m.optInt("callsCompleted")} Â· Tasks ${m.optInt("tasksCompleted")}/${m.optInt("tasksTotal")}",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)}}
                }
            }
        }
    }
}

private val studioModules=listOf("leads" to "Leads","pipeline" to "Pipeline","workflows" to "Workflows","tasks" to "Tasks","calls" to "Calls","inbox" to "Inbox","reports" to "Reports","ai" to "AI assistant")
private val widgetNames=mapOf("sales_performance" to "Sales performance","lead_conversion" to "Lead conversion","employee_activity" to "Employee activity","followup_metrics" to "Follow-up metrics","task_completion" to "Task completion","pipeline_summary" to "Pipeline summary")
private val accessModules=listOf("leads" to "Leads","tasks" to "Tasks","calls" to "Calls","inbox" to "Inbox","workflows" to "Workflows")
private val accessActions=listOf("read" to "Read","create" to "Create","edit" to "Edit","delete" to "Delete","export" to "Export")
private data class StudioPreset(val id:String,val name:String,val description:String,val accent:String,val stages:List<String>,val fields:List<Triple<String,String,String>>)
private val studioPresets=listOf(
    StudioPreset("digital-marketing","Digital Marketing Agency","Client retainers, campaign enquiries, and creative approvals.","#057861",listOf("New","Contacted","Qualified","Proposal","Won","Lost"),listOf(Triple("cf_monthly_budget","Monthly Ad Budget","Currency"),Triple("cf_channels","Target Channels","MultiSelect"))),
    StudioPreset("education","Education & Admissions","Student enquiries, counselling and enrollment.","#3755bc",listOf("Enquiry","Counselling","Demo Attended","Documents","Enrolled","Dropped"),listOf(Triple("cf_course","Course / Program","Text"),Triple("cf_intake","Intake Batch","Dropdown"))),
    StudioPreset("real-estate","Real Estate","Property enquiries, site visits and bookings.","#ae5331",listOf("Enquiry","Shortlisted","Site Visit","Negotiating","Booked","Closed Lost"),listOf(Triple("cf_locality","Preferred Locality","Text"),Triple("cf_budget","Property Budget","Currency"),Triple("cf_visit_date","Site Visit Date","Date"))),
    StudioPreset("healthcare","Healthcare & Clinics","Patient enquiries, appointments and follow-up care.","#136782",listOf("New Request","Scheduled","Consulted","Treatment Plan","Completed","Cancelled"),listOf(Triple("cf_department","Department","Dropdown"),Triple("cf_appt_date","Appointment Date","DateTime"))),
    StudioPreset("interior-design","Interior Design","Design briefs, site measurements and project delivery.","#8248ba",listOf("Brief","Site Visit","3D & Quote","Execution","Handed Over","Dropped"),listOf(Triple("cf_area_sqft","Area (sq. ft.)","Number"),Triple("cf_possession","Possession Status","Dropdown"))),
    StudioPreset("retail","Retail & Distribution","Orders, stock confirmation and delivery tracking.","#a6386d",listOf("Enquiry","Quote Sent","Confirmed","Dispatched","Delivered","Cancelled"),listOf(Triple("cf_gst_number","GST / Tax ID","Text"),Triple("cf_order_qty","Estimated Quantity","Number"))),
    StudioPreset("general-service","General Service Business","Balanced pipeline for agencies and service businesses.","#057861",listOf("New","Contacted","Qualified","Proposal","Won","Lost"),listOf(Triple("cf_requirement","Requirement Summary","Notes")))
)
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ConfigStudioScreen(vm:CrmViewModel,nav:NavHostController){
    val data by vm.data.collectAsStateWithLifecycle();val access by vm.access.collectAsStateWithLifecycle();val ctx=LocalContext.current
    val source=data.studioConfig
    var draft by remember(source?.toString()){mutableStateOf(source?.let(::jsonCopy)?:JSONObject())}
    var tab by remember{mutableStateOf("Branding")}
    var exportText by remember{mutableStateOf("")}
    val saveFile=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")){uri->if(uri!=null&&exportText.isNotBlank())vm.run{withContext(Dispatchers.IO){ctx.contentResolver.openOutputStream(uri)?.bufferedWriter()?.use{it.write(exportText)}?:error("Could not create the file")}}}
    val openFile=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){uri->if(uri!=null)vm.run{
        val raw=withContext(Dispatchers.IO){ctx.contentResolver.openInputStream(uri)?.bufferedReader()?.use{it.readText()}?:error("Could not read the file")}
        val bundle=JSONObject(raw);val result=withContext(Dispatchers.IO){vm.api().crm(JSONObject().put("op","config_import").put("bundle",bundle))};draft=result.optJSONObject("studioConfig")?:draft;vm.syncNow();vm.say("Configuration imported")
    }}
    if(!access.admin){ScreenFrame(vm,nav,"CRM Studio",back=true){ErrorState("Only a business admin can open this."){nav.popBackStack()}};return}
    fun save(){val c=JSONObject(draft.toString());vm.run{withContext(Dispatchers.IO){vm.api().crm(JSONObject().put("op","studio").put("data",JSONObject().put("id",data.studioRecord?.optString("id")?:CrmData.STUDIO_CONFIG_ID).put("kind","studio_config").put("rev",data.studioRecord?.optInt("rev",0)?:0).put("config",c)))};vm.syncNow();vm.say("Studio configuration saved")}}
    ScreenFrame(vm,nav,"CRM Studio","Native workspace configuration",back=true,actions={TextButton(onClick={save()},modifier=Modifier.testTag("studio-save")){Text("Save")}}){
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)){listOf("Presets","Branding","Modules","Fields","Pipeline","Roles","Dashboard","Automations","Notifications","Data").forEach{FilterChip(selected=tab==it,onClick={tab=it},label={Text(it)})}}
            when(tab){
                "Presets"->{
                    Text("Apply an industry pipeline and lead fields. Changes remain a draft until you save Studio Config.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                    studioPresets.forEach{preset->CrmCard{
                        Text(preset.name,style=MaterialTheme.typography.titleMedium);Text(preset.description,style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                        OutlinedButton(onClick={
                            val fields=JSONArray();preset.fields.forEachIndexed{index,f->val options=when(f.first){"cf_channels"->listOf("Meta Ads","Google Ads","Instagram","LinkedIn","YouTube");"cf_intake"->listOf("Spring","Summer","Fall","Weekend");"cf_department"->listOf("General","Dental","Ortho","Dermatology","Diagnostics");"cf_possession"->listOf("Ready","Under Construction","Renovation");else->emptyList()};fields.put(JSONObject().put("key",f.first).put("label",f.second).put("type",f.third).put("required",false).put("order",index+1).put("section",when(preset.id){"education"->"Admissions";"real-estate"->"Property";"healthcare"->"Clinical";"interior-design"->"Project";"retail"->"Order";else->"Campaign"}).put("options",JSONArray(options)).put("placeholder",""))}
                            val stages=JSONArray();preset.stages.forEachIndexed{index,label->stages.put(JSONObject().put("id","stage_"+(index+1)).put("name",label).put("color",listOf("#3755bc","#136782","#8248ba","#ae5331","#057861","#6b7280")[index]).put("order",index+1).put("requiredFields",JSONArray()).put("allowedRoles",JSONArray()))}
                            val old=draft.optJSONArray("pipelines")?.optJSONObject(0);val pipeline=JSONObject().put("id",old?.optString("id").takeUnless{it.isNullOrBlank()}?:"default").put("name",preset.name+" Pipeline").put("stages",stages)
                            val branding=JSONObject(draft.optJSONObject("branding")?.toString()?:"{}").put("accent",preset.accent)
                            draft=JSONObject(draft.toString()).put("industry",preset.id).put("branding",branding).put("leadFields",fields).put("pipelines",JSONArray().put(pipeline));vm.say("${preset.name} preset applied to this draft")
                        }){Text("Apply preset")}
                    }}
                }
                "Branding"->{
                    val b=draft.optJSONObject("branding")?:JSONObject()
                    @Composable fun field(key:String,label:String){OutlinedTextField(b.optString(key),{v->b.put(key,v);draft=JSONObject(draft.toString()).put("branding",b)},label={Text(label)},modifier=Modifier.fillMaxWidth(),singleLine=true)}
                    field("companyName","Company name");field("appName","App name");field("loginTagline","Login tagline");field("accent","Accent color (#RRGGBB)");field("contactEmail","Contact email");field("contactPhone","Contact phone");field("contactAddress","Contact address")
                    var dark by remember(b.toString()){mutableStateOf(b.optString("themeDefault")=="dark")};Row(verticalAlignment=Alignment.CenterVertically){Text("Default dark theme",Modifier.weight(1f));Switch(dark,{dark=it;b.put("themeDefault",if(it)"dark" else "light");draft=JSONObject(draft.toString()).put("branding",b)})}
                }
                "Modules"->studioModules.forEach{(key,label)->val modules=draft.optJSONObject("modules")?:JSONObject();val m=modules.optJSONObject(key)?:JSONObject();Row(verticalAlignment=Alignment.CenterVertically){Column(Modifier.weight(1f)){Text(label);if(key in setOf("pipeline","inbox"))Text("Requires Leads",style=MaterialTheme.typography.labelSmall,color=Brand.Sub)};Switch(m.optBoolean("enabled",true),{on->m.put("enabled",on);modules.put(key,m);draft=JSONObject(draft.toString()).put("modules",modules)},modifier=Modifier.testTag("module-$key"))}}
                "Dashboard"->{
                    val dashboard=draft.optJSONObject("dashboard")?:JSONObject();val widgets=dashboard.optJSONArray("widgets")?:JSONArray()
                    for(i in 0 until widgets.length()){val index=i;val w=widgets.optJSONObject(i)?:continue;CrmCard{Row(verticalAlignment=Alignment.CenterVertically){Column(Modifier.weight(1f)){Text(w.optString("title",widgetNames[w.optString("id")].orEmpty()));Text(widgetNames[w.optString("id")].orEmpty(),style=MaterialTheme.typography.labelSmall,color=Brand.Sub)};Switch(w.optBoolean("enabled",true),{w.put("enabled",it);widgets.put(index,w);draft=JSONObject(draft.toString()).put("dashboard",dashboard.put("widgets",widgets))})};Row{TextButton(enabled=index>0,onClick={val prev=widgets.optJSONObject(index-1)!!;widgets.put(index-1,w);widgets.put(index,prev);draft=JSONObject(draft.toString()).put("dashboard",dashboard.put("widgets",widgets))}){Text("Move up")};TextButton(enabled=index<widgets.length()-1,onClick={val next=widgets.optJSONObject(index+1)!!;widgets.put(index+1,w);widgets.put(index,next);draft=JSONObject(draft.toString()).put("dashboard",dashboard.put("widgets",widgets))}){Text("Move down")}}}}
                }
                "Automations"->{
                    val rules=draft.optJSONArray("automations")?:JSONArray()
                    for(i in 0 until rules.length()){val index=i;val a=rules.optJSONObject(i)?:continue;CrmCard{Row(verticalAlignment=Alignment.CenterVertically){Column(Modifier.weight(1f)){Text(a.optString("name"),style=MaterialTheme.typography.titleSmall);Text("${a.optString("trigger")} â†’ ${a.optString("action")}",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)};Switch(a.optBoolean("enabled"),{a.put("enabled",it);rules.put(index,a);draft=JSONObject(draft.toString()).put("automations",rules)})};TextButton(onClick={val next=JSONArray();for(j in 0 until rules.length())if(j!=index)next.put(rules.opt(j));draft=JSONObject(draft.toString()).put("automations",next)}){Text("Remove")}}}
                    var name by remember{mutableStateOf("")};var text by remember{mutableStateOf("")};var trigger by remember{mutableStateOf("lead_created")};var action by remember{mutableStateOf("create_task")};var conditionStage by remember{mutableStateOf("")};var conditionService by remember{mutableStateOf("")};var target by remember{mutableStateOf("")};var delay by remember{mutableStateOf("60")}
                    CrmCard{
                        Text("Add automation rule",style=MaterialTheme.typography.titleSmall)
                        OutlinedTextField(name,{name=it.take(80)},label={Text("Rule name")},modifier=Modifier.fillMaxWidth(),singleLine=true)
                        @Composable fun choice(label:String,value:String,options:List<Pair<String,String>>,onPick:(String)->Unit){var expanded by remember(label){mutableStateOf(false)};ExposedDropdownMenuBox(expanded,{expanded=it}){OutlinedTextField(options.firstOrNull{it.first==value}?.second?:value,{},readOnly=true,label={Text(label)},modifier=Modifier.menuAnchor().fillMaxWidth());ExposedDropdownMenu(expanded,{expanded=false}){options.forEach{(v,l)->DropdownMenuItem(text={Text(l)},onClick={onPick(v);expanded=false})}}}}
                        choice("Trigger",trigger,listOf("lead_created" to "Lead created","stage_changed" to "Stage changed","task_overdue" to "Task overdue","call_logged" to "Call logged")){trigger=it}
                        choice("Action",action,listOf("create_task" to "Create task","send_notification" to "Send notification","assign_owner" to "Assign owner","set_stage" to "Set stage")){if((it=="set_stage")!=(action=="set_stage"))target="";action=it}
                        val stageNames=Pipeline.from(draft).names
                        choice("Only when stage matches (optional)",conditionStage,listOf("" to "Any stage")+stageNames.map{it to it}){conditionStage=it}
                        OutlinedTextField(conditionService,{conditionService=it.take(80)},label={Text("Only when service matches (optional)")},modifier=Modifier.fillMaxWidth(),singleLine=true)
                        // Chosen, not typed: a rule that names nobody cannot do anything.
                        if(action=="set_stage")choice("Target stage",target,stageNames.map{it to it}){target=it}
                        else choice(if(action=="assign_owner")"New owner" else "Person",target,(if(action=="assign_owner")emptyList() else listOf("" to "Owner of the lead"))+data.owners){target=it}
                        OutlinedTextField(text,{text=it.take(240)},label={Text("Task / notification text")},modifier=Modifier.fillMaxWidth())
                        if(action=="create_task")OutlinedTextField(delay,{delay=it.filter(Char::isDigit).take(5)},label={Text("Task due in minutes (1–43200)")},modifier=Modifier.fillMaxWidth(),singleLine=true)
                        Button(enabled=name.isNotBlank()&&((action!="set_stage"&&action!="assign_owner")||target.isNotBlank()),onClick={rules.put(JSONObject().put("id","auto_"+System.currentTimeMillis()).put("name",name.trim()).put("enabled",true).put("trigger",trigger).put("conditionStage",conditionStage.trim()).put("conditionService",conditionService.trim()).put("action",action).put("actionTarget",target.trim()).put("actionText",text.trim()).put("delayMinutes",delay.toIntOrNull()?.coerceIn(1,43200)?:60));draft=JSONObject(draft.toString()).put("automations",rules);name="";text="";target="";conditionStage="";conditionService=""}){Text("Add rule")}
                    }
                }
                "Notifications"->{
                    val n=draft.optJSONObject("notifications")?:JSONObject()
                    listOf("leadAssigned" to "Notify employee when a lead is assigned","stageChanged" to "Notify owner when a lead changes stage","taskAssigned" to "Notify employee when a task is assigned","followupDue" to "Follow-up due reminders").forEach{(key,label)->Row(verticalAlignment=Alignment.CenterVertically){Text(label,Modifier.weight(1f));Switch(n.optBoolean(key,true),{n.put(key,it);draft=JSONObject(draft.toString()).put("notifications",n)})}}
                    val sec=draft.optJSONObject("security")?:JSONObject();var retention by remember(sec.toString()){mutableStateOf(sec.optInt("retentionDays",365).toString())};OutlinedTextField(retention,{retention=it.filter(Char::isDigit);sec.put("retentionDays",retention.toIntOrNull()?.coerceIn(30,3650)?:365);draft=JSONObject(draft.toString()).put("security",sec)},label={Text("Recording retention in days (30–3650)")},modifier=Modifier.fillMaxWidth(),singleLine=true)
                    Row(verticalAlignment=Alignment.CenterVertically){Text("Require explicit recording consent",Modifier.weight(1f));Switch(sec.optBoolean("requireRecordingConsent",true),{sec.put("requireRecordingConsent",it);draft=JSONObject(draft.toString()).put("security",sec)})}
                    val rec=draft.optJSONObject("recording")?:JSONObject()
                    fun setRec(k:String,v:Any){rec.put(k,v);draft=JSONObject(draft.toString()).put("recording",rec)}
                    Text("Recordings of employee calls",style=MaterialTheme.typography.titleMedium)
                    listOf("enabled" to "Allow recordings of employee calls","nativeImport" to "Import automatically from the phone's dialer","manual" to "Allow attaching by hand").forEach{(k,label)->Row(verticalAlignment=Alignment.CenterVertically){Text(label,Modifier.weight(1f));Switch(rec.optBoolean(k,true),{setRec(k,it)})}}
                    Text("Reading through with your own AI",style=MaterialTheme.typography.labelMedium)
                    FilterRow(listOf("off" to "Never","manual" to "On request","auto" to "Every recording"),rec.optString("analysis","manual"),{setRec("analysis",it)})
                    FilterRow(listOf("auto" to "Kannada and English","kn" to "Kannada only","en" to "English only"),rec.optString("language","auto"),{setRec("language",it)})
                    Text("Every recording needs the customer's agreement. This cannot be switched off.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                }
                "Fields"->{
                    val fields=draft.optJSONArray("leadFields")?:JSONArray()
                    for(i in 0 until fields.length()){
                        val index=i;val f=fields.optJSONObject(i)?:continue
                        var fieldLabel by remember(f.optString("key")){mutableStateOf(f.optString("label"))};var fieldType by remember(f.optString("key")){mutableStateOf(f.optString("type","Text"))};var required by remember(f.optString("key")){mutableStateOf(f.optBoolean("required"))};var optionsText by remember(f.optString("key")){mutableStateOf((f.optJSONArray("options")?:JSONArray()).let{a->(0 until a.length()).joinToString(", "){a.optString(it)}})}
                        fun updateField(){f.put("label",fieldLabel.trim()).put("type",fieldType).put("required",required).put("options",JSONArray(optionsText.split(",").map{it.trim()}.filter{it.isNotBlank()}));fields.put(index,f);draft=JSONObject(draft.toString()).put("leadFields",fields)}
                        CrmCard{
                            OutlinedTextField(fieldLabel,{fieldLabel=it.take(60);updateField()},label={Text("Field label")},modifier=Modifier.fillMaxWidth(),singleLine=true)
                            var menu by remember(f.optString("key")){mutableStateOf(false)}
                            ExposedDropdownMenuBox(menu,{menu=it}){OutlinedTextField(fieldType,{},readOnly=true,label={Text("Field type")},modifier=Modifier.menuAnchor().fillMaxWidth());ExposedDropdownMenu(menu,{menu=false}){listOf("Text","Number","Currency","Email","Phone","Date","DateTime","Dropdown","MultiSelect","Checkbox","File","Notes").forEach{type->DropdownMenuItem(text={Text(type)},onClick={fieldType=type;updateField();menu=false})}}}
                            Row(verticalAlignment=Alignment.CenterVertically){Text("Required",Modifier.weight(1f));Switch(required,{required=it;updateField()})}
                            if(fieldType in setOf("Dropdown","MultiSelect"))OutlinedTextField(optionsText,{optionsText=it.take(1000);updateField()},label={Text("Options, separated by commas")},modifier=Modifier.fillMaxWidth())
                            TextButton(onClick={val next=JSONArray();for(j in 0 until fields.length())if(j!=index)next.put(fields.opt(j));draft=JSONObject(draft.toString()).put("leadFields",next)}){Text("Remove field")}
                        }
                    }
                    var label by remember{mutableStateOf("")};var type by remember{mutableStateOf("Text")};OutlinedTextField(label,{label=it},label={Text("New field label")},modifier=Modifier.fillMaxWidth());var expanded by remember{mutableStateOf(false)};ExposedDropdownMenuBox(expanded,{expanded=it}){OutlinedTextField(type,{},readOnly=true,label={Text("Type")},modifier=Modifier.menuAnchor().fillMaxWidth());ExposedDropdownMenu(expanded,{expanded=false}){listOf("Text","Number","Currency","Email","Phone","Date","DateTime","Dropdown","MultiSelect","Checkbox","File","Notes").forEach{DropdownMenuItem(text={Text(it)},onClick={type=it;expanded=false})}}};Button(enabled=label.isNotBlank(),onClick={val key="cf_"+label.lowercase().replace(Regex("[^a-z0-9]+"),"_").trim('_')+"_"+System.currentTimeMillis().toString().takeLast(4);fields.put(JSONObject().put("key",key).put("label",label.trim()).put("type",type).put("required",false).put("order",fields.length()+1).put("section","Custom fields").put("options",JSONArray()).put("placeholder",""));draft=JSONObject(draft.toString()).put("leadFields",fields);label=""}){Text("Add custom lead field")}
                }
                "Roles"->{
                    val roles=draft.optJSONArray("roles")?:JSONArray()
                    for(i in 0 until roles.length()){
                        val index=i;val role=roles.optJSONObject(i)?:continue
                        CrmCard{
                            Text(role.optString("name"),style=MaterialTheme.typography.titleMedium)
                            var scope by remember(role.optString("id")){mutableStateOf(role.optString("scope","own"))}
                            var scopeMenu by remember(role.optString("id")){mutableStateOf(false)}
                            ExposedDropdownMenuBox(scopeMenu,{scopeMenu=it}){OutlinedTextField(scope,{},readOnly=true,label={Text("Record scope")},modifier=Modifier.menuAnchor().fillMaxWidth());ExposedDropdownMenu(scopeMenu,{scopeMenu=false}){listOf("own","team","all").forEach{value->DropdownMenuItem(text={Text(value.replaceFirstChar{it.uppercase()})},onClick={scope=value;role.put("scope",value);draft=JSONObject(draft.toString()).put("roles",roles);scopeMenu=false})}}}
                            if(role.optBoolean("system"))Text("Built-in role. Scope and access still apply to new members assigned this role.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                            val roleModules=role.optJSONObject("modules")?:MemberRights.of(JSONObject().put("role",role.optString("name")),null).getJSONObject("modules")
                            accessModules.forEach{(module,label)->
                                val flags=roleModules.optJSONObject(module)?:JSONObject()
                                Text(label,style=MaterialTheme.typography.labelLarge,modifier=Modifier.padding(top=6.dp))
                                accessActions.forEach{(action,actionLabel)->val checked=flags.optBoolean(action,false);Row(verticalAlignment=Alignment.CenterVertically){Text(actionLabel,Modifier.weight(1f),style=MaterialTheme.typography.bodySmall);Switch(checked,{on->flags.put(action,on);if(action=="read"&&!on)accessActions.drop(1).forEach{(dependent,_)->flags.put(dependent,false)};roleModules.put(module,flags);role.put("modules",roleModules);roles.put(index,role);draft=JSONObject(draft.toString()).put("roles",roles)})}}
                                if(module=="calls")listOf("listen","transcript","aiReview","download").forEach{action->val checked=flags.optBoolean(action,false);Row(verticalAlignment=Alignment.CenterVertically){Text(action.replaceFirstChar{it.uppercase()},Modifier.weight(1f),style=MaterialTheme.typography.bodySmall);Switch(checked,{on->flags.put(action,on);roleModules.put(module,flags);role.put("modules",roleModules);roles.put(index,role);draft=JSONObject(draft.toString()).put("roles",roles)})}}
                            }
                            role.put("modules",roleModules)
                            if(!role.optBoolean("system"))TextButton(onClick={val next=JSONArray();for(j in 0 until roles.length())if(j!=index)next.put(roles.opt(j));draft=JSONObject(draft.toString()).put("roles",next)}){Text("Delete role")}
                        }
                    }
                    var newName by remember{mutableStateOf("")};var newScope by remember{mutableStateOf("own")}
                    CrmCard{OutlinedTextField(newName,{newName=it.take(40)},label={Text("New role")},modifier=Modifier.fillMaxWidth());FilterRow(listOf("own" to "Own","team" to "Team","all" to "All"),newScope,{newScope=it});Button(enabled=newName.isNotBlank()&&roles.length()<20,onClick={roles.put(JSONObject().put("id","role_"+System.currentTimeMillis()).put("name",newName.trim()).put("scope",newScope).put("system",false).put("modules",MemberRights.of(JSONObject().put("role",newName.trim()),null).getJSONObject("modules")));draft=JSONObject(draft.toString()).put("roles",roles);newName=""}){Text("Add role")}}
                }
                "Pipeline"->{
                    val pipes=draft.optJSONArray("pipelines")?:JSONArray();val p=pipes.optJSONObject(0)
                    if(p==null)Text("No pipeline is configured.",color=Brand.Sub)else{
                        val stages=p.optJSONArray("stages")?:JSONArray();val fields=draft.optJSONArray("leadFields")?:JSONArray()
                        for(i in 0 until stages.length()){
                            val index=i;val stage=stages.optJSONObject(i)?:continue
                            var stageName by remember(stage.optString("id")){mutableStateOf(stage.optString("name"))}
                            CrmCard{
                                OutlinedTextField(stageName,{stageName=it.take(40);stage.put("name",stageName);stages.put(index,stage);p.put("stages",stages);pipes.put(0,p);draft=JSONObject(draft.toString()).put("pipelines",pipes)},label={Text("Stage name")},modifier=Modifier.fillMaxWidth(),singleLine=true)
                                Text("What this stage means",style=MaterialTheme.typography.labelMedium)
                                FilterRow(listOf("open" to "Still open","won" to "Won","lost" to "Lost"),Pipeline.outcomeOf(stage),{stage.put("outcome",it);stages.put(index,stage);p.put("stages",stages);pipes.put(0,p);draft=JSONObject(draft.toString()).put("pipelines",pipes)})
                                Text("Required before moving into this stage",style=MaterialTheme.typography.labelMedium)
                                val required=stage.optJSONArray("requiredFields")?:JSONArray()
                                for(fi in 0 until fields.length()){
                                    val field=fields.optJSONObject(fi)?:continue;val key=field.optString("key");val checked=(0 until required.length()).any{required.optString(it)==key}
                                    Row(verticalAlignment=Alignment.CenterVertically){Text(field.optString("label"),Modifier.weight(1f),style=MaterialTheme.typography.bodySmall);Switch(checked,{on->val next=JSONArray();for(j in 0 until required.length())if(required.optString(j)!=key)next.put(required.optString(j));if(on)next.put(key);stage.put("requiredFields",next);stages.put(index,stage);p.put("stages",stages);pipes.put(0,p);draft=JSONObject(draft.toString()).put("pipelines",pipes)})}
                                }
                                if(stages.length()>2)TextButton(onClick={val next=JSONArray();for(j in 0 until stages.length())if(j!=index)next.put(stages.opt(j));p.put("stages",next);pipes.put(0,p);draft=JSONObject(draft.toString()).put("pipelines",pipes)}){Text("Remove stage")}
                            }
                        }
                        var name by remember{mutableStateOf("")};OutlinedTextField(name,{name=it},label={Text("New stage")},modifier=Modifier.fillMaxWidth());Button(enabled=name.isNotBlank()&&stages.length()<15,onClick={stages.put(JSONObject().put("id","stage_"+System.currentTimeMillis()).put("name",name.trim()).put("color","#057861").put("order",stages.length()+1).put("requiredFields",JSONArray()).put("allowedRoles",JSONArray()));p.put("stages",stages);pipes.put(0,p);draft=JSONObject(draft.toString()).put("pipelines",pipes);name=""}){Text("Add pipeline stage")}
                    }
                }
                "Data"->{
                    Text("The settings of this business as a file. A backup of everything is for the owner only.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                    Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                        Button(onClick={vm.run{val bundle=withContext(Dispatchers.IO){vm.api().crm(JSONObject().put("op","config_export"))};exportText=bundle.toString(2);saveFile.launch("priority-crm-config.json")}}){Text("Export config")}
                        OutlinedButton(onClick={openFile.launch(arrayOf("application/json"))}){Text("Import config")}
                    }
                    if(access.owner)OutlinedButton(onClick={vm.run{val backup=withContext(Dispatchers.IO){vm.api().crm(JSONObject().put("op","backup"))};exportText=backup.toString(2);saveFile.launch("priority-crm-backup.json")}}){Text("Download workspace backup")}
                    OutlinedButton(onClick={vm.run{val r=withContext(Dispatchers.IO){vm.api().crm(JSONObject().put("op","automation_history"))};val j=r.optJSONArray("runs")?:JSONArray();vm.say("${j.length()} recent automation runs")}}){Text("Load automation history")}
                }
            }
            Button(onClick={save()},modifier=Modifier.fillMaxWidth().testTag("studio-save-bottom")){Text("Save Studio Config")}
        }
    }
}

@Composable
fun QuickRepliesScreen(vm:CrmViewModel,nav:NavHostController){
    val data by vm.data.collectAsStateWithLifecycle();val access by vm.access.collectAsStateWithLifecycle();val ctx=LocalContext.current
    var editing by remember{mutableStateOf<JSONObject?>(null)}
    val rows=data.kind("snippet").sortedBy{it.optString("title").lowercase()}
    ScreenFrame(vm,nav,"Quick replies","Personalize saved replies with {name} and {service}",actions={if(access.can("inbox","create"))IconButton(onClick={editing=JSONObject().put("kind","snippet").put("id",UUID.randomUUID().toString()).put("rev",0)}){Icon(Icons.Filled.Add,"New reply")}}){
        if(rows.isEmpty())EmptyState(Icons.Filled.Forum,"No saved replies","Add a reusable reply for your team.")
        else LazyColumn(contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp),modifier=Modifier.testTag("quick-replies")){
            items(rows,key={it.optString("id")}){s->CrmCard{
                Text(s.optString("title"),style=MaterialTheme.typography.titleMedium)
                Text(s.optString("body"),style=MaterialTheme.typography.bodyMedium)
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    OutlinedButton(onClick={val cm=ctx.getSystemService(android.content.ClipboardManager::class.java);cm.setPrimaryClip(android.content.ClipData.newPlainText(s.optString("title"),s.optString("body")));vm.say("Reply copied")}){Icon(Icons.Filled.ContentCopy,null);Spacer(Modifier.width(5.dp));Text("Copy")}
                    if(access.can("inbox","edit"))TextButton(onClick={editing=JSONObject(s.toString())}){Text("Edit")}
                    if(access.can("inbox","delete"))TextButton(onClick={vm.remove(s)}){Text("Delete",color=Brand.Danger)}
                }
            }}
        }
    }
    editing?.let{row->var title by remember(row.optString("id")){mutableStateOf(row.optString("title"))};var body by remember(row.optString("id")){mutableStateOf(row.optString("body"))};AlertDialog(onDismissRequest={editing=null},title={Text(if(row.optInt("rev")>0)"Edit quick reply" else "New quick reply")},text={Column(verticalArrangement=Arrangement.spacedBy(8.dp)){OutlinedTextField(title,{title=it.take(100)},label={Text("Reply name")},modifier=Modifier.fillMaxWidth());OutlinedTextField(body,{body=it.take(2000)},label={Text("Message")},modifier=Modifier.fillMaxWidth(),minLines=4);Text("Use {name} and {service} to personalize a reply.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)}},confirmButton={Button(enabled=title.isNotBlank()&&body.isNotBlank()&&access.can(if(row.optInt("rev")>0)"inbox" else "inbox",if(row.optInt("rev")>0)"edit" else "create"),onClick={vm.queue(JSONObject(row.toString()).put("title",title.trim()).put("body",body.trim()),done="Quick reply saved"){editing=null}}){Text("Save")}},dismissButton={TextButton(onClick={editing=null}){Text("Cancel")}})}
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TeamScreen(vm:CrmViewModel,nav:NavHostController){
    val data by vm.data.collectAsStateWithLifecycle();val access by vm.access.collectAsStateWithLifecycle();val ctx=LocalContext.current
    var editor by remember{mutableStateOf<JSONObject?>(null)};var give by remember{mutableStateOf<JSONObject?>(null)}
    var states by remember{mutableStateOf<Map<String,SignIn>>(emptyMap())};val online by vm.online.collectAsStateWithLifecycle()
    LaunchedEffect(online,give==null,data.members.size,access.admin){if(online&&access.admin)try{states=SignIn.all(vm.voiceCall{it.auth(JSONObject().put("action","team"))})}catch(e:Exception){if(e is kotlinx.coroutines.CancellationException)throw e/* The list works without it. */}}
    if(!access.admin){ScreenFrame(vm,nav,"Team",back=true){ErrorState("Only a business admin can open this."){nav.popBackStack()}};return}
    ScreenFrame(vm,nav,"Team","Employees and what each may use",back=true,actions={IconButton(onClick={editor=JSONObject().put("id",UUID.randomUUID().toString()).put("kind","member").put("rev",0).put("name","").put("email","").put("role","Sales").put("enabled",true)}){Icon(Icons.Filled.PersonAdd,"Add employee")}}){
        LazyColumn(contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            items(data.members,key={it.optString("id")}){m->CrmCard{
                Row(verticalAlignment=Alignment.CenterVertically){Avatar(m.optString("name"),size=44);Spacer(Modifier.width(10.dp));Column(Modifier.weight(1f)){Text(m.optString("name"),style=MaterialTheme.typography.titleSmall);Text(m.optString("email").ifBlank{m.optString("role")},style=MaterialTheme.typography.bodySmall,color=Brand.Sub)};Pill(if(m.optBoolean("enabled"))m.optString("role") else "Assignment only",Brand.GreenDark,Brand.Pale)}
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){TextButton(onClick={editor=JSONObject(m.toString())}){Text("Edit")};val st=states[m.optString("id")]
                    if(m.optBoolean("enabled")&&(access.owner||m.optString("role") !in MemberRights.ADMINS))OutlinedButton(enabled=online,onClick={give=m},modifier=Modifier.testTag("password-"+m.optString("id")),colors=if(st?.state=="locked")ButtonDefaults.outlinedButtonColors(contentColor=Brand.Danger) else ButtonDefaults.outlinedButtonColors()){Icon(if(st?.state=="locked")Icons.Filled.LockOpen else Icons.Filled.Key,null,modifier=Modifier.size(18.dp));Spacer(Modifier.width(6.dp));Text(st?.action?:"Reset password")}}
                states[m.optString("id")]?.label?.takeIf{it.isNotBlank()&&m.optBoolean("enabled")}?.let{Text(it,style=MaterialTheme.typography.labelMedium,color=if(states[m.optString("id")]?.state=="locked")Brand.Danger else Brand.Warn)}
            }}
            item{CrmCard{Text("Access notes",style=MaterialTheme.typography.titleSmall);Text("Member permissions are enforced by the server for both web and Android. A person who does not replace the temporary password within 24 hours is locked until you unlock the account.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)}}
        }
    }
    editor?.let{row->
        var name by remember(row.optString("id")){mutableStateOf(row.optString("name"))};var email by remember(row.optString("id")){mutableStateOf(row.optString("email"))};var role by remember(row.optString("id")){mutableStateOf(row.optString("role","Sales"))};var enabled by remember(row.optString("id")){mutableStateOf(row.optBoolean("enabled"))}
        // Access is sent only when it was changed here. Otherwise saving a new name would also rewrite their rights.
        var own by remember(row.optString("id")){mutableStateOf(row.optJSONObject("access")?.let(::jsonCopy))};var touched by remember(row.optString("id")){mutableStateOf(false)}
        val rights=remember(own,role,data){MemberRights.of(JSONObject().put("role",role).put("access",own?:JSONObject.NULL),data.studioConfig)}
        fun change(edit:(JSONObject)->Unit){val next=jsonCopy(rights);own?.optJSONObject("voice")?.let{next.put("voice",it)};edit(next);own=next;touched=true}
        AlertDialog(onDismissRequest={editor=null},title={Text(if(row.optInt("rev")>0)"Edit team member" else "Add team member")},text={Column(Modifier.heightIn(max=460.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
            OutlinedTextField(name,{name=it.take(100)},label={Text("Full name")},modifier=Modifier.fillMaxWidth())
            OutlinedTextField(email,{email=it.take(120)},label={Text("Sign-in email")},modifier=Modifier.fillMaxWidth(),singleLine=true)
            var menu by remember{mutableStateOf(false)};ExposedDropdownMenuBox(menu,{menu=it}){OutlinedTextField(role,{},readOnly=true,label={Text("Role")},modifier=Modifier.menuAnchor().fillMaxWidth());ExposedDropdownMenu(menu,{menu=false}){MemberRights.choices(data.studioConfig,access.owner,role).forEach{r->DropdownMenuItem(text={Text(r)},onClick={role=r;menu=false})}}}
            Row(verticalAlignment=Alignment.CenterVertically){Text("Allow workspace access with this email",Modifier.weight(1f));Switch(enabled,{enabled=it})}
            Text("Record access",style=MaterialTheme.typography.titleSmall)
            Text(if(own==null)"This person has the access of their role. Change a setting below to give them their own rules." else "This person has their own access rules. Changing the role does not change them.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
            if(own!=null)OutlinedButton(onClick={own=null;touched=true}){Text("Use role defaults")}
            var scopeMenu by remember(row.optString("id")){mutableStateOf(false)};val scope=rights.optString("scope","own");val scopes=listOf("own" to "Own records only","team" to "Team records","all" to "All business records")
            ExposedDropdownMenuBox(scopeMenu,{scopeMenu=it}){OutlinedTextField(scopes.first{it.first==scope}.second,{},readOnly=true,label={Text("Scope")},modifier=Modifier.menuAnchor().fillMaxWidth());ExposedDropdownMenu(scopeMenu,{scopeMenu=false}){scopes.forEach{(s,label)->DropdownMenuItem(text={Text(label)},onClick={change{it.put("scope",s)};scopeMenu=false})}}}
            if(scope=="team")OutlinedTextField(rights.optString("team"),{v->change{it.put("team",v.take(60))}},label={Text("Team name")},modifier=Modifier.fillMaxWidth(),singleLine=true)
            accessModules.forEach{(module,label)->
                val flags=rights.getJSONObject("modules").getJSONObject(module)
                Text(label,style=MaterialTheme.typography.labelLarge)
                (accessActions+if(module=="calls")MemberRights.REVIEW.map{it to it.replaceFirstChar{c->c.uppercase()}} else emptyList()).forEach{(action,actionLabel)->
                    Row(verticalAlignment=Alignment.CenterVertically){
                        Text(actionLabel,Modifier.weight(1f),style=MaterialTheme.typography.bodySmall)
                        Switch(flags.optBoolean(action),{on->change{next->
                            val f=next.getJSONObject("modules").getJSONObject(module)
                            if(action=="read"&&!on)f.keys().asSequence().toList().forEach{f.put(it,false)} else f.put(action,on)
                        }},enabled=action=="read"||flags.optBoolean("read"),modifier=Modifier.testTag("access-$module-$action"))
                    }
                }
            }
        }},confirmButton={Button(enabled=name.isNotBlank()&&(!enabled||email.contains('@')),onClick={val saved=JSONObject(row.toString()).put("name",name.trim()).put("email",email.trim()).put("role",role).put("enabled",enabled);if(touched)saved.put("access",own?:JSONObject.NULL);if(row.optInt("rev")==0&&enabled&&online)vm.run{
            // A new person gets the password at once, so the server has to know them first.
            vm.voiceCall{it.crm(JSONObject().put("op","save").put("data",saved))};editor=null;Sync.schedule(ctx);give=saved
        } else vm.queue(saved,done="Team member saved"){editor=null}}){Text("Save")}},dismissButton={TextButton(onClick={editor=null}){Text("Cancel")}})
    }
    give?.let{m->TemporaryPasswordDialog(vm,m.optString("id"),m.optString("name"),m.optString("email"),states[m.optString("id")]?.state?:"none"){give=null}}
}

@Composable
fun ChannelsScreen(vm:CrmViewModel,nav:NavHostController){
    val access by vm.access.collectAsStateWithLifecycle();val channels by vm.channels.collectAsStateWithLifecycle();val status by vm.status.collectAsStateWithLifecycle();val online by vm.online.collectAsStateWithLifecycle();val ctx=LocalContext.current
    var editing by remember{mutableStateOf("")};var asset by remember{mutableStateOf("")};var token by remember{mutableStateOf("")};var relay by remember{mutableStateOf("")};var readKey by remember{mutableStateOf("")};var disconnect by remember{mutableStateOf("")}
    if(!access.admin){ScreenFrame(vm,nav,"Channels",back=true){ErrorState("Only a business admin can open this."){nav.popBackStack()}};return}
    fun connected(channel:String)= (0 until channels.length()).mapNotNull{channels.optJSONObject(it)}.firstOrNull{it.optString("name")==channel}
    ScreenFrame(vm,nav,"Channels","Connect and sync WhatsApp, Instagram and Facebook",back=true){
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            if(status?.optBoolean("external")!=true)CrmCard{Text("External services are disabled on this installation. The server blocks provider verification, messaging and publishing until enabled.",color=Brand.Warn)}
            listOf("WhatsApp","Instagram","Facebook").forEach{channel->
                val account=connected(channel)
                CrmCard{
                    Row(verticalAlignment=Alignment.CenterVertically){Column(Modifier.weight(1f)){Text(channel,style=MaterialTheme.typography.titleMedium);Text(if(account==null)"Not connected" else "Connected · "+account.optString("label"),style=MaterialTheme.typography.bodySmall,color=if(account==null)Brand.Sub else Brand.GreenDark)};Pill(if(account==null)"Disconnected" else "Connected",if(account==null)Brand.Sub else Brand.GreenDark,if(account==null)Brand.SlateBg else Brand.Pale)}
                    Text(when(channel){"WhatsApp"->"Receive enquiries, reply in the service window and send approved text templates.";"Instagram"->"Sync direct messages and comments, and reply.";else->"Sync Messenger and comments, and reply."},style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                    Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                        if(status?.optBoolean("external")==true)Button(onClick={editing=channel;asset="";token="";relay="";readKey=""}){Icon(if(account==null)Icons.Filled.AddLink else Icons.Filled.Settings,null);Text(if(account==null)"Connect" else "Manage")}
                        if(account!=null){OutlinedButton(enabled=online,onClick={vm.run{val res=withContext(Dispatchers.IO){vm.api().crm(JSONObject().put("op","sync").put("channel",channel).put("account",account.optString("account"))) };val snap=withContext(Dispatchers.IO){vm.api().crm(JSONObject().put("op","load"))};Profile.save(ctx,snap.optJSONObject("user"),snap.optJSONArray("channels"));vm.syncNow();vm.say("${res.optInt("added")} new or updated records")}}){Icon(Icons.Filled.Sync,null);Text("Sync inbox")};TextButton(onClick={disconnect=channel}){Text("Disconnect",color=Brand.Danger)}}
                    }
                }
            }
            CrmCard{
                Text("Account setup",style=MaterialTheme.typography.titleMedium)
                Text("Use Meta developer credentials for the business account. Tokens are verified server-side and stored encrypted. Android never saves the token locally.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                OutlinedButton(onClick={ctx.startActivity(Intent(Intent.ACTION_VIEW,Uri.parse("https://developers.facebook.com/apps/")))}){Icon(Icons.Filled.OpenInNew,null);Text("Meta for Developers")}
            }
        }
    }
    if(editing.isNotBlank())AlertDialog(onDismissRequest={editing="";token="";readKey=""},title={Text("Connect $editing")},text={Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
        connected(editing)?.let{Text("Linked to ${it.optString("label")}. Saving will replace the current credentials.",style=MaterialTheme.typography.bodySmall,color=Brand.Warn)}
        Text(if(editing=="WhatsApp")"Use the Phone Number ID, not the mobile number." else "Use the Facebook Page ID and its page access token.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
        OutlinedTextField(asset,{asset=it.filter(Char::isDigit).take(32)},label={Text(if(editing=="WhatsApp")"Phone Number ID" else "Facebook Page ID")},modifier=Modifier.fillMaxWidth(),singleLine=true)
        OutlinedTextField(token,{token=it.take(4096)},label={Text(if(editing=="WhatsApp")"Access token" else "Page access token")},visualTransformation=PasswordVisualTransformation(),modifier=Modifier.fillMaxWidth(),singleLine=true)
        if(editing=="WhatsApp"){OutlinedTextField(relay,{relay=it.take(300)},label={Text("Receiver URL (optional)")},modifier=Modifier.fillMaxWidth(),singleLine=true);OutlinedTextField(readKey,{readKey=it.take(500)},label={Text("Receiver read key")},visualTransformation=PasswordVisualTransformation(),modifier=Modifier.fillMaxWidth(),singleLine=true)}
        Text("Verification sends no messages. Credentials are sent to your configured CRM server for verification.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
    }},confirmButton={Button(enabled=online&&asset.length>=5&&token.length>=15&&(relay.isBlank()||readKey.length>=32),onClick={val channel=editing;val payload=JSONObject().put("op","connect").put("data",JSONObject().put("channel",channel).put("asset",asset).put("token",token).put("relay",relay.trim().trimEnd('/')).put("readKey",readKey));vm.run{withContext(Dispatchers.IO){vm.api().crm(payload)};val snap=withContext(Dispatchers.IO){vm.api().crm(JSONObject().put("op","load"))};Profile.save(ctx,snap.optJSONObject("user"),snap.optJSONArray("channels"));editing="";token="";readKey="";vm.say("$channel verified and connected")}}){Text("Verify & connect")}},dismissButton={TextButton(onClick={editing="";token="";readKey=""}){Text("Cancel")}})
    if(disconnect.isNotBlank())AlertDialog(onDismissRequest={disconnect=""},title={Text("Disconnect $disconnect?")},text={Text("Stored credentials will be removed. Saved leads and conversations remain. Revoke Meta access separately.")},confirmButton={Button(onClick={val channel=disconnect;vm.run{withContext(Dispatchers.IO){vm.api().crm(JSONObject().put("op","disconnect").put("channel",channel))};val snap=withContext(Dispatchers.IO){vm.api().crm(JSONObject().put("op","load"))};Profile.save(ctx,snap.optJSONObject("user"),snap.optJSONArray("channels"));disconnect="";vm.say("$channel disconnected")}}){Text("Disconnect")}},dismissButton={TextButton(onClick={disconnect=""}){Text("Cancel")}})
}
