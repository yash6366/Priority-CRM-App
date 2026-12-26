package com.priority.crm.ui

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Message
import androidx.compose.material.icons.automirrored.filled.Notes
import androidx.compose.material.icons.automirrored.filled.PhoneCallback
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.priority.crm.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.util.UUID

private val LEAD_FIELDS=listOf("id","kind","rev","name","company","phone","email","city","service","channel","stage","value","owner","permission","archived","tags","custom")
private val TASK_FIELDS=listOf("id","kind","rev","title","due","done","lead","owner")
/** Copies only the fields the server accepts so retries compare deterministically. */
fun pick(src:JSONObject,keys:List<String>)=JSONObject().also{o->keys.forEach{k->if(src.has(k))o.put(k,src.get(k))}}
fun leadEdit(l:JSONObject)=pick(l,LEAD_FIELDS)
fun taskEdit(t:JSONObject,done:Boolean?=null)=pick(t,TASK_FIELDS).also{if(done!=null)it.put("done",done)}

@Composable
fun LeadRow(l:JSONObject,data:CrmData,selected:Boolean=false,onClick:()->Unit){
    ListRow(l.optString("name"),listOf(l.optString("service"),l.optString("company")).filter{it.isNotBlank()}.joinToString(" · "),
        modifier=Modifier.testTag("lead-row").then(if(selected)Modifier.background(Brand.Pale,MaterialTheme.shapes.medium) else Modifier),
        leading={Avatar(l.optString("name"),l.optString("channel"))},
        meta=data.ownerLabel(l.optString("owner"))+(if(l.optBoolean("pendingSync"))" · waiting to sync" else "")+(if(l.optBoolean("archived"))" · archived" else ""),
        trailing={StageBadge(l.optString("stage"),data.pipeline)},onClick=onClick)
}

@Composable
fun LeadsScreen(vm:CrmViewModel,nav:NavHostController){
    val data by vm.data.collectAsStateWithLifecycle()
    val access by vm.access.collectAsStateWithLifecycle()
    val loaded by vm.loaded.collectAsStateWithLifecycle()
    var query by rememberSaveable{mutableStateOf("")}
    var stage by rememberSaveable{mutableStateOf("All")}
    var owner by rememberSaveable{mutableStateOf("all")}
    var archived by rememberSaveable{mutableStateOf(false)}
    var selected by rememberSaveable{mutableStateOf<String?>(null)}
    var importLeads by remember{mutableStateOf(false)}
    val expanded=isExpanded()
    val list=remember(data,query,stage,owner,archived,access){
        data.leads.filter{l->
            l.optBoolean("archived")==archived &&
            (stage=="All"||l.optString("stage")==stage) &&
            (owner=="all"||l.optString("owner")==access.memberId) &&
            (query.isBlank()||listOf("name","phone","company","email","city","service","tags").any{l.optString(it).contains(query.trim(),true)})
        }
    }
    ScreenFrame(vm,nav,"Leads",subtitle="${list.size} shown · ${access.scopeLabel}",
        fab={if(access.can("leads","create"))ExtendedFloatingActionButton(onClick={nav.navigate(Routes.leadEdit())},icon={Icon(Icons.Filled.PersonAdd,null)},text={Text("New lead")},containerColor=Brand.Green,contentColor=androidx.compose.ui.graphics.Color.White,modifier=Modifier.testTag("fab-new-lead"))},
        actions={if(access.can("leads","create"))IconButton(onClick={importLeads=true},modifier=Modifier.testTag("import-leads")){Icon(Icons.Filled.FileUpload,"Import leads")};IconButton(onClick={nav.navigate(Routes.PIPELINE)}){Icon(Icons.Filled.ViewKanban,"Pipeline")}}){
        Row(Modifier.fillMaxSize()){
            Column(Modifier.weight(1f).fillMaxHeight()){
                Column(Modifier.padding(horizontal=16.dp,vertical=8.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                    Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
                        SearchField(query,{query=it},"Search leads",Modifier.weight(1f))
                        var open by remember{mutableStateOf(false)};val which=if(archived)"archived" else owner
                        Box{
                            FilledTonalIconButton(onClick={open=true},modifier=Modifier.size(52.dp).testTag("lead-filter"),colors=IconButtonDefaults.filledTonalIconButtonColors(containerColor=if(which=="all")androidx.compose.ui.graphics.Color.White else Brand.GreenDark,contentColor=if(which=="all")Brand.Ink else androidx.compose.ui.graphics.Color.White)){Icon(Icons.Filled.Tune,"Choose whose leads")}
                            DropdownMenu(open,{open=false}){listOf("all" to "All leads","mine" to "Assigned to me","archived" to "Archived").forEach{(key,label)->DropdownMenuItem(text={Text(label)},trailingIcon={if(key==which)Icon(Icons.Filled.Check,null,tint=Brand.Green)},onClick={open=false;archived=key=="archived";owner=if(key=="mine")"mine" else "all"})}}
                        }
                    }
                    val counts=remember(data,archived,owner,access){data.leads.filter{it.optBoolean("archived")==archived&&(owner=="all"||it.optString("owner")==access.memberId)}.groupingBy{it.optString("stage")}.eachCount()}
                    FilterRow(listOf("All" to "All · ${counts.values.sum()}")+data.pipeline.columns(data.leads).map{it to it+(counts[it]?.let{n->" · $n"}?:"")},stage,{stage=it})
                }
                when{
                    !loaded->LoadingState()
                    list.isEmpty()->EmptyState(Icons.Filled.People,if(data.leads.isEmpty())"No leads yet" else "No matching leads",
                        if(data.leads.isEmpty())"Leads you create or are assigned will appear here." else "Try a different search or filter."){
                        if(query.isNotEmpty()||stage!="All"||owner!="all"||archived)OutlinedButton(onClick={query="";stage="All";owner="all";archived=false}){Text("Clear filters")}
                    }
                    else->LazyColumn(contentPadding=PaddingValues(start=16.dp,end=16.dp,bottom=96.dp),verticalArrangement=Arrangement.spacedBy(8.dp),modifier=Modifier.testTag("lead-list")){
                        items(list,key={it.optString("id")}){l->LeadRow(l,data,expanded&&selected==l.optString("id")){
                            if(expanded)selected=l.optString("id") else nav.navigate(Routes.lead(l.optString("id")))
                        }}
                    }
                }
            }
            if(expanded){
                VerticalDivider(color=Brand.Line)
                Box(Modifier.weight(1.2f).fillMaxHeight()){
                    val l=selected?.let{data.byId[it]}
                    if(l==null)EmptyState(Icons.Filled.TouchApp,"Select a lead","Customer details and activity show here.")
                    else LeadDetail(vm,nav,l,data,access)
                }
            }
        }
    }
    if(importLeads)LeadImportDialog(vm){importLeads=false}
}

