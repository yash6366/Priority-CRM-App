package com.priority.crm.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.selection.selectable
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.priority.crm.*
import kotlinx.coroutines.CancellationException
import org.json.JSONObject

/** The Super Admin's view: every business with its admins. New businesses, admins and their codes start here. */
@Composable
private fun AdminOfBusinesses(vm:CrmViewModel,online:Boolean){
    data class Ask(val business:String,val title:String,val member:String,val name:String,val email:String)
    var rows by remember{mutableStateOf<List<JSONObject>>(emptyList())};var attempt by remember{mutableIntStateOf(0)};var error by remember{mutableStateOf("")}
    var ask by remember{mutableStateOf<Ask?>(null)};var code by remember{mutableStateOf("")};var create by remember{mutableStateOf(false)};var stop by remember{mutableStateOf<JSONObject?>(null)}
    val busy by vm.busy.collectAsStateWithLifecycle()
    LaunchedEffect(online,attempt){if(online)try{error="";rows=vm.voiceCall{it.crm(JSONObject().put("op","businesses").put("action","list"))}.getJSONArray("businesses").let{a->(0 until a.length()).map{a.getJSONObject(it)}}}catch(e:CancellationException){throw e}catch(e:Exception){error=e.message?:"Could not load"}}
    fun status(b:JSONObject,to:String)=vm.run{vm.voiceCall{it.crm(JSONObject().put("op","businesses").put("action","update").put("id",b.getString("id")).put("rev",b.optInt("rev")).put("data",JSONObject().put("status",to)))};attempt++;Sync.schedule(vm.getApplication());vm.say(b.optString("name")+(if(to=="active")" is active" else " is deactivated"))}
    Column(Modifier.testTag("business-admins"),verticalArrangement=Arrangement.spacedBy(8.dp)){
        SectionTitle("Admins"){TextButton(onClick={create=true},enabled=online,modifier=Modifier.testTag("new-business")){Icon(Icons.Filled.Add,null);Text("New business")}}
        Text("A Business Admin manages only their own business: its employees, what each may use, its customers and settings.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
        if(error.isNotBlank())ErrorState(error){attempt++}
        rows.forEach{b->val id=b.getString("id");val active=b.optString("status")=="active";val admins=b.optJSONArray("admins")?.let{a->(0 until a.length()).map{a.getJSONObject(it)}}.orEmpty()
            CrmCard(Modifier.testTag("admins-$id")){
                Row(verticalAlignment=Alignment.CenterVertically){Column(Modifier.weight(1f)){Text(b.optString("name"),style=MaterialTheme.typography.titleMedium);Text("${b.optInt("people")} with access · ${b.optInt("leads")} leads",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)};if(!active)Pill("Deactivated",Brand.Danger,Brand.DangerBg)}
                if(admins.isEmpty())Text("No Business Admin yet. You manage it yourself.",style=MaterialTheme.typography.bodySmall,color=Brand.Warn,modifier=Modifier.padding(top=8.dp))
                admins.forEach{a->Row(Modifier.padding(top=10.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
                    Avatar(a.optString("name"),size=38);Column(Modifier.weight(1f)){Text(a.optString("name"),style=MaterialTheme.typography.titleSmall);Text(a.optString("email"),style=MaterialTheme.typography.bodySmall,color=Brand.Sub,maxLines=1)}
                    TextButton(onClick={code="";ask=Ask(id,b.optString("name"),a.getString("id"),a.optString("name"),a.optString("email"))},enabled=online){Text("Sign-in code")}
                }}
                Row(Modifier.padding(top=8.dp),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    if(active)FilledTonalButton(onClick={code="";ask=Ask(id,b.optString("name"),"","","")},enabled=online,modifier=Modifier.testTag("appoint-$id")){Icon(Icons.Filled.PersonAdd,null,modifier=Modifier.size(18.dp));Spacer(Modifier.width(8.dp));Text("Appoint admin")}
                    if(id!="main")TextButton(onClick={if(active)stop=b else status(b,"active")},enabled=online&&!busy){Text(if(active)"Deactivate" else "Activate",color=if(active)Brand.Danger else Brand.Green)}
                }
            }
        }
    }
    ask?.let{a->
        var name by remember(a){mutableStateOf(a.name)};var email by remember(a){mutableStateOf(a.email)};var member by remember(a){mutableStateOf(a.member)};val fresh=remember(a){java.util.UUID.randomUUID().toString()}
        AlertDialog(onDismissRequest={ask=null;attempt++},title={Text(if(a.member.isBlank())"Admin for ${a.title}" else a.name)},text={Column(verticalArrangement=Arrangement.spacedBy(8.dp)){
            if(code.isNotBlank()){
                Text("Give this code to $name privately. In the app or on the web they choose “invitation or recovery code” and set their own password.")
                ShareCode(code,name)
            }else if(member.isBlank()){Field(name,{name=it.take(100)},"Name",Modifier.testTag("admin-name"));Field(email,{email=it.trim().take(120)},"Email",Modifier.testTag("admin-email"))}
            else Text("A new code lets $name set a new password. Their earlier sign-ins end when they use it.")
        }},confirmButton={if(code.isNotBlank())Button(onClick={ask=null;attempt++}){Text("Done")} else Button(enabled=!busy&&name.isNotBlank()&&email.contains('@'),modifier=Modifier.testTag("admin-save"),onClick={vm.run{
            if(member.isBlank()){
                vm.voiceCall{it.crm(JSONObject().put("op","save").put("business",a.business).put("data",JSONObject().put("id",fresh).put("kind","member").put("name",name.trim()).put("email",email).put("role","Business Admin").put("enabled",true)))}
                member=fresh
            }
            code=vm.voiceCall{it.auth(JSONObject().put("action","issue").put("id",member))}.getString("code")
        }}){Text(if(member.isBlank())"Appoint" else "Create sign-in code")}},dismissButton={if(code.isBlank())TextButton(onClick={ask=null}){Text("Cancel")}})
    }
    if(create){
        var name by remember{mutableStateOf("")};var services by remember{mutableStateOf("")};val list=services.split('\n',',').map{it.trim()}.filter{it.isNotEmpty()}.distinctBy{it.lowercase()}
        AlertDialog(onDismissRequest={create=false},title={Text("New business")},text={Column(verticalArrangement=Arrangement.spacedBy(8.dp)){
            Field(name,{name=it.take(80)},"Business name",Modifier.testTag("business-name"));Field(services,{services=it.take(2000)},"Products or services, one per line",Modifier.testTag("business-services"),lines=3)
            Text("It starts with the pipeline, fields and roles of the first business. Customers, people and passwords are never copied.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
        }},confirmButton={Button(enabled=!busy&&name.trim().length>1&&list.isNotEmpty(),modifier=Modifier.testTag("business-save"),onClick={vm.run{
            val id=vm.voiceCall{it.crm(JSONObject().put("op","businesses").put("action","create").put("data",JSONObject().put("name",name.trim()).put("services",org.json.JSONArray(list)).put("copyFrom","main")))}.getString("id")
            create=false;attempt++;Sync.schedule(vm.getApplication());code="";ask=Ask(id,name.trim(),"","","")
        }}){Text("Create")}},dismissButton={TextButton(onClick={create=false}){Text("Cancel")}})
    }
    stop?.let{b->ConfirmDialog("Deactivate ${b.optString("name")}?","Its people can no longer open it, and waiting AI calls stop. Nothing is deleted. You can activate it again at any time.","Deactivate",true,{status(b,"suspended")},{stop=null})}
}

/** The businesses this employee works in. Opening one removes the data of the other from the phone. */
@Composable
fun BusinessesScreen(vm:CrmViewModel,nav:NavHostController){
    val list by vm.businesses.collectAsStateWithLifecycle()
    val session by vm.session.collectAsStateWithLifecycle()
    val pending by vm.pending.collectAsStateWithLifecycle()
    val elsewhere by vm.elsewhere.collectAsStateWithLifecycle()
    val online by vm.online.collectAsStateWithLifecycle()
    val busy by vm.busy.collectAsStateWithLifecycle()
    val access by vm.access.collectAsStateWithLifecycle()
    var ask by remember{mutableStateOf<Profile.Business?>(null)}
    ScreenFrame(vm,nav,"Businesses",back=true){
        LazyColumn(contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp),modifier=Modifier.testTag("businesses")){
            item{Text("This phone holds one business at a time. Customers, tasks and calls of different businesses are never shown together.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)}
            items(list,key={it.id}){b->
                val open=b.id==session?.business;val waiting=if(open)pending.size else elsewhere.count{WorkspaceBinding.businessOf(it.ownerScope)==b.id}
                CrmCard(Modifier.testTag("business-"+b.id)){
                    Row(Modifier.fillMaxWidth().selectable(open,enabled=!busy&&!open&&online&&b.active,role=Role.RadioButton){if(pending.isEmpty())vm.switchBusiness(b) else ask=b},verticalAlignment=Alignment.CenterVertically){
                        RadioButton(open,null,modifier=Modifier.padding(12.dp),enabled=b.active)
                        Column(Modifier.weight(1f)){
                            Text(b.name,style=MaterialTheme.typography.titleSmall)
                            Text(listOf(access.roleLabel(b.role),if(b.active)"" else "Deactivated",if(waiting>0)"$waiting unsent change(s)" else "").filter{it.isNotBlank()}.joinToString(" · "),style=MaterialTheme.typography.bodySmall,color=if(waiting>0)Brand.Warn else Brand.Sub)
                        }
                        if(open)Pill("Open",Brand.GreenDark,Brand.Pale)
                    }
                }
            }
            if(access.owner)item(key="admins"){AdminOfBusinesses(vm,online)}
            if(!online)item{Text("Connect to the internet to open another business.",style=MaterialTheme.typography.bodySmall,color=Brand.Warn)}
        }
    }
    ask?.let{b->ConfirmDialog("Open ${b.name}?","${pending.size} change(s) of the open business are not sent yet. They stay encrypted on this phone and are sent when you open it again.","Open",false,{vm.switchBusiness(b)},{ask=null})}
}

/** Everything the CRM told this employee: assigned leads, stage changes, overdue follow-ups, AI results. */
@Composable
fun NoticesScreen(vm:CrmViewModel,nav:NavHostController){
    val data by vm.data.collectAsStateWithLifecycle()
    val online by vm.online.collectAsStateWithLifecycle()
    ScreenFrame(vm,nav,"Notices",back=true,actions={if(online&&data.notifications.any{!it.optBoolean("read")})TextButton(onClick={vm.noticeRead()},modifier=Modifier.testTag("notices-read-all")){Text("Mark all read")}}){
        if(data.notifications.isEmpty()){EmptyState(Icons.Filled.Notifications,"No notices","Assigned leads, stage changes and AI results appear here.");return@ScreenFrame}
        LazyColumn(contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp),modifier=Modifier.testTag("notices")){
            items(data.notifications.take(200),key={it.optString("id")}){n->
                val lead=n.optString("linkId").takeIf{n.optString("linkKind")=="lead"&&data.byId.containsKey(it)};val fresh=!n.optBoolean("read")
                ListRow(n.optString("title"),n.optString("body"),meta=when_(n.optLong("created")),leading={Icon(if(fresh)Icons.Filled.NotificationsActive else Icons.Filled.Notifications,if(fresh)"Unread" else null,tint=if(fresh)Brand.Green else Brand.Sub)},
                    onClick={if(fresh)vm.noticeRead(n.optString("id"));if(lead!=null)nav.navigate(Routes.lead(lead))})
            }
        }
    }
}

@Composable private fun StatusPill(h:Handover)=when(h.status){"unassigned"->Brand.Warn to Brand.WarnBg;"assigned"->Brand.Blue to Brand.BlueBg;"closed"->Brand.Slate to Brand.SlateBg;else->Brand.GreenDark to Brand.Pale}.let{(fg,bg)->Pill(LeadStates.label(LeadStates.HANDOVER,h.status),fg,bg)}

/** Interested customers from the AI. Always the server's current list; nothing of it is stored on the phone. */
@Composable
fun HandoversScreen(vm:CrmViewModel,nav:NavHostController){
    val data by vm.data.collectAsStateWithLifecycle()
    val online by vm.online.collectAsStateWithLifecycle()
    var list by remember{mutableStateOf<List<Handover>?>(null)};var error by remember{mutableStateOf("")};var closed by remember{mutableStateOf(false)};var attempt by remember{mutableIntStateOf(0)}
    LaunchedEffect(online,closed,attempt){
        if(!online)return@LaunchedEffect
        try{error="";list=vm.voiceCall{Handover.list(it.leads("handovers",JSONObject().put("closed",closed)))}}catch(e:CancellationException){throw e}catch(e:Exception){error=e.message?:"Could not load"}
    }
    ScreenFrame(vm,nav,"Customers from the AI",back=true,actions={IconButton(onClick={attempt++}){Icon(Icons.Filled.Refresh,"Refresh")}}){
        FilterRow(listOf(false to "Open",true to "Finished"),closed,{closed=it;list=null},Modifier.padding(horizontal=16.dp,vertical=8.dp))
        val rows=list
        when{
            !online&&rows==null->EmptyState(Icons.Filled.CloudOff,"Not available offline","Connect to see customers the AI handed over.")
            error.isNotBlank()->ErrorState(error){attempt++}
            rows==null->LoadingState()
            rows.isEmpty()->EmptyState(Icons.Filled.SupportAgent,if(closed)"Nothing finished yet" else "No customer is waiting",if(closed)"" else "When the AI finds an interested customer for you, that person appears here with the conversation.")
            else->LazyColumn(contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp),modifier=Modifier.testTag("handovers")){
                items(rows,key={it.id}){h->CrmCard(Modifier.testTag("handover-"+h.id),onClick={nav.navigate(Routes.handover(h.id))}){
                    Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){Text(h.name,style=MaterialTheme.typography.titleMedium,modifier=Modifier.weight(1f));StatusPill(h)}
                    Text(listOf(LeadStates.label(LeadStates.REASON,h.reason),h.service,when_(h.created)).filter{it.isNotBlank()}.joinToString(" · "),style=MaterialTheme.typography.bodyMedium,color=Brand.Sub)
                    Text(if(h.person.isBlank())"Nobody assigned yet" else "With "+data.ownerLabel(h.person),style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                    if(h.simulation)Text("Simulated conversation. No customer was called.",style=MaterialTheme.typography.bodySmall,color=Brand.Blue)
                }}
            }
        }
    }
}

@Composable
fun HandoverScreen(vm:CrmViewModel,nav:NavHostController,id:String){
    val data by vm.data.collectAsStateWithLifecycle()
    val online by vm.online.collectAsStateWithLifecycle()
    val busy by vm.busy.collectAsStateWithLifecycle()
    val ctx=androidx.compose.ui.platform.LocalContext.current
    var detail by remember(id){mutableStateOf<HandoverDetail?>(null)};var error by remember(id){mutableStateOf("")};var attempt by remember{mutableIntStateOf(0)}
    LaunchedEffect(id,online,attempt){
        if(!online)return@LaunchedEffect
        try{error="";detail=vm.voiceCall{HandoverDetail.from(it.leads("handover",JSONObject().put("id",id)))}}catch(e:CancellationException){throw e}catch(e:Exception){error=e.message?:"Could not load this customer"}
    }
    ScreenFrame(vm,nav,"Customer from the AI",subtitle=detail?.handover?.name,back=true){
        val d=detail
        if(d==null){if(error.isNotBlank())ErrorState(error){attempt++} else if(!online)EmptyState(Icons.Filled.CloudOff,"Not available offline","Connect to read this conversation.") else LoadingState();return@ScreenFrame}
        val h=d.handover
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp).widthIn(max=720.dp).testTag("handover"),verticalArrangement=Arrangement.spacedBy(10.dp)){
            CrmCard(Modifier.testTag("handover-of-"+h.id)){
                Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){Text(h.name,style=MaterialTheme.typography.titleLarge,modifier=Modifier.weight(1f));StatusPill(h)}
                KeyValue("Phone",d.phone);KeyValue("Interest",h.service);KeyValue("Reason",LeadStates.label(LeadStates.REASON,h.reason));KeyValue("With",if(h.person.isBlank())"Nobody yet" else data.ownerLabel(h.person));KeyValue("Why",h.why)
                if(h.simulation)Text("From a simulation. No customer was called.",style=MaterialTheme.typography.bodySmall,color=Brand.Blue)
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp),modifier=Modifier.padding(top=8.dp)){
                    h.next.forEachIndexed{i,(to,label)->
                        val go={vm.run{require(online){"Connect to the internet to do this."};vm.voiceCall{it.leads("move",JSONObject().put("id",h.id).put("rev",h.rev).put("to",to))};attempt++;Sync.schedule(ctx);vm.say("Saved")}}
                        if(i==0)Button(enabled=online&&!busy,onClick=go,modifier=Modifier.testTag("handover-"+to)){Text(label)} else OutlinedButton(enabled=online&&!busy,onClick=go,modifier=Modifier.testTag("handover-"+to)){Text(label)}
                    }
                }
                if(data.byId.containsKey(h.lead))TextButton(onClick={nav.navigate(Routes.lead(h.lead))}){Text("Open lead, call or add a follow-up")}
            }
            if(d.facts.isNotEmpty())CrmCard(Modifier.testTag("handover-facts")){
                Text("What the customer said",style=MaterialTheme.typography.titleMedium)
                d.facts.forEach{f->Column(Modifier.padding(top=10.dp)){
                    Text(f.name,style=MaterialTheme.typography.labelMedium,color=Brand.Sub);Text(f.value)
                    if(f.words.isNotBlank())Text("“${f.words}”",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                    Text(f.state,style=MaterialTheme.typography.labelSmall,color=if(f.sure)Brand.GreenDark else Brand.Warn)
                }}
            }
            if(d.summary.isNotEmpty())CrmCard{
                Text("AI summary",style=MaterialTheme.typography.titleMedium)
                Text("Written by the AI. Check it against the conversation.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                d.summary.forEach{(q,a)->Text(q,style=MaterialTheme.typography.labelMedium,color=Brand.Sub,modifier=Modifier.padding(top=8.dp));Text(a)}
            }
            CrmCard{
                Text("Conversation",style=MaterialTheme.typography.titleMedium)
                if(d.turns==null)Text("Your access does not include the conversation.",color=Brand.Sub)
                else if(d.turns.isEmpty())Text("No conversation was saved.",color=Brand.Sub)
                d.turns?.forEach{t->Column(Modifier.fillMaxWidth().padding(top=8.dp).clip(RoundedCornerShape(10.dp)).background(if(t.agent)Brand.Chip else Brand.Pale).padding(10.dp)){
                    Text(if(t.agent)"AI agent" else "Customer",style=MaterialTheme.typography.labelSmall,color=Brand.Sub);Text(t.text.ifBlank{"(silence)"})
                }}
            }
        }
    }
}

