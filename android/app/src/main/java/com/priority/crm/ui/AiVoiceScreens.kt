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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.priority.crm.*

/** Real and simulated work must never be mistaken for each other. */
@Composable private fun ModePill(live:Boolean)=if(live)Pill("Real",Color.White,Brand.Danger) else Pill("Simulation",Brand.Blue,Brand.BlueBg)
@Composable private fun OutcomePill(call:VoiceCall){
    val (fg,bg)=when(call.outcome){"qualified","appointment"->Brand.stage("Won");"opted_out","not_interested"->Brand.Danger to Brand.DangerBg;"callback","handoff"->Brand.Warn to Brand.WarnBg;else->Brand.Slate to Brand.Chip}
    Pill(call.label,fg,bg)
}
private fun length(seconds:Int)=if(seconds<=0)"" else "%d:%02d".format(seconds/60,seconds%60)
private fun facts(vararg parts:String)=parts.filter{it.isNotBlank()}.joinToString(" · ")

@Composable
fun AiVoiceScreen(vm:CrmViewModel,nav:NavHostController){
    val allowed by vm.voiceAllowed.collectAsStateWithLifecycle()
    val snap by vm.voice.collectAsStateWithLifecycle()
    val data by vm.data.collectAsStateWithLifecycle()
    val access by vm.access.collectAsStateWithLifecycle()
    val online by vm.online.collectAsStateWithLifecycle()
    val busy by vm.busy.collectAsStateWithLifecycle()
    val sync by vm.sync.collectAsStateWithLifecycle()
    var tab by rememberSaveable{mutableStateOf("overview")}
    var mode by rememberSaveable{mutableStateOf("all")}
    var decide by remember{mutableStateOf<Pair<VoiceAppointment,String>?>(null)}
    val v=snap
    ScreenFrame(vm,nav,"AI Voice",subtitle=v?.workspace,back=true,actions={
        if(allowed)IconButton(enabled=online&&!busy,onClick={vm.refreshVoice()},modifier=Modifier.testTag("voice-refresh")){Icon(Icons.Filled.Refresh,"Refresh AI Voice")}
    }){
        if(!allowed){EmptyState(Icons.Filled.Lock,"AI Voice is not available","The module is switched off, or your role does not include it.");return@ScreenFrame}
        if(v==null){
            if(sync.running||busy)LoadingState("Loading AI Voice")
            else EmptyState(Icons.Filled.SupportAgent,"Nothing saved yet",if(online)"Load the latest calls and campaigns." else "Connect to the internet once to load AI Voice."){if(online)OutlinedButton(onClick={vm.refreshVoice()}){Text("Load now")}}
            return@ScreenFrame
        }
        Column(Modifier.padding(horizontal=16.dp,vertical=8.dp)){
            Text((if(online)"Updated " else "Offline. Saved copy from ")+when_(v.fetched),style=MaterialTheme.typography.bodySmall,color=if(online)Brand.Sub else Brand.Warn,modifier=Modifier.testTag("voice-updated"))
            FilterRow(listOf("overview" to "Overview","calls" to "Calls","qualified" to "Qualified","campaigns" to "Campaigns","appointments" to "Appointments"),tab,{tab=it},Modifier.testTag("voice-tabs"))
            if(tab!="overview")FilterRow(listOf("all" to "Real and simulated","live" to "Real","simulation" to "Simulation"),mode,{mode=it})
        }
        fun shown(live:Boolean)=mode=="all"||live==(mode=="live")
        LazyColumn(Modifier.fillMaxSize().testTag("voice-list"),contentPadding=PaddingValues(start=16.dp,end=16.dp,bottom=24.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            when(tab){
                "overview"->{
                    val notices=AiVoice.notices(data.notifications).take(5)
                    if(v.needsCheck+v.onHold>0)item{CrmCard{
                        if(v.needsCheck>0)Text("${v.needsCheck} call(s) must be checked with the provider.",color=Brand.Danger)
                        if(v.onHold>0)Text("${v.onHold} call(s) are on hold.",color=Brand.Warn)
                        Text("Open AI Voice in the web CRM to resolve these.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                    }}
                    if(v.requests.isNotEmpty()){
                        item{SectionTitle("Customers asking for a person")}
                        items(v.requests,key={"h"+it.id}){c->RequestCard(c,access,online&&!busy,vm){nav.navigate(Routes.aiVoiceCall(c.id))}}
                    }
                    if(v.undecided.isNotEmpty()){
                        item{SectionTitle("Appointments to confirm")}
                        items(v.undecided.take(5),key={"a"+it.id}){a->AppointmentCard(a,access,online&&!busy){decide=a to it}}
                    }
                    if(notices.isNotEmpty()){
                        item{SectionTitle("New for you")}
                        items(notices,key={"n"+it.optString("id")}){n->ListRow(n.optString("title"),n.optString("body"),meta=when_(n.optLong("created")),leading={Icon(Icons.Filled.Notifications,null,tint=Brand.Green)},
                            onClick=n.optString("linkId").takeIf{n.optString("linkKind")=="lead"&&data.byId.containsKey(it)}?.let{id->{nav.navigate(Routes.lead(id))}})}
                    }
                    if(v.followUps>0)item{ListRow("${v.followUps} open follow-up task(s) from AI calls","Open Tasks",leading={Icon(Icons.Filled.TaskAlt,null,tint=Brand.Green)},onClick={nav.navigate(Routes.TASKS)})}
                    item{SectionTitle("Last 30 days")}
                    item{CountsCard(true,v.live)}
                    item{CountsCard(false,v.simulation)}
                    if(v.services.isNotEmpty())item{CrmCard(Modifier.testTag("voice-services")){
                        Text("Services",style=MaterialTheme.typography.titleMedium)
                        Text((if(v.realCalls)"Real calls are approved." else "Real calls are off.")+" State at the last update.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                        v.services.forEach{s->Row(Modifier.fillMaxWidth().padding(top=10.dp),verticalAlignment=Alignment.CenterVertically){
                            Column(Modifier.weight(1f)){Text(s.name);Text(s.use,style=MaterialTheme.typography.bodySmall,color=Brand.Sub)}
                            when(s.good){true->Brand.stage("Won").let{(fg,bg)->Pill(s.state,fg,bg)};false->Pill(s.state,Brand.Danger,Brand.DangerBg);null->Pill(s.state,Brand.Slate,Brand.Chip)}
                        }}
                    }}
                    item{CrmCard(Modifier.testTag("voice-sim-note")){Text(AiVoice.SIM_NOTE,style=MaterialTheme.typography.bodySmall,color=Brand.Sub)}}
                }
                "calls","qualified"->{
                    val calls=(if(tab=="qualified")v.qualified else v.calls).filter{shown(it.live)}
                    if(calls.isEmpty())item{if(tab=="qualified")EmptyState(Icons.Filled.Star,"No qualified customers","Customers who said they are interested appear here.") else EmptyState(Icons.Filled.Call,"No AI calls","Calls with your customers appear here after they finish.")}
                    items(calls,key={it.id}){c->CallCard(c){nav.navigate(Routes.aiVoiceCall(c.id))}}
                }
                "campaigns"->{
                    val list=v.campaigns.filter{shown(it.live)}
                    if(list.isEmpty())item{EmptyState(Icons.Filled.Campaign,"No campaigns","Campaigns are created and controlled in the web CRM.")}
                    items(list,key={it.id}){c->CrmCard{
                        Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){Text(c.name,style=MaterialTheme.typography.titleMedium,modifier=Modifier.weight(1f));ModePill(c.live)}
                        Text(facts(AiVoice.outcome(c.status),"${c.finished} of ${c.leads} finished"),color=Brand.Sub,style=MaterialTheme.typography.bodyMedium)
                        if(c.leads>0)LinearProgressIndicator(progress={(c.finished.toFloat()/c.leads).coerceIn(0f,1f)},modifier=Modifier.fillMaxWidth().padding(top=8.dp),color=Brand.Green,trackColor=Brand.Line)
                        if(c.stopReason.isNotBlank())Text(c.stopReason,color=Brand.Warn,style=MaterialTheme.typography.bodySmall,modifier=Modifier.padding(top=6.dp))
                    }}
                }
                else->{
                    val list=v.appointments.filter{shown(it.live)}
                    if(list.isEmpty())item{EmptyState(Icons.Filled.Event,"No appointments","An agent can only request a time. A person confirms it.")}
                    items(list,key={it.id}){a->AppointmentCard(a,access,online&&!busy){decide=a to it}}
                }
            }
        }
    }
    decide?.let{(a,status)->
        val yes=status=="confirmed"
        ConfirmDialog(if(yes)"Confirm this appointment?" else "Decline this appointment?",facts(a.leadName,stamp(a.startsAt),if(a.live)"" else "Simulation")+". The customer is not contacted automatically.",if(yes)"Confirm" else "Decline",!yes,
            {vm.voiceDecision("appointment_decide",a.id,status,if(yes)"Appointment confirmed" else "Appointment declined")},{decide=null})
    }
}

@Composable private fun CountsCard(live:Boolean,n:VoiceCounts){
    CrmCard(Modifier.testTag(if(live)"voice-live" else "voice-simulation")){
        Row(verticalAlignment=Alignment.CenterVertically){Text(if(live)"Real calls" else "Simulated calls",style=MaterialTheme.typography.titleMedium,modifier=Modifier.weight(1f));ModePill(live)}
        Row(Modifier.fillMaxWidth().padding(top=10.dp)){
            listOf("Calls" to n.calls,"Answered" to n.connected,"Qualified" to n.qualified,"Bookings" to n.appointments).forEach{(label,value)->
                Column(Modifier.weight(1f)){Text(value.toString(),style=MaterialTheme.typography.headlineSmall);Text(label,style=MaterialTheme.typography.bodySmall,color=Brand.Sub,maxLines=1)}
            }
        }
    }
}
@Composable private fun CallCard(c:VoiceCall,onClick:()->Unit){
    CrmCard(Modifier.testTag("voice-call-"+c.id),onClick){
        Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){Text(c.leadName,style=MaterialTheme.typography.titleMedium,maxLines=1,modifier=Modifier.weight(1f));ModePill(c.live)}
        Row(Modifier.padding(vertical=6.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){OutcomePill(c);if(c.recorded)Icon(Icons.Filled.Mic,"Recorded",tint=Brand.Sub,modifier=Modifier.size(16.dp))}
        if(c.summary.isNotBlank()){
            Text(c.summary,style=MaterialTheme.typography.bodyMedium,maxLines=2)
            Text(if(c.reviewed)"AI summary, checked by your team" else "AI summary, not checked",style=MaterialTheme.typography.labelSmall,color=Brand.Sub)
        }
        Text(facts(if(c.inbound)"Incoming" else "Outgoing",c.agent,c.campaign,when_(c.startedAt),length(c.seconds)),style=MaterialTheme.typography.labelSmall,color=Brand.Sub)
    }
}
@Composable private fun RequestCard(c:VoiceCall,access:Access,enabled:Boolean,vm:CrmViewModel,onClick:()->Unit){
    val mine=c.handoff=="requested"||c.handoffTo==access.memberId||access.scope=="all"
    CrmCard(Modifier.testTag("voice-request-"+c.id),onClick){
        Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){Text(c.leadName,style=MaterialTheme.typography.titleMedium,modifier=Modifier.weight(1f));ModePill(c.live)}
        Text(facts(if(c.handoff=="accepted")"Someone is handling this" else "Waiting",when_(c.startedAt)),style=MaterialTheme.typography.bodyMedium,color=Brand.Sub)
        if(access.can("leads","edit")&&mine)Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
            if(c.handoff=="requested")Button(enabled=enabled,onClick={vm.voiceDecision("handoff",c.id,"accepted","You are handling ${c.leadName}")}){Text("Take over")}
            else OutlinedButton(enabled=enabled,onClick={vm.voiceDecision("handoff",c.id,"closed","Request closed")}){Text("Mark done")}
        }
    }
}
@Composable private fun AppointmentCard(a:VoiceAppointment,access:Access,enabled:Boolean,onDecide:(String)->Unit){
    val open=a.status=="requested"
    CrmCard(Modifier.testTag("voice-appointment-"+a.id)){
        Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){Text(a.leadName,style=MaterialTheme.typography.titleMedium,modifier=Modifier.weight(1f));ModePill(a.live)}
        Text(facts(stamp(a.startsAt),"${a.minutes} minutes",AiVoice.outcome(a.status)),style=MaterialTheme.typography.bodyMedium,color=Brand.Sub)
        if(open&&access.can("tasks","edit")){
            val past=a.startsAt<=System.currentTimeMillis()
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                Button(enabled=enabled&&!past,onClick={onDecide("confirmed")}){Text("Confirm")}
                OutlinedButton(enabled=enabled,onClick={onDecide("declined")}){Text("Decline")}
            }
            if(past)Text("This time has passed. Choose a new one in the web CRM.",style=MaterialTheme.typography.bodySmall,color=Brand.Warn)
        }
    }
}