@Composable
fun LeadDetailRoute(vm:CrmViewModel,nav:NavHostController,id:String){
    val data by vm.data.collectAsStateWithLifecycle()
    val access by vm.access.collectAsStateWithLifecycle()
    val l=data.byId[id]
    ScreenFrame(vm,nav,l?.optString("name")?:"Lead",back=true,actions={
        if(l!=null&&access.can("leads","edit"))IconButton(onClick={nav.navigate(Routes.leadEdit(id))},modifier=Modifier.testTag("edit-lead")){Icon(Icons.Filled.Edit,"Edit lead")}
    }){
        if(l==null)EmptyState(Icons.Filled.PersonOff,"Lead not available","It may have been removed, reassigned outside your access, or not synced yet.")
        else LeadDetail(vm,nav,l,data,access)
    }
}

@OptIn(ExperimentalLayoutApi::class,ExperimentalMaterial3Api::class)
@Composable
fun LeadDetail(vm:CrmViewModel,nav:NavHostController,l:JSONObject,data:CrmData,access:Access){
    val ctx=LocalContext.current
    val id=l.optString("id")
    val status by vm.status.collectAsStateWithLifecycle()
    var dialog by remember(id){mutableStateOf("")}
    var history by remember(id){mutableStateOf<List<HistoryCall>>(emptyList())}
    var confirmArchive by remember(id){mutableStateOf(false)}
    var aiSummary by remember(id){mutableStateOf<JSONObject?>(null)}
    var aiFollowup by remember(id){mutableStateOf<JSONObject?>(null)}
    var aiBusy by remember(id){mutableStateOf(false)}
    val allowed=l.optString("permission")!="Opted out"&&!l.optBoolean("archived")
    val canEdit=access.can("leads","edit")
    fun requestLeadAi(action:String){
        if(aiBusy)return
        aiBusy=true
        vm.run{
            try{
                val result=withContext(Dispatchers.IO){vm.api().crm(JSONObject().put("op","ai").put("action",action).put("leadId",id))}
                if(action=="summarize_lead")aiSummary=result.optJSONObject("summary")?.let{JSONObject(it.toString()).put("_source",result.optString("source"))}
                if(action=="suggest_followup")aiFollowup=result.optJSONObject("suggestion")?.let{JSONObject(it.toString()).put("_source",result.optString("source"))}
            }finally{aiBusy=false}
        }
    }
    val permission=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){granted->
        if(granted)vm.run{history=withContext(Dispatchers.IO){Phone.history(ctx,l.optString("phone"))};if(history.isEmpty())vm.say("No calls with this number in the last 30 days")} else vm.say("Call history unavailable; log calls manually.")
    }
    val archived=l.optBoolean("archived");val hasPhone=l.optString("phone").isNotBlank()
    val canCall=hasPhone&&data.isModuleEnabled("calls")&&access.can("calls","create")
    val tasks=data.tasks.filter{it.optString("lead")==id}.sortedWith(compareBy({it.optBoolean("done")},{it.optLong("due")}))
    val events=remember(l,data){timeline(l,data)}
    var part by rememberSaveable(id){mutableStateOf("overview")}
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp).testTag("lead-detail"),verticalArrangement=Arrangement.spacedBy(12.dp)){
        CrmCard{
            Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(14.dp)){
                Avatar(l.optString("name"),l.optString("channel"),60)
                Column(Modifier.weight(1f)){
                    Text(l.optString("name"),style=MaterialTheme.typography.headlineSmall)
                    if(hasPhone)Text(l.optString("phone"),style=MaterialTheme.typography.bodyLarge,color=Brand.Ink)
                    listOf(l.optString("company"),l.optString("city")).filter{it.isNotBlank()}.joinToString(" · ").let{if(it.isNotBlank())Text(it,style=MaterialTheme.typography.bodyMedium,color=Brand.Sub)}
                }
            }
            FlowRow(Modifier.padding(top=12.dp),horizontalArrangement=Arrangement.spacedBy(6.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                StageBadge(l.optString("stage"),data.pipeline)
                if(l.optString("service").isNotBlank())Pill(l.optString("service"),Brand.Slate,Brand.SlateBg)
                if(l.optDouble("value",0.0)>0)Pill(money(l.optDouble("value")),Brand.GreenDark,Brand.Pale)
                if(archived)Pill("Archived",Brand.Sub,Brand.Chip)
                if(l.optString("permission")=="Opted out")Pill("Opted out. Do not contact",Brand.Danger,Brand.DangerBg)
                if(l.optBoolean("pendingSync"))Pill("Waiting to sync",Brand.Warn,Brand.WarnBg)
            }
            if(!archived)Row(Modifier.fillMaxWidth().padding(top=14.dp)){
                if(canCall)QuickAction(Icons.Filled.Call,"Call",Modifier.weight(1f).testTag("lead-call-now"),main=true,enabled=allowed){dialog="dial"}
                if(data.isModuleEnabled("inbox")&&access.can("inbox","read")&&l.optString("channel")!="Other"&&data.messages[id]!=null)QuickAction(Icons.AutoMirrored.Filled.Message,"Message",Modifier.weight(1f)){nav.navigate(Routes.thread(id))}
                if(data.isModuleEnabled("tasks")&&access.can("tasks","create"))QuickAction(Icons.Filled.EventAvailable,"Follow-up",Modifier.weight(1f)){nav.navigate(Routes.taskEdit(lead=id))}
                if(data.isModuleEnabled("leads")&&access.can("leads","create"))QuickAction(Icons.AutoMirrored.Filled.Notes,"Note",Modifier.weight(1f).testTag("add-note")){dialog="note"}
                if(data.isModuleEnabled("calls")&&access.can("calls","create"))QuickAction(Icons.AutoMirrored.Filled.PhoneCallback,"Log call",Modifier.weight(1f)){dialog="call"}
            }
        }
        CallTasks(vm,data,id)
        SectionTabs(listOfNotNull("overview" to "Overview",if(data.isModuleEnabled("calls")&&access.can("calls","read"))"calls" to "Calls" else null,"activity" to "Activity","details" to "Details"),part){part=it}
        if(part=="overview"){
            SectionTitle("Follow-ups"){if(access.can("tasks","create")&&data.isModuleEnabled("tasks"))TextButton(onClick={nav.navigate(Routes.taskEdit(lead=id))}){Text("Add")}}
            if(tasks.none{!it.optBoolean("done")})CrmCard{Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){Icon(Icons.Filled.EventAvailable,null,tint=Brand.Sub);Text("Nothing planned. Add a follow-up so this customer is not forgotten.",style=MaterialTheme.typography.bodyMedium,color=Brand.Sub)}}
            tasks.filter{!it.optBoolean("done")}.forEach{t->TaskRow(t,data,access.can("tasks","edit"),{vm.queue(taskEdit(t,done=it),done=if(it)"Follow-up completed" else "Follow-up reopened")}){nav.navigate(Routes.taskEdit(t.optString("id")))}}
            if(canEdit&&!archived)CrmCard{
                Text("Move to stage",style=MaterialTheme.typography.titleSmall)
                FilterRow(data.pipeline.columns(listOf(l)).map{it to it},l.optString("stage"),{s->if(s!=l.optString("stage"))StageRules.problem(data.studioConfig,l,s)?.let(vm::say)?:vm.queue(leadEdit(l).put("stage",s),done="Moved to $s")},Modifier.padding(top=4.dp))
            }
            SectionTitle("Latest activity"){if(events.size>3)TextButton(onClick={part="activity"}){Text("See all")}}
            CrmCard{events.take(3).let{few->few.forEachIndexed{i,e->TimelineEntry(e.icon,e.tint,e.title,e.body,e.time,i==few.lastIndex,e.open?.let{route->{nav.navigate(route)}})}}}
            if(!l.optBoolean("pendingSync")||l.optInt("rev")>0)LeadStatusCard(vm,nav,id)
            if(data.isModuleEnabled("ai")&&!l.optBoolean("archived"))CrmCard{
                Row(verticalAlignment=Alignment.CenterVertically){Icon(Icons.Filled.AutoAwesome,null,tint=Brand.Purple);Spacer(Modifier.width(8.dp));Text("AI assistance",style=MaterialTheme.typography.titleSmall)}
                Text("Create an editable summary or follow-up draft from this lead’s CRM history.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                FlowRow(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    Button(enabled=!aiBusy,onClick={requestLeadAi("summarize_lead")}){Text(if(aiBusy)"Working…" else "Conversation summary")}
                    OutlinedButton(enabled=!aiBusy,onClick={requestLeadAi("suggest_followup")}){Text("Follow-up draft")}
                }
                aiSummary?.let{s->
                    HorizontalDivider(color=Brand.Line)
                    Text(if(s.optString("_source")=="ai")"AI-generated summary" else "Context summary",style=MaterialTheme.typography.labelMedium,color=Brand.Sub)
                    listOf("Requirements" to "requirements","History" to "history","Objections" to "objections","Discussion" to "discussionPoints","Pending actions" to "pendingActions","Next steps" to "nextSteps").forEach{(label,key)->
                        val value=s.optString(key)
                        if(value.isNotBlank())Column{Text(label,style=MaterialTheme.typography.labelMedium);Text(value,style=MaterialTheme.typography.bodySmall,color=Brand.Sub)}
                    }
                }
                aiFollowup?.let{s->
                    HorizontalDivider(color=Brand.Line)
                    Text(if(s.optString("_source")=="ai")"AI-generated draft · review before sending" else "Template draft · review before sending",style=MaterialTheme.typography.labelMedium,color=Brand.Sub)
                    KeyValue("Suggested timing",s.optString("suggestedTiming"));KeyValue("Next action",s.optString("nextAction"))
                    var message by remember(id,s.optString("message")){mutableStateOf(s.optString("message"))}
                    OutlinedTextField(message,{message=it.take(1800)},label={Text("Editable message")},modifier=Modifier.fillMaxWidth().testTag("ai-followup-message"),minLines=3)
                    Text("Review and edit before sending in Inbox or WhatsApp.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                }
            }
        }
        if(part=="calls"){
            if(data.calls.none{it.optString("lead")==id})EmptyState(Icons.Filled.Call,"No calls yet",if(canCall)"Press Call above. The call and its recording appear here." else "Calls with this customer appear here.") else CallHistory(vm,nav,data,id)
        }
        if(part=="activity")CrmCard{events.forEachIndexed{i,e->TimelineEntry(e.icon,e.tint,e.title,e.body,e.time,i==events.lastIndex,e.open?.let{route->{nav.navigate(route)}})}}
        if(part=="details"){
            CrmCard{
                KeyValue("Phone",l.optString("phone"));KeyValue("Email",l.optString("email"));KeyValue("Company",l.optString("company"));KeyValue("City",l.optString("city"))
                KeyValue("Channel",l.optString("channel"));KeyValue("Messaging",l.optString("permission"));KeyValue("Tags",l.optString("tags"));KeyValue("Created",stamp(l.optLong("created")))
            }
            // Reassignment
            CrmCard{
                Text("Assigned to",style=MaterialTheme.typography.titleSmall)
                Spacer(Modifier.height(6.dp))
                OwnerPicker(data.owners,l.optString("owner"),{o->if(o!=l.optString("owner"))vm.queue(leadEdit(l).put("owner",o),done="Reassigned to "+data.ownerLabel(o))},enabled=canEdit&&!l.optBoolean("archived"))
                if(!canEdit)Text("Your access does not allow editing this lead.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
            }
            val customObj=l.optJSONObject("custom")
            if(data.leadCustomFields.isNotEmpty()&&customObj!=null){
                val shown=data.leadCustomFields.mapNotNull{f->
                    val k=f.optString("key"); val lbl=f.optString("label")
                    val v=customObj.opt(k)
                    val str=when(v){
                        is org.json.JSONArray->(0 until v.length()).map{v.optString(it)}.filter{it.isNotBlank()}.joinToString(", ")
                        null,JSONObject.NULL->""
                        else->v.toString()
                    }
                    if(str.isBlank()||str=="false") null else "$lbl: $str"
                }
                if(shown.isNotEmpty())CrmCard{
                    Text("Custom fields",style=MaterialTheme.typography.titleSmall)
                    Spacer(Modifier.height(4.dp))
                    shown.forEach{Text(it,style=MaterialTheme.typography.bodySmall)}
                }
            }
            val hist=l.optJSONArray("stageHistory")
            if(hist!=null&&hist.length()>0)CrmCard{
                Text("Stage history",style=MaterialTheme.typography.titleSmall)
                Spacer(Modifier.height(4.dp))
                val startIdx=(hist.length()-5).coerceAtLeast(0)
                (startIdx until hist.length()).forEach{i->
                    val h=hist.optJSONObject(i)
                    if(h!=null){
                        val from=(if(h.isNull("from"))"" else h.optString("from")); val to=h.optString("to"); val by=h.optString("byName","User")
                        Text((if(from.isNotBlank())"$from → " else "")+"$to · $by",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                    }
                }
            }
            tasks.filter{it.optBoolean("done")}.let{done->if(done.isNotEmpty()){SectionTitle("Finished follow-ups");done.take(10).forEach{t->TaskRow(t,data,access.can("tasks","edit"),{vm.queue(taskEdit(t,done=it),done="Follow-up reopened")}){nav.navigate(Routes.taskEdit(t.optString("id")))}}}}
            if(access.can("leads","delete"))TextButton(onClick={confirmArchive=true}){Icon(if(l.optBoolean("archived"))Icons.Filled.Unarchive else Icons.Filled.Archive,null);Spacer(Modifier.width(6.dp));Text(if(l.optBoolean("archived"))"Restore lead" else "Archive lead")}
        }
        Spacer(Modifier.height(24.dp))
    }
    if(dialog=="dial")ModalBottomSheet(onDismissRequest={dialog=""},containerColor=androidx.compose.ui.graphics.Color.White,sheetState=rememberModalBottomSheetState(skipPartiallyExpanded=true)){
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(start=20.dp,end=20.dp,bottom=28.dp).testTag("dial-sheet"),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
                Avatar(l.optString("name"),size=48);Column{Text("Call "+l.optString("name"),style=MaterialTheme.typography.titleLarge);Text(l.optString("phone"),color=Brand.Sub)}
            }
            DialOptions(vm,data,l.optString("phone"),allowed){sim,agreed->vm.placeCall(id,l.optString("phone"),sim,agreed){dialog=""}}
            if(BuildConfig.CALL_LOG_ENABLED)TextButton(onClick={
                if(ctx.checkSelfPermission(Manifest.permission.READ_CALL_LOG)==PackageManager.PERMISSION_GRANTED)vm.run{history=withContext(Dispatchers.IO){Phone.history(ctx,l.optString("phone"))};if(history.isEmpty())vm.say("No calls with this number in the last 30 days")}
                else permission.launch(Manifest.permission.READ_CALL_LOG)
            }){Icon(Icons.Filled.History,null,modifier=Modifier.size(18.dp));Spacer(Modifier.width(8.dp));Text("Calls with this number on this phone")}
            history.forEach{h->
                Row(verticalAlignment=Alignment.CenterVertically){
                    Text(stamp(h.date)+" · ${h.direction} · ${h.outcome} · ${h.duration}s",style=MaterialTheme.typography.bodySmall,modifier=Modifier.weight(1f))
                    TextButton(onClick={
                        val stable=UUID.nameUUIDFromBytes((vm.session.value!!.identity+id+h.date+h.direction).toByteArray()).toString()
                        vm.queue(JSONObject().put("id",stable).put("kind","call").put("lead",id).put("direction",h.direction).put("outcome",h.outcome).put("minutes",h.duration/60.0).put("note","Device history: "+stamp(h.date)).put("at",h.date).put("created",h.date),done="Call imported")
                    }){Text("Import")}
                }
            }
        }
    }
    if(confirmArchive)ConfirmDialog(if(l.optBoolean("archived"))"Restore this lead?" else "Archive this lead?","Archived leads are hidden from lists and outbound contact is disabled. The record and its history are kept.",
        if(l.optBoolean("archived"))"Restore" else "Archive",!l.optBoolean("archived"),{vm.queue(leadEdit(l).put("archived",!l.optBoolean("archived")),done=if(l.optBoolean("archived"))"Restored" else "Archived")},{confirmArchive=false})
    if(dialog=="note")NoteDialog({dialog=""}){body->vm.queue(after={dialog=""},row=JSONObject().put("id",UUID.randomUUID().toString()).put("kind","note").put("lead",id).put("body",body),done="Note added")}
    if(dialog=="call")LogCallDialog({dialog=""}){dir,outcome,secs,note->
        vm.queue(JSONObject().put("id",UUID.randomUUID().toString()).put("kind","call").put("lead",id).put("direction",dir).put("outcome",outcome).put("minutes",secs/60.0).put("note",note),done="Call logged"){dialog=""}
    }
}