/** Where the AI and people stand with one lead. Shown while connected; the lead itself also works without it. */
@Composable
fun LeadStatusCard(vm:CrmViewModel,nav:NavHostController,id:String){
    val online by vm.online.collectAsStateWithLifecycle()
    var status by remember(id){mutableStateOf<JSONObject?>(null)}
    LaunchedEffect(id,online){if(online)try{status=vm.voiceCall{it.leads("lead",JSONObject().put("id",id))}}catch(e:CancellationException){throw e}catch(_:Exception){/* New on this phone, or an older server. */}}
    val s=status?.optJSONObject("status")?:return
    val h=Handover.list(status!!).firstOrNull()
    CrmCard(Modifier.testTag("lead-ai-status")){
        Text("AI status",style=MaterialTheme.typography.titleSmall)
        Row(Modifier.padding(top=6.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){Pill(LeadStates.label(LeadStates.AI,s.optString("ai")),Brand.Blue,Brand.BlueBg);if(h!=null)StatusPill(h)}
        if(!s.isNull("reason")&&s.optString("reason").isNotBlank())Text(s.optString("reason"),style=MaterialTheme.typography.bodySmall,color=Brand.Sub,modifier=Modifier.padding(top=6.dp))
        if(s.optLong("nextAt")>0)Text("Next: "+stamp(s.optLong("nextAt")),style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
        if(h!=null)TextButton(onClick={nav.navigate(Routes.handover(h.id))}){Text("Open the AI conversation")}
    }
}
