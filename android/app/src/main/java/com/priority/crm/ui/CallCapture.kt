package com.priority.crm.ui

import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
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
import org.json.JSONObject

/** How far the recording of a call is, in the words the web uses. Nothing is shown where there is nothing to say. */
@Composable
fun RecordingPill(call:JSONObject){
    val s=RecordingState.of(call)?:return
    val (fg,bg)=when(s){
        "analysed","transcribed","uploaded"->Brand.Green to Brand.Pale
        "failed"->Brand.Danger to Brand.Chip
        "unavailable"->Brand.Sub to Brand.Chip
        else->Brand.Warn to Brand.WarnBg
    }
    Pill(RecordingState.LABELS.getValue(s),fg,bg,Modifier.testTag("recording-state"))
}

/** SIM choice, permission to call, and what to say about recording. [tracked]: the call belongs to a customer. */
@Composable
fun DialOptions(vm:CrmViewModel,data:CrmData,number:String,allowed:Boolean,tracked:Boolean=true,onCall:(Phone.Sim?,Boolean)->Unit){
    val ctx=LocalContext.current
    val policy=remember(data.studioConfig){RecordingPolicy.from(data.studioConfig)}
    var authorized by rememberSaveable(number){mutableStateOf(false)}
    var agreed by rememberSaveable(number){mutableStateOf(false)}
    var asked by remember{mutableStateOf(0)}
    val sims=remember(asked){Phone.sims(ctx)}
    var sim by rememberSaveable{mutableStateOf(AutoCallCapture.simChoice(ctx))}
    val permission=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){ok->asked++;if(!ok)vm.say("Without this permission your dialer decides which SIM is used.")}
    CheckRow(authorized,{authorized=it},"I am authorised to contact this customer.")
    if(sims.size>1){
        FilterRow(sims.map{it.account to (if(it.slot>0)"SIM ${it.slot} · " else "")+it.label},sim,{sim=it},Modifier.testTag("sim-choice"))
        Text("Your dialer may still ask or use its own setting. The CRM notes the SIM that was really used.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
    }
    if(tracked&&policy.enabled){
        CheckRow(agreed,{agreed=it},"This customer has already agreed that calls are recorded.")
        Text("If your phone records calls, say first: “${policy.disclosure}” Without a yes, do not record.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
    }
    Button(enabled=allowed&&authorized&&runCatching{Rules.phone(number)}.isSuccess,onClick={onCall(sims.firstOrNull{it.account==sim}.takeIf{sims.size>1},agreed);authorized=false;agreed=false},modifier=Modifier.fillMaxWidth().padding(top=6.dp).height(52.dp).testTag("dial")){
        Icon(Icons.Filled.Call,null);Spacer(Modifier.width(6.dp));Text("Open dialer")
    }
    if(allowed&&!authorized)Text("Tick the first box to call.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub,textAlign=androidx.compose.ui.text.style.TextAlign.Center,modifier=Modifier.fillMaxWidth())
    if(sims.size<=1&&BuildConfig.CALL_LOG_ENABLED&&!Phone.canReadSims(ctx))TextButton(onClick={permission.launch(Manifest.permission.READ_PHONE_STATE)}){Icon(Icons.Filled.SimCard,null,modifier=Modifier.size(18.dp));Spacer(Modifier.width(8.dp));Text("Choose between SIM 1 and SIM 2")}
}

/** What the employee still has to decide about calls: how one went, whose it was, which recording belongs to it. */
@Composable
fun CallTasks(vm:CrmViewModel,data:CrmData,lead:String?=null,call:String?=null){
    val ctx=LocalContext.current
    val captures by vm.captures.collectAsStateWithLifecycle()
    val open=captures.filter{(lead==null||it.lead==lead)&&(call==null||it.id==call)&&(it.state in setOf(CaptureState.DIALLING,"awaiting_authorization","pending_confirmation",CaptureState.CHOOSE_LEAD)||(call!=null&&it.state==CaptureState.NOT_PLACED))}.take(if(lead==null&&call==null)3 else 5)
    val policy=remember(data.studioConfig){RecordingPolicy.from(data.studioConfig)}
    open.forEach{c->key(c.id){CrmCard(modifier=Modifier.testTag("call-task")){
        val name=data.leadName(c.lead)?:c.number
        when(c.state){
            CaptureState.CHOOSE_LEAD->{
                Text("Which customer was this?",style=MaterialTheme.typography.titleSmall)
                Text("${c.direction} call with ${c.number}, ${stamp(c.date)}. Several customers have this number.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                FlowButtons(data.leads.filter{!it.optBoolean("archived")&&Rules.matchIndian(c.number,it.optString("phone"))}.map{l->l.optString("name") to {vm.capture(c.id,"Call added"){AutoCallCapture.chooseLead(ctx,c.id,l.optString("id"))}}}+("Do not add" to {vm.capture(c.id){AutoCallCapture.chooseLead(ctx,c.id,"")}}))
            }
            CaptureState.DIALLING,CaptureState.NOT_PLACED->{
                var outcome by rememberSaveable{mutableStateOf("Connected")};var length by rememberSaveable{mutableStateOf("")};var note by rememberSaveable{mutableStateOf("")}
                var form by rememberSaveable{mutableStateOf(!AutoCallCapture.canReadLog(ctx))}
                Text("How did the call with $name go?",style=MaterialTheme.typography.titleSmall)
                Text("Started ${when_(c.started)}. "+if(form)"" else "It is completed from your call list as soon as it ends.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                if(!form)TextButton(onClick={form=true}){Text("Enter it myself")}
                else{
                    FilterRow(listOf("Connected","Not answered","Busy","Callback requested","Wrong number").map{it to it},outcome,{outcome=it})
                    Field(length,{length=it.filter{ch->ch.isDigit()||ch=='.'}},"Duration (minutes)",number=true)
                    Field(note,{note=it.take(2500)},"Call notes",lines=2)
                    Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                        Button(onClick={vm.capture(c.id,"Call completed"){AutoCallCapture.finish(ctx,c.id,outcome,(length.toDoubleOrNull()?:0.0).coerceIn(0.0,1440.0),note.trim())}},modifier=Modifier.testTag("call-finish")){Text("Save")}
                        if(c.state==CaptureState.DIALLING)TextButton(onClick={vm.capture(c.id){AutoCallCapture.finish(ctx,c.id,null,0.0,"")}}){Text("I did not call")}
                    }
                }
            }
            else->{
                val files=remember(c.candidates){Candidate.read(c.candidates)};var picked by rememberSaveable{mutableStateOf(if(c.state=="awaiting_authorization")0 else -1)};var agreed by rememberSaveable{mutableStateOf(c.consentAt>0)}
                val sure=c.state=="awaiting_authorization"
                Text(if(sure)"Recording found" else "Which recording is this call?",style=MaterialTheme.typography.titleSmall)
                Text("$name, ${stamp(c.date)}, ${minutes(c.duration/60.0)}",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                files.forEachIndexed{i,f->
                    val about="${f.name} · ${minutes(f.millis/60000.0)} · ${stamp(f.saved)}"
                    if(sure)Text(about,style=MaterialTheme.typography.bodySmall)
                    else Row(verticalAlignment=Alignment.CenterVertically){RadioButton(picked==i,{picked=i});Column{Text(about,style=MaterialTheme.typography.bodySmall);if(f.elsewhere)Text("Fits another call on this phone too, maybe a private one. Check it in your dialer first.",style=MaterialTheme.typography.bodySmall,color=Brand.Danger)}}
                }
                if(c.reason.isNotBlank())Text(c.reason,style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                CheckRow(agreed,{agreed=it},"The customer was told about the recording and agreed.")
                Text("What to say: “${policy.disclosure}”",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                FlowButtons(listOf("Add to CRM" to {vm.capture(c.id,"Recording stored encrypted and queued."){AutoCallCapture.authorize(ctx,c.id,true,picked)}}),agreed&&picked>=0)
                FlowButtons(listOf("Customer did not agree" to {vm.capture(c.id,"The recording is not added. Delete it in your dialer."){AutoCallCapture.authorize(ctx,c.id,false)}},"None of these" to {vm.capture(c.id){AutoCallCapture.dismiss(ctx,c.id)}}))
            }
        }
    }}}
}
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FlowButtons(items:List<Pair<String,()->Unit>>,enabled:Boolean=true)=FlowRow(horizontalArrangement=Arrangement.spacedBy(8.dp)){items.forEach{(label,go)->OutlinedButton(enabled=enabled,onClick=go){Text(label)}}}

/** Calls with one customer, their recordings and what was confirmed from them. Works offline; confirmed points need the server. */
@Composable
fun CallHistory(vm:CrmViewModel,nav:NavHostController,data:CrmData,lead:String){
    val access by vm.access.collectAsStateWithLifecycle()
    val online by vm.online.collectAsStateWithLifecycle()
    if(!access.can("calls","read")||!data.isModuleEnabled("calls"))return
    val calls=data.calls.filter{it.optString("lead")==lead}
    if(calls.isEmpty())return
    var more by remember(lead){mutableStateOf<Map<String,JSONObject>>(emptyMap())}
    LaunchedEffect(lead,online,calls.map{it.optInt("rev")}){
        if(online)try{more=withContext(Dispatchers.IO){vm.api().voice(JSONObject().put("action","history").put("lead",lead))}.getJSONArray("calls").let{a->(0 until a.length()).map{a.getJSONObject(it)}.associateBy{it.getString("id")}}}
        catch(e:Exception){if(e is kotlinx.coroutines.CancellationException)throw e/* The calls themselves are shown anyway. */}
    }
    var all by rememberSaveable(lead){mutableStateOf(false)}
    SectionTitle("Calls and recordings (${calls.size})"){if(calls.size>5)TextButton(onClick={all=!all}){Text(if(all)"Show less" else "Show all")}}
    calls.take(if(all)100 else 5).forEach{c->
        val id=c.optString("id");val m=more[id];val sim=c.optJSONObject("session")?.optJSONObject("sim")?.optInt("slot")?:0
        val points=m?.optJSONArray("confirmed")?.let{a->(0 until a.length()).map{a.getJSONObject(it).optString("value")}}.orEmpty()
        CrmCard(onClick={nav.navigate(Routes.call(id))},modifier=Modifier.testTag("lead-call")){
            Row(verticalAlignment=Alignment.CenterVertically){
                Text(c.optString("direction")+" · "+c.optString("outcome"),Modifier.weight(1f),style=MaterialTheme.typography.bodyMedium);RecordingPill(c)
            }
            Text(listOf(stamp(c.optLong("created")),minutes(c.optDouble("minutes",0.0)),if(sim>0)"SIM $sim" else "",c.optString("agent"),if(c.optBoolean("pendingSync"))"waiting to sync" else "").filter{it.isNotBlank()}.joinToString(" · "),style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
            m?.optString("summary")?.takeIf{it.isNotBlank()}?.let{Text("AI summary: $it",style=MaterialTheme.typography.bodySmall)}
            if(points.isNotEmpty())Text("Confirmed: "+points.joinToString("; "),style=MaterialTheme.typography.bodySmall,color=Brand.GreenDark)
            if((m?.optInt("waiting")?:0)>0)Text("${m?.optInt("waiting")} AI suggestion(s) to check",style=MaterialTheme.typography.bodySmall,color=Brand.Warn)
        }
    }
}

/** The working transcript, and the first one as the machine wrote it when somebody corrected it. */
@Composable
fun Transcript(r:JSONObject){
    var first by remember(r){mutableStateOf(false)}
    val original=r.optJSONObject("original")
    val changed=original!=null&&original.optString("text")!=r.optString("transcript")
    Text(if(first&&original!=null)original.optString("text") else r.optString("transcript"),style=MaterialTheme.typography.bodyMedium)
    if(original!=null)Text("Written by a machine"+(original.optString("model").let{if(it.isBlank())"" else " ($it)"})+(if(changed)", corrected by a colleague" else ". It may contain mistakes and does not say who speaks")+".",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
    if(changed)TextButton(onClick={first=!first}){Text(if(first)"Show the corrected text" else "Show the original")}
}

/** AI suggestions. Each stays a suggestion until a person confirms or corrects it. */
@Composable
fun Insights(o:JSONObject,canEdit:Boolean,canNote:Boolean,act:(String,JSONObject)->Unit){
    val items=o.optJSONArray("items")?.let{a->(0 until a.length()).map{a.getJSONObject(it)}}.orEmpty()
    var editing by remember(o){mutableStateOf<JSONObject?>(null)};var value by remember(o){mutableStateOf("")}
    CrmCard(modifier=Modifier.testTag("insights")){
        Text("From this call",style=MaterialTheme.typography.titleSmall)
        if(o.optBoolean("outdated"))Text("The transcript was corrected after this. Read it through again.",style=MaterialTheme.typography.bodySmall,color=Brand.Danger)
        o.optString("summary").takeIf{it.isNotBlank()}?.let{Text("AI summary, not checked: $it",style=MaterialTheme.typography.bodyMedium)}
        listOf("requirement" to "Customer needs","objection" to "Concerns","followup" to "Next steps","quality" to "Hints for this call (advice only)").forEach{(type,title)->
            val list=items.filter{it.optString("type")==type};if(list.isEmpty())return@forEach
            Text(title,style=MaterialTheme.typography.labelMedium,modifier=Modifier.padding(top=8.dp))
            list.forEach{i->
                val status=i.optString("status")
                Text(i.optString("value")+when(status){"confirmed"->" · confirmed";"corrected"->" · corrected";"rejected"->" · rejected";else->" · AI suggestion"},style=MaterialTheme.typography.bodyMedium,color=if(status=="rejected")Brand.Sub else Brand.Ink)
                Text("“${i.optString("quote")}”",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                if(canEdit&&type!="quality")Row{
                    fun x(d:String)=JSONObject().put("item",i.optString("id")).put("decision",d)
                    if(status=="suggested"||status=="rejected")TextButton(onClick={act("item",x("confirm"))}){Text("Right")}
                    TextButton(onClick={editing=i;value=i.optString("value")}){Text("Correct")}
                    if(status!="rejected")TextButton(onClick={act("item",x("reject"))}){Text("Wrong")}
                }
            }
        }
        if(canNote&&items.any{it.optString("status") in setOf("confirmed","corrected")&&it.optString("type")!="quality"&&!it.optBoolean("noted")})Button(onClick={act("to_lead",JSONObject())}){Text("Add confirmed points to the customer")}
    }
    editing?.let{i->AlertDialog(onDismissRequest={editing=null},title={Text("Correct this point")},text={Field(value,{value=it.take(300)},"What the customer really said",lines=2)},
        confirmButton={Button(enabled=value.isNotBlank(),onClick={act("item",JSONObject().put("item",i.optString("id")).put("decision","correct").put("value",value.trim()));editing=null}){Text("Save")}},dismissButton={TextButton(onClick={editing=null}){Text("Cancel")}})}
}

/** A recording another app shared. The employee chooses the call; nothing is guessed. */
@Composable
fun SharedRecordingDialog(vm:CrmViewModel){
    val ctx=LocalContext.current
    val uri=vm.shared.collectAsStateWithLifecycle().value?:return
    val data by vm.data.collectAsStateWithLifecycle();val session by vm.session.collectAsStateWithLifecycle();val access by vm.access.collectAsStateWithLifecycle()
    val policy=RecordingPolicy.from(data.studioConfig)
    val about=remember(uri){runCatching{Phone.describe(ctx,uri)}.getOrNull()}
    val calls=data.calls.filter{it.optString("loggedBy").let{b->b.isEmpty()||b==session?.identity}&&it.optDouble("minutes",0.0)>0&&RecordingState.of(it).let{s->s==null||s in RecordingState.PHONE}&&System.currentTimeMillis()-it.optLong("created")<14*86_400_000L}.take(20)
    var picked by rememberSaveable(uri.toString()){mutableStateOf("")};var agreed by rememberSaveable(uri.toString()){mutableStateOf(false)}
    val ok=about!=null&&access.can("calls","edit")&&policy.enabled&&policy.manual
    AlertDialog(onDismissRequest={vm.shared.value=null},title={Text("Attach recording to a call")},text={Column(Modifier.verticalScroll(rememberScrollState()).testTag("shared-recording"),verticalArrangement=Arrangement.spacedBy(6.dp)){
        Text(about?.let{it.first+(if(it.second>0)" · "+minutes(it.second/60000.0) else "")}?:"This file cannot be read.",style=MaterialTheme.typography.bodySmall)
        if(about!=null&&!ok)Text("Your access or your business does not allow attaching recordings.",color=Brand.Danger)
        if(ok&&calls.isEmpty())Text("No call of the last 14 days is waiting for a recording. Log the call first.")
        if(ok)calls.forEach{c->Row(verticalAlignment=Alignment.CenterVertically){RadioButton(picked==c.optString("id"),{picked=c.optString("id")});Text((data.leadName(c.optString("lead"))?:"Customer")+"\n"+stamp(c.optLong("created"))+" · "+minutes(c.optDouble("minutes",0.0)),style=MaterialTheme.typography.bodySmall)}}
        if(ok&&calls.isNotEmpty())CheckRow(agreed,{agreed=it},"This is that call, and the customer agreed to the recording.")
    }},confirmButton={Button(enabled=ok&&picked.isNotEmpty()&&agreed,onClick={vm.capture(picked,"Recording stored encrypted and queued.",{vm.shared.value=null}){AutoCallCapture.attach(ctx,picked,uri,true)}}){Text("Attach")}},dismissButton={TextButton(onClick={vm.shared.value=null}){Text("Cancel")}})
}

/** What this very phone can do. It names what was found, not what a brand promises. */
@Composable
fun RecordingCheck(data:CrmData,refresh:Any?){
    val ctx=LocalContext.current;val policy=RecordingPolicy.from(data.studioConfig)
    var again by remember{mutableStateOf(0)}
    val report by produceState<RecorderGuide.Report?>(null,again,refresh){value=withContext(Dispatchers.IO){RecorderGuide.check(ctx)}}
    CrmCard(modifier=Modifier.testTag("recording-check")){
        Text("Call recording on this phone",style=MaterialTheme.typography.titleMedium)
        report?.let{r->
            KeyValue("Phone",r.model);KeyValue("Dialer",r.guide.maker)
            Text(when{!r.readable->"Not checked yet. Turn on call logging and recording import above to check."
                r.found>0->"${r.found} call recording(s) found in the last 90 days, the newest from ${stamp(r.last)}. Automatic import can work."
                else->"No call recording found that the CRM can read. Record one test call with a colleague who agrees, then check again."},style=MaterialTheme.typography.bodyMedium,color=if(r.found>0)Brand.GreenDark else Brand.Sub)
            if(r.found==0)Text(r.guide.export,style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
            Text("How to set it up: "+r.guide.steps,style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
        }
        RecordingSource.entries.forEach{s->val missing=s.missing(ctx,policy);Row(Modifier.padding(top=4.dp)){Icon(if(missing==null)Icons.Filled.Check else Icons.Filled.Remove,null,tint=if(missing==null)Brand.Green else Brand.Sub);Spacer(Modifier.width(6.dp));Text(s.label+(missing?.let{". $it"}?:""),style=MaterialTheme.typography.bodySmall)}}
        TextButton(onClick={again++}){Text("Check again")}
    }
}