data class Event(val icon:androidx.compose.ui.graphics.vector.ImageVector,val tint:androidx.compose.ui.graphics.Color,val title:String,val body:String,val time:Long,val open:String?=null)
/** Customer activity history: calls, notes, messages, follow-ups and workflow records, newest first. */
fun timeline(l:JSONObject,data:CrmData):List<Event>{
    val id=l.optString("id")
    val out=mutableListOf<Event>()
    data.calls.filter{it.optString("lead")==id}.forEach{c->out+=Event(Icons.Filled.Call,Brand.Purple,c.optString("direction")+" call · "+c.optString("outcome"),listOf(c.optString("note"),c.optString("agent").let{a->if(a.isBlank())"" else "by $a"}).filter{it.isNotBlank()}.joinToString(" — "),c.optLong("created"),Routes.call(c.optString("id")))}
    data.notes.filter{it.optString("lead")==id}.forEach{n->out+=Event(Icons.AutoMirrored.Filled.Notes,Brand.Warn,"Internal note"+(n.optString("authorName").let{if(it.isBlank())"" else " · $it"}),n.optString("body"),n.optLong("created"))}
    data.messages[id].orEmpty().take(30).forEach{m->out+=Event(Icons.AutoMirrored.Filled.Message,Brand.channel(l.optString("channel")),if(m.optString("dir")=="in")"Received" else "Replied",m.optString("body"),m.optLong("created"),Routes.thread(id))}
    data.tasks.filter{it.optString("lead")==id}.forEach{t->out+=Event(if(t.optBoolean("done"))Icons.Filled.TaskAlt else Icons.Filled.Event,Brand.Green,(if(t.optBoolean("done"))"Follow-up done · " else "Follow-up · ")+t.optString("title"),"Due "+stamp(t.optLong("due")),t.optLong("created").takeIf{it>0}?:t.optLong("due"),Routes.taskEdit(t.optString("id")))}
    data.workitems.filter{it.optString("lead")==id}.forEach{w->out+=Event(Icons.Filled.ViewKanban,Brand.Blue,"Workflow · "+w.optString("title"),w.optString("stage"),w.optLong("created"),Routes.entry(w.optString("board"),w.optString("id")))}
    if(l.optLong("created")>0)out+=Event(Icons.Filled.PersonAdd,Brand.Sub,"Lead added",l.optString("channel"),l.optLong("created"))
    return out.sortedByDescending{it.time}
}