/** One call, read online each time. The transcript and audio live only in this screen's memory. */
@Composable
fun AiVoiceCallScreen(vm:CrmViewModel,nav:NavHostController,id:String){
    val allowed by vm.voiceAllowed.collectAsStateWithLifecycle()
    val snap by vm.voice.collectAsStateWithLifecycle()
    val data by vm.data.collectAsStateWithLifecycle()
    val online by vm.online.collectAsStateWithLifecycle()
    val busy by vm.busy.collectAsStateWithLifecycle()
    val playing by Playback.playing.collectAsStateWithLifecycle()
    var detail by remember(id){mutableStateOf<VoiceCallDetail?>(null)}
    var error by remember(id){mutableStateOf("")}
    var attempt by remember{mutableIntStateOf(0)}
    LaunchedEffect(id,online,allowed,attempt){
        if(!allowed||!online){if(!allowed)detail=null;return@LaunchedEffect}
        if(detail==null)try{error="";detail=vm.voiceCall{VoiceCallDetail.from(it.aiVoice("call_get",org.json.JSONObject().put("id",id)))}}
        catch(e:kotlinx.coroutines.CancellationException){throw e}catch(e:Exception){error=e.message?:"Could not load this call"}
    }
    DisposableEffect(id){onDispose{Playback.stop()}}
    val call=detail?.call?:snap?.calls?.firstOrNull{it.id==id}
    ScreenFrame(vm,nav,"AI call",subtitle=call?.leadName,back=true){
        if(!allowed||call==null){
            if(allowed&&error.isBlank()&&online)LoadingState("Loading call") else if(error.isNotBlank())ErrorState(error){attempt++} else EmptyState(Icons.Filled.Lock,"Call not available","It is not saved on this phone, or your role does not include it.")
            return@ScreenFrame
        }
        val d=detail
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp).widthIn(max=720.dp).testTag("voice-call"),verticalArrangement=Arrangement.spacedBy(10.dp)){
            CrmCard{
                Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){OutcomePill(call);ModePill(call.live)}
                if(!call.live)Text("A fictional conversation. No customer was called.",style=MaterialTheme.typography.bodySmall,color=Brand.Blue,modifier=Modifier.padding(top=6.dp))
                Spacer(Modifier.height(6.dp))
                KeyValue("Direction",if(call.inbound)"Incoming" else "Outgoing");KeyValue("Agent",call.agent);KeyValue("Campaign",call.campaign);KeyValue("When",stamp(call.startedAt));KeyValue("Length",length(call.seconds))
                if(data.byId.containsKey(call.lead))TextButton(onClick={nav.navigate(Routes.lead(call.lead))}){Text("Open customer")}
            }
            val requirement=d?.requirement?:call.summary
            if(requirement.isNotBlank()||d?.answers?.isNotEmpty()==true||!d?.nextStep.isNullOrBlank())CrmCard{
                Text("Summary",style=MaterialTheme.typography.titleMedium)
                Text("Written automatically"+(d?.madeBy?.takeIf{it.isNotBlank()}?.let{" by $it"}.orEmpty())+". "+(if((d?.reviewedAt?:0L)>0||call.reviewed)"Checked by your team." else "Not checked: it records what was said, not verified facts."),style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                if(requirement.isNotBlank())Text(requirement,modifier=Modifier.padding(top=8.dp))
                d?.answers?.forEach{(q,a)->Text(q,style=MaterialTheme.typography.labelSmall,color=Brand.Sub,modifier=Modifier.padding(top=8.dp));Text(a)}
                if(!d?.nextStep.isNullOrBlank())KeyValue("Suggested next step",d!!.nextStep)
                if(d?.objections?.isNotEmpty()==true)KeyValue("Objections",d.objections.joinToString("; "))
                if(d?.unanswered?.isNotEmpty()==true)KeyValue("Unanswered",d.unanswered.joinToString("; "))
            }
            if(d==null){
                if(!online)CrmCard{Text("The transcript and recording open only while connected. They are not saved on this phone.",color=Brand.Sub)}
                else if(error.isNotBlank())ErrorState(error){attempt++} else LoadingState("Loading transcript")
            }else{
                if(d.recordingAllowed&&call.recorded)CrmCard{
                    Text("Recording",style=MaterialTheme.typography.titleMedium)
                    Text("Played from the server. Not saved on this phone.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                    if(playing)TextButton(onClick={Playback.stop()}){Icon(Icons.Filled.Stop,null);Text("Stop")}
                    else TextButton(enabled=online&&!busy,modifier=Modifier.testTag("voice-play"),onClick={vm.run{val audio=vm.voiceCall{it.aiVoiceRecording(id)};Playback.play(audio){vm.say("Audio format not playable")}}}){Icon(Icons.Filled.PlayArrow,null);Text("Play")}
                }
                if(d.transcriptAllowed)CrmCard(Modifier.testTag("voice-transcript")){
                    Text("Transcript",style=MaterialTheme.typography.titleMedium)
                    if(d.turns.isEmpty())Text("No transcript for this call.",color=Brand.Sub)
                    d.turns.forEach{t->Column(Modifier.fillMaxWidth().padding(top=8.dp).clip(RoundedCornerShape(10.dp)).background(if(t.agent)Brand.Chip else Brand.Pale).padding(10.dp)){
                        Text(if(t.agent)"AI agent" else "Customer",style=MaterialTheme.typography.labelSmall,color=Brand.Sub)
                        Text(t.text.ifBlank{"(silence)"})
                        if(t.source.isNotBlank())Text("Source: "+t.source,style=MaterialTheme.typography.labelSmall,color=Brand.GreenDark)
                    }}
                }
            }
        }
    }
}
