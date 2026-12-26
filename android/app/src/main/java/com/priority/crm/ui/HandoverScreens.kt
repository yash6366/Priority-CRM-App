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

/** The businesses this employee works in. Opening one removes the data of the other from the phone. */
@Composable
fun BusinessesScreen(vm:CrmViewModel,nav:NavHostController){
    val list by vm.businesses.collectAsStateWithLifecycle()
    val session by vm.session.collectAsStateWithLifecycle()
    val pending by vm.pending.collectAsStateWithLifecycle()
    val elsewhere by vm.elsewhere.collectAsStateWithLifecycle()
    val online by vm.online.collectAsStateWithLifecycle()
    val busy by vm.busy.collectAsStateWithLifecycle()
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
                            Text(listOf(b.role,if(b.active)"" else "Deactivated",if(waiting>0)"$waiting unsent change(s)" else "").filter{it.isNotBlank()}.joinToString(" · "),style=MaterialTheme.typography.bodySmall,color=if(waiting>0)Brand.Warn else Brand.Sub)
                        }
                        if(open)Pill("Open",Brand.GreenDark,Brand.Pale)
                    }
                }
            }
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