/** Stays open until the note is stored, so that a failure does not lose what was typed. */
@Composable
fun NoteDialog(onClose:()->Unit,onSave:(String)->Unit){
    var body by remember{mutableStateOf("")}
    AlertDialog(onDismissRequest=onClose,title={Text("Internal note")},text={Field(body,{if(it.length<=5000)body=it},"Visible to colleagues with access",lines=4,modifier=Modifier.testTag("note-body"))},
        confirmButton={Button(enabled=body.isNotBlank(),onClick={onSave(body.trim())},modifier=Modifier.testTag("note-save")){Text("Save note")}},dismissButton={TextButton(onClick=onClose){Text("Cancel")}})
}

@Composable
fun LogCallDialog(onClose:()->Unit,onSave:(String,String,Long,String)->Unit){
    var outcome by remember{mutableStateOf("Connected")}
    var minutes by remember{mutableStateOf("")}
    var direction by remember{mutableStateOf("Outgoing")}
    var note by remember{mutableStateOf("")}
    AlertDialog(onDismissRequest=onClose,title={Text("Log call")},text={Column(verticalArrangement=Arrangement.spacedBy(8.dp)){
        FilterRow(listOf("Outgoing" to "Outgoing","Incoming" to "Incoming"),direction,{direction=it})
        FilterRow(listOf("Connected","Not answered","Busy","Callback requested","Wrong number").map{it to it},outcome,{outcome=it})
        Field(outcome,{outcome=it.take(200)},"Outcome")
        Field(minutes,{minutes=it.filter{c->c.isDigit()||c=='.'}},"Duration (minutes)",number=true)
        Field(note,{note=it.take(2500)},"Call notes",lines=3)
    }},confirmButton={Button(enabled=outcome.isNotBlank(),onClick={onSave(direction,outcome.trim(),((minutes.toDoubleOrNull()?:0.0).coerceIn(0.0,1440.0)*60).toLong(),note.trim())}){Text("Save")}},
        dismissButton={TextButton(onClick=onClose){Text("Cancel")}})
}

@Composable
fun LeadEditScreen(vm:CrmViewModel,nav:NavHostController,id:String?){
    val data by vm.data.collectAsStateWithLifecycle()
    val access by vm.access.collectAsStateWithLifecycle()
    val record=id?.let{data.byId[it]}?:JSONObject()
    val key=record.optString("id","new")+record.optInt("rev")
    var name by remember(key){mutableStateOf(record.optString("name"))}
    var phone by remember(key){mutableStateOf(record.optString("phone"))}
    var company by remember(key){mutableStateOf(record.optString("company"))}
    var email by remember(key){mutableStateOf(record.optString("email"))}
    var city by remember(key){mutableStateOf(record.optString("city"))}
    var service by remember(key){mutableStateOf(record.optString("service",data.profile?.optJSONArray("services")?.optString(0)?:"General enquiry"))}
    var value by remember(key){mutableStateOf(record.optDouble("value",0.0).let{if(it==0.0)"" else money(it).replace(",","")})}
    var channel by remember(key){mutableStateOf(record.optString("channel","Other"))}
    var stage by remember(key){mutableStateOf(record.optString("stage",data.pipeline.first))}
    var permission by remember(key){mutableStateOf(record.optString("permission","Unknown"))}
    var tags by remember(key){mutableStateOf(record.optString("tags"))}
    val defaultOwner=if(access.owner)"me" else access.memberId
    var owner by remember(key){mutableStateOf(record.optString("owner",defaultOwner))}
    var confirmOptIn by remember(key){mutableStateOf(false)}
    var error by remember(key){mutableStateOf<String?>(null)}
    val customState=remember(key){
        val obj=record.optJSONObject("custom")
        mutableStateMapOf<String,String>().also{m->
            data.leadCustomFields.forEach{f->
                val k=f.optString("key")
                val v=obj?.opt(k)
                m[k]=when(v){
                    is org.json.JSONArray->(0 until v.length()).map{v.optString(it)}.joinToString(", ")
                    null,JSONObject.NULL->""
                    else->v.toString()
                }
            }
        }
    }
    val creating=!record.has("id")
    val synced=record.has("remote")
    // A new lead may only be created inside the employee's own scope (server enforces the same rule).
    val ownerChoices=if(creating&&access.scope=="own")data.owners.filter{it.first==defaultOwner}.ifEmpty{listOf(defaultOwner to "Me")} else data.owners
    ScreenFrame(vm,nav,if(creating)"New lead" else "Edit lead",back=true){
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp).widthIn(max=640.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            FormSection("Customer"){
                Field(name,{name=it.take(150)},"Name *",modifier=Modifier.testTag("lead-name"))
                Field(phone,{phone=it},"Phone",phone=true,enabled=!(synced&&channel=="WhatsApp"),modifier=Modifier.testTag("lead-phone"))
                Field(email,{email=it},"Email");Field(company,{company=it},"Company");Field(city,{city=it},"City")
            }
            FormSection("Opportunity"){
                Field(service,{service=it},"Service *")
                Field(value,{value=it.filter{c->c.isDigit()||c=='.'}},"Value",number=true)
                Text("Stage",style=MaterialTheme.typography.labelMedium,color=Brand.Sub);FilterRow(data.pipeline.columns(listOf(record)).map{it to it},stage,{stage=it})
                OwnerPicker(ownerChoices,owner,{owner=it})
                Field(tags,{tags=it},"Tags")
            }
            FormSection("Channel & consent"){
                FilterRow(listOf("Other","WhatsApp","Facebook","Instagram").map{it to it},channel,{if(!synced)channel=it})
                FilterRow(listOf("Unknown","Opted in","Opted out").map{it to it},permission,{permission=it;confirmOptIn=false})
                if(permission=="Opted in"&&record.optString("permission")!="Opted in")CheckRow(confirmOptIn,{confirmOptIn=it},"Customer explicitly agreed to receive messages.")
            }
            if(data.leadCustomFields.isNotEmpty())FormSection("Custom fields"){
                data.leadCustomFields.forEach{f->
                    val k=f.optString("key"); val lbl=f.optString("label")+(if(f.optBoolean("required"))" *" else "")
                    val fType=f.optString("type","Text"); val cur=customState[k].orEmpty()
                    when(fType){
                        "Checkbox"->CheckRow(cur=="true",{customState[k]=it.toString()},lbl)
                        "Dropdown"->{
                            val optsArr=f.optJSONArray("options")
                            val opts=if(optsArr!=null)(0 until optsArr.length()).map{optsArr.optString(it)} else emptyList()
                            Text(lbl,style=MaterialTheme.typography.labelMedium,color=Brand.Sub)
                            FilterRow(opts.map{it to it},cur,{customState[k]=it})
                        }
                        "Notes"->Field(cur,{customState[k]=it},lbl,lines=3)
                        "Number","Currency"->Field(cur,{customState[k]=it.filter{c->c.isDigit()||c=='.'||c=='-'}},lbl,number=true)
                        "Phone"->Field(cur,{customState[k]=it},lbl,phone=true)
                        else->Field(cur,{customState[k]=it},lbl)
                    }
                }
            }
            if(error!=null)Text(error!!,color=Brand.Danger)
            Button(enabled=name.isNotBlank()&&service.isNotBlank()&&(permission!="Opted in"||record.optString("permission")=="Opted in"||confirmOptIn),modifier=Modifier.fillMaxWidth().height(48.dp).testTag("lead-save"),onClick={
                try{
                    val n=if(phone.isBlank())"" else Rules.phone(phone)
                    if(n.isNotEmpty())data.leads.firstOrNull{it.optString("id")!=record.optString("id")&&Rules.matchIndian(it.optString("phone"),n)}?.let{throw IllegalArgumentException("This number is already in Leads (${it.optString("name")}).")}
                    if(email.isNotBlank())require(android.util.Patterns.EMAIL_ADDRESS.matcher(email.trim()).matches()){"Enter a valid email address"}
                    val amount=if(value.isBlank())0.0 else value.toDoubleOrNull()?:throw IllegalArgumentException("Check value")
                    require(amount.isFinite()&&amount in 0.0..1e9){"Check value"}
                    val customOut=JSONObject()
                    data.leadCustomFields.forEach{f->
                        val k=f.optString("key"); val lbl=f.optString("label"); val fType=f.optString("type","Text")
                        val raw=customState[k].orEmpty().trim()
                        if(f.optBoolean("required")){
                            if(fType=="Checkbox") require(raw=="true"){"$lbl must be checked."}
                            else require(raw.isNotEmpty()){"$lbl is required."}
                        }
                        when(fType){
                            "Checkbox"->customOut.put(k,raw=="true")
                            "MultiSelect"->customOut.put(k,org.json.JSONArray(raw.split(",").map{it.trim()}.filter{it.isNotEmpty()}))
                            else->{
                                if(raw.isNotEmpty()&&(fType=="Number"||fType=="Currency")) require(raw.toDoubleOrNull()!=null){"$lbl must be a valid number."}
                                if(raw.isNotEmpty()&&fType=="Email") require(android.util.Patterns.EMAIL_ADDRESS.matcher(raw).matches()){"$lbl must be a valid email."}
                                customOut.put(k,raw)
                            }
                        }
                    }
                    val out=(if(creating)JSONObject().put("id",UUID.randomUUID().toString()).put("kind","lead") else leadEdit(record))
                        .put("name",name.trim()).put("phone",n).put("company",company.trim()).put("email",email.trim()).put("city",city.trim()).put("service",service.trim())
                        .put("value",amount).put("channel",channel).put("stage",stage).put("permission",permission).put("owner",owner).put("tags",tags.trim()).put("archived",record.optBoolean("archived"))
                        .put("custom",customOut)
                    if(creating||record.optString("stage")!=stage)StageRules.problem(data.studioConfig,out,stage)?.let{throw IllegalArgumentException(it)}
                    vm.queue(out,done=if(creating)"Lead created" else "Lead updated"){nav.popBackStack();if(creating)nav.navigate(Routes.lead(out.getString("id")))}
                }catch(e:Exception){error=e.message?:"Check the form"}
            }){Text(if(creating)"Create lead" else "Save changes")}
            Text("Saved to this phone immediately and synced to the shared CRM.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
        }
    }
}

@Composable
fun TaskRow(t:JSONObject,data:CrmData,canEdit:Boolean,onToggle:(Boolean)->Unit,onClick:()->Unit){
    val due=t.optLong("due");val done=t.optBoolean("done")
    val overdue=!done&&due in 1 until startOfToday()
    ListRow(t.optString("title"),listOfNotNull(data.leadName(t.optString("lead")),data.ownerLabel(t.optString("owner"))).joinToString(" · "),
        modifier=Modifier.testTag("task-row"),
        leading={Checkbox(done,{if(canEdit)onToggle(it)},enabled=canEdit,modifier=Modifier.testTag("task-done"))},
        meta=when_(due)+(if(t.optBoolean("pendingSync"))" · waiting to sync" else ""),
        trailing={if(overdue)Pill("Overdue",Brand.Danger,Brand.DangerBg) else if(done)Pill("Done",Brand.Green,Brand.Pale)},onClick=onClick)
}

@Composable
fun TasksScreen(vm:CrmViewModel,nav:NavHostController){
    val data by vm.data.collectAsStateWithLifecycle()
    val access by vm.access.collectAsStateWithLifecycle()
    var filter by rememberSaveable{mutableStateOf("open")}
    var mine by rememberSaveable{mutableStateOf(false)}
    val today=startOfToday();val tomorrow=today+86_400_000L
    val list=data.tasks.filter{t->
        (!mine||t.optString("owner")==access.memberId) && when(filter){
            "overdue"->!t.optBoolean("done")&&t.optLong("due")<today
            "today"->!t.optBoolean("done")&&t.optLong("due") in today until tomorrow
            "upcoming"->!t.optBoolean("done")&&t.optLong("due")>=tomorrow
            "done"->t.optBoolean("done")
            else->!t.optBoolean("done")
        }
    }.let{if(filter=="done")it.sortedByDescending{t->t.optLong("due")} else it}
    ScreenFrame(vm,nav,"Follow-ups",subtitle="${data.tasks.count{!it.optBoolean("done")}} open",back=true,
        fab={if(access.can("tasks","create"))ExtendedFloatingActionButton(onClick={nav.navigate(Routes.taskEdit())},icon={Icon(Icons.Filled.Add,null)},text={Text("Follow-up")},containerColor=Brand.Green,contentColor=androidx.compose.ui.graphics.Color.White)}){
        Column(Modifier.padding(horizontal=16.dp,vertical=8.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            FilterRow(listOf("open" to "Open","overdue" to "Overdue","today" to "Today","upcoming" to "Upcoming","done" to "Done"),filter,{filter=it})
            FilterRow(listOf(false to "Everyone's",true to "Assigned to me"),mine,{mine=it})
        }
        if(list.isEmpty())EmptyState(Icons.Filled.EventAvailable,"No follow-ups here","Follow-ups you add from a lead or this screen appear here.")
        else LazyColumn(contentPadding=PaddingValues(start=16.dp,end=16.dp,bottom=96.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            items(list,key={it.optString("id")}){t->TaskRow(t,data,access.can("tasks","edit"),{vm.queue(taskEdit(t,done=it),done=if(it)"Follow-up completed" else "Follow-up reopened")}){nav.navigate(Routes.taskEdit(t.optString("id")))}}
        }
    }
}

@Composable
fun TaskEditScreen(vm:CrmViewModel,nav:NavHostController,id:String?,leadId:String?){
    val data by vm.data.collectAsStateWithLifecycle()
    val access by vm.access.collectAsStateWithLifecycle()
    val record=id?.let{data.byId[it]}
    val creating=record==null
    val key=(id?:"new")+(record?.optInt("rev")?:0)
    val defaultOwner=leadId?.let{data.byId[it]?.optString("owner")}?:(if(access.owner)"me" else access.memberId)
    var title by remember(key){mutableStateOf(record?.optString("title").orEmpty())}
    var due by remember(key){mutableStateOf<Long?>(record?.optLong("due")?:(startOfToday()+86_400_000L+10*3_600_000L))}
    var lead by remember(key){mutableStateOf(record?.optString("lead")?:leadId.orEmpty())}
    var owner by remember(key){mutableStateOf(record?.optString("owner")?:defaultOwner)}
    var done by remember(key){mutableStateOf(record?.optBoolean("done")==true)}
    var pickLead by remember{mutableStateOf(false)}
    var confirmDelete by remember{mutableStateOf(false)}
    val canEdit=if(creating)access.can("tasks","create") else access.can("tasks","edit")
    ScreenFrame(vm,nav,if(creating)"New follow-up" else "Follow-up",back=true,actions={
        if(!creating&&access.can("tasks","delete"))IconButton(onClick={confirmDelete=true}){Icon(Icons.Filled.Delete,"Delete follow-up")}
    }){
        if(id!=null&&record==null){EmptyState(Icons.Filled.EventBusy,"Follow-up not available","It may have been deleted or is outside your access.");return@ScreenFrame}
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp).widthIn(max=640.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            Field(title,{title=it.take(200)},"What needs to happen? *",enabled=canEdit,modifier=Modifier.testTag("task-title"))
            DateTimeField("Due",due,{due=it})
            Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                listOf("+1 hour" to 3_600_000L,"Tomorrow" to 86_400_000L,"+3 days" to 3*86_400_000L,"+1 week" to 7*86_400_000L).forEach{(label,ms)->
                    AssistChip(onClick={due=if(label=="+1 hour")System.currentTimeMillis()+ms else (due?:System.currentTimeMillis())+ms},label={Text(label)})
                }
            }
            OutlinedCard(onClick={pickLead=true},modifier=Modifier.fillMaxWidth(),shape=RoundedCornerShape(12.dp)){
                Row(Modifier.padding(14.dp),verticalAlignment=Alignment.CenterVertically){
                    Icon(Icons.Filled.Person,null,tint=Brand.Sub);Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)){Text("Customer",style=MaterialTheme.typography.labelSmall,color=Brand.Sub);Text(data.leadName(lead)?:"No customer linked")}
                    if(lead.isNotEmpty())IconButton(onClick={lead=""}){Icon(Icons.Filled.Close,"Unlink customer")}
                }
            }
            OwnerPicker(if(access.scope=="own"&&creating)data.owners.filter{it.first==owner} else data.owners,owner,{owner=it},enabled=canEdit)
            CheckRow(done,{done=it},"Completed",enabled=canEdit)
            Button(enabled=canEdit&&title.isNotBlank()&&due!=null,modifier=Modifier.fillMaxWidth().height(48.dp).testTag("task-save"),onClick={
                val out=(record?.let{taskEdit(it)}?:JSONObject().put("id",UUID.randomUUID().toString()).put("kind","task"))
                    .put("title",title.trim()).put("due",due!!).put("done",done).put("lead",lead).put("owner",owner)
                vm.queue(out,done=if(creating)"Follow-up scheduled" else "Follow-up updated"){nav.popBackStack()}
            }){Text(if(creating)"Schedule follow-up" else "Save")}
        }
    }
    if(pickLead)LeadPicker(data,{pickLead=false}){lead=it}
    if(confirmDelete&&record!=null)ConfirmDialog("Delete follow-up?","This removes the follow-up for everyone.","Delete",true,{vm.remove(record){nav.popBackStack()}},{confirmDelete=false})
}

@Composable
fun LeadPicker(data:CrmData,onClose:()->Unit,onPick:(String)->Unit){
    var q by remember{mutableStateOf("")}
    AlertDialog(onDismissRequest=onClose,title={Text("Choose customer")},text={Column(verticalArrangement=Arrangement.spacedBy(8.dp)){
        SearchField(q,{q=it},"Search customers")
        LazyColumn(Modifier.heightIn(max=360.dp)){items(data.leads.filter{!it.optBoolean("archived")&&(q.isBlank()||(it.optString("name")+it.optString("phone")).contains(q,true))}.take(100),key={it.optString("id")}){l->
            ListItem(headlineContent={Text(l.optString("name"))},supportingContent={Text(l.optString("phone"))},modifier=Modifier.fillMaxWidth().clickable{onPick(l.optString("id"));onClose()})
        }}
    }},confirmButton={TextButton(onClick=onClose){Text("Close")}})
}

@Composable
fun PipelineScreen(vm:CrmViewModel,nav:NavHostController){
    val data by vm.data.collectAsStateWithLifecycle()
    val access by vm.access.collectAsStateWithLifecycle()
    ScreenFrame(vm,nav,"Pipeline",subtitle=access.scopeLabel,back=true){
        LazyRow(contentPadding=PaddingValues(16.dp),horizontalArrangement=Arrangement.spacedBy(12.dp),modifier=Modifier.fillMaxSize()){
            items(data.pipeline.columns(data.leads.filter{!it.optBoolean("archived")})){stage->
                val group=data.leads.filter{!it.optBoolean("archived")&&it.optString("stage")==stage}
                Column(Modifier.width(280.dp).fillMaxHeight().background(androidx.compose.ui.graphics.Color(0xffedf1f5),RoundedCornerShape(14.dp)).padding(10.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                    Row(verticalAlignment=Alignment.CenterVertically){StageBadge(stage,data.pipeline);Spacer(Modifier.width(8.dp));Text("${group.size} · "+money(group.sumOf{it.optDouble("value",0.0)}),style=MaterialTheme.typography.labelMedium,color=Brand.Sub)}
                    LazyColumn(verticalArrangement=Arrangement.spacedBy(8.dp)){
                        items(group,key={it.optString("id")}){l->
                            CrmCard(onClick={nav.navigate(Routes.lead(l.optString("id")))}){
                                Text(l.optString("name"),style=MaterialTheme.typography.titleSmall,maxLines=1,overflow=TextOverflow.Ellipsis)
                                Text(l.optString("service"),style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                                Text(data.ownerLabel(l.optString("owner")),style=MaterialTheme.typography.labelSmall,color=Brand.Sub)
                            }
                        }
                    }
                }
            }
        }
    }
}
