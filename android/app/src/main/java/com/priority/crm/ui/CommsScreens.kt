package com.priority.crm.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.CallMade
import androidx.compose.material.icons.automirrored.filled.CallReceived
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.automirrored.filled.Backspace
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.priority.crm.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

// ---------- Calls ----------

@Composable
fun CallsScreen(vm:CrmViewModel,nav:NavHostController){
    val ctx=LocalContext.current
    val data by vm.data.collectAsStateWithLifecycle()
    val access by vm.access.collectAsStateWithLifecycle()
    val session by vm.session.collectAsStateWithLifecycle()
    var filter by rememberSaveable{mutableStateOf("all")}
    var query by rememberSaveable{mutableStateOf("")}
    var dialpad by rememberSaveable{mutableStateOf(false)}
    val list=data.calls.filter{c->
        when(filter){"out"->c.optString("direction")=="Outgoing";"in"->c.optString("direction")=="Incoming";"mine"->c.optString("loggedBy")==session?.identity;"missed"->c.optString("outcome").contains("answer",true)||c.optString("outcome").contains("missed",true);else->true} &&
        (query.isBlank()||(data.leadName(c.optString("lead")).orEmpty()+c.optString("outcome")+c.optString("note")+c.optString("agent")).contains(query,true))
    }
    ScreenFrame(vm,nav,"Calls",subtitle="${data.calls.size} logged",actions={
        if(data.isModuleEnabled("calls")&&access.can("calls","create"))IconButton(onClick={dialpad=true},modifier=Modifier.testTag("open-dialpad")){
            Icon(Icons.Filled.Dialpad,"Open dialpad")
        }
    }){
        Column(Modifier.padding(horizontal=16.dp,vertical=8.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            SearchField(query,{query=it},"Search customer, outcome, notes")
            CallTasks(vm,data)
            FilterRow(listOf("all" to "All","mine" to "Logged by me","out" to "Outgoing","in" to "Incoming","missed" to "Not answered"),filter,{filter=it})
        }
        if(!access.can("calls","read"))EmptyState(Icons.Filled.Block,"No access to calls","Ask the owner to grant call history access.")
        else if(list.isEmpty())EmptyState(Icons.Filled.Call,"No calls","Log a call from a lead, or import it from device history on the internal build.")
        else LazyColumn(contentPadding=PaddingValues(start=16.dp,end=16.dp,bottom=24.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            items(list,key={it.optString("id")}){c->
                val out=c.optString("direction")=="Outgoing"
                ListRow(data.leadName(c.optString("lead"))?:"Customer",c.optString("outcome")+(c.optString("note").let{if(it.isBlank())"" else " — $it"}),
                    modifier=Modifier.testTag("call-row"),
                    leading={Box(Modifier.size(40.dp).background(if(out)Brand.BlueBg else Brand.Pale,RoundedCornerShape(20.dp)),contentAlignment=Alignment.Center){Icon(if(out)Icons.AutoMirrored.Filled.CallMade else Icons.AutoMirrored.Filled.CallReceived,null,tint=if(out)Brand.Blue else Brand.Green)}},
                    meta=when_(c.optLong("created"))+" · "+minutes(c.optDouble("minutes",0.0))+(c.optString("agent").let{if(it.isBlank())"" else " · $it"})+(if(c.optBoolean("pendingSync"))" · waiting to sync" else ""),
                    trailing={Column(horizontalAlignment=Alignment.End){RecordingPill(c);Icon(Icons.Filled.ChevronRight,null,tint=Brand.Sub)}}){nav.navigate(Routes.call(c.optString("id")))}
            }
        }
        if(dialpad)DialpadDialog(vm,data){dialpad=false}
    }
}

@Composable
private fun DialpadDialog(vm:CrmViewModel,data:CrmData,onDismiss:()->Unit){
    var number by rememberSaveable{mutableStateOf("")}
    val who=remember(number,data){data.leads.filter{!it.optBoolean("archived")&&Rules.matchIndian(number,it.optString("phone"))}}
    var chosen by rememberSaveable(number){mutableStateOf("")}
    val lead=who.singleOrNull()?:who.firstOrNull{it.optString("id")==chosen}
    val keys=listOf("1" to "", "2" to "ABC", "3" to "DEF", "4" to "GHI", "5" to "JKL", "6" to "MNO", "7" to "PQRS", "8" to "TUV", "9" to "WXYZ", "" to "", "0" to "+", "" to "")
    AlertDialog(
        onDismissRequest=onDismiss,
        title={Text("Dial a number")},
        text={
            Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
                OutlinedTextField(
                    value=number,
                    onValueChange={},
                    readOnly=true,
                    singleLine=true,
                    placeholder={Text("Enter phone number")},
                    trailingIcon={
                        if(number.isNotEmpty())Row{
                            IconButton(onClick={number=""},modifier=Modifier.testTag("dialpad-clear")){Icon(Icons.Filled.Close,"Clear number")}
                            IconButton(onClick={number=number.dropLast(1)},modifier=Modifier.testTag("dialpad-delete")){Icon(Icons.AutoMirrored.Filled.Backspace,"Delete last digit")}
                        }
                    },
                    modifier=Modifier.fillMaxWidth().testTag("dialpad-number")
                )
                keys.chunked(3).forEach{row->
                    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                        row.forEach{(digit,letters)->
                            OutlinedButton(
                                onClick={if(digit.isNotEmpty()&&number.length<24)number+=digit},
                                enabled=digit.isNotEmpty(),
                                modifier=Modifier.weight(1f).height(56.dp).testTag("dialpad-key-$digit"),
                                contentPadding=PaddingValues(2.dp)
                            ){
                                Column(horizontalAlignment=Alignment.CenterHorizontally){
                                    Text(digit,style=MaterialTheme.typography.titleLarge)
                                    if(letters.isNotEmpty())Text(letters,style=MaterialTheme.typography.labelSmall)
                                }
                            }
                        }
                    }
                }
                if(who.size>1){
                    Text("Several customers have this number. Which one do you call?",style=MaterialTheme.typography.bodySmall)
                    FilterRow(who.map{it.optString("id") to it.optString("name")},chosen,{chosen=it})
                }
                if(runCatching{Rules.phone(number)}.isSuccess){
                    Text(lead?.let{"Customer: "+it.optString("name")}?:if(who.isEmpty())"Not a customer in this CRM, so the call is not followed." else "",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                    val open=lead==null||lead.optString("permission")!="Opted out"
                    DialOptions(vm,data,number,open&&(who.isEmpty()||lead!=null),tracked=lead!=null){sim,agreed->vm.placeCall(lead?.optString("id"),number,sim,agreed,onDismiss)}
                    if(!open)Text("Opted out. Outbound calling disabled.",style=MaterialTheme.typography.bodySmall,color=Brand.Danger)
                }
            }
        },
        confirmButton={},
        dismissButton={TextButton(onClick=onDismiss){Text("Cancel")}}
    )
}
internal fun minutes(m:Double)=if(m<1)"${(m*60).toInt()}s" else "${"%.1f".format(m)} min"

@Composable
fun CallReviewScreen(vm:CrmViewModel,nav:NavHostController,id:String){
    val ctx=LocalContext.current
    val lifecycle=LocalLifecycleOwner.current.lifecycle
    val data by vm.data.collectAsStateWithLifecycle()
    val status by vm.status.collectAsStateWithLifecycle()
    val access by vm.access.collectAsStateWithLifecycle()
    val session by vm.session.collectAsStateWithLifecycle()
    val online by vm.online.collectAsStateWithLifecycle()
    val playing by Playback.playing.collectAsStateWithLifecycle()
    val call=data.byId[id]
    var review by remember(id){mutableStateOf<JSONObject?>(null)}
    var loadError by remember(id){mutableStateOf<String?>(null)}
    var consent by remember(id){mutableStateOf(false)}
    var cloudConsent by remember(id){mutableStateOf(false)}
    var note by remember(id){mutableStateOf("")}
    var targetLanguage by remember(id){mutableStateOf("English")}
    var translation by remember(id){mutableStateOf<JSONObject?>(null)}
    var pickTarget by rememberSaveable{mutableStateOf<String?>(null)}
    var downloadTarget by remember{mutableStateOf<Pair<String,Int>?>(null)}
    val localAI=status?.optBoolean("localAI")==true;val cloudAI=status?.optBoolean("cloudAI")==true
    val cloudTranscribe=status?.optBoolean("cloudTranscribe")==true;val gateway=status?.optBoolean("aiGateway")==true
    fun load(){loadError=null;vm.run{
        try{review=withContext(Dispatchers.IO){vm.api().voice(Sync.review("read",id))}}
        catch(e:Exception){loadError=e.message?:"Review unavailable";throw e}
    }}
    val pending by vm.pending.collectAsStateWithLifecycle()
    val uploading=pending.any{it.operation=="upload"&&it.record==id&&it.state.isEmpty()}
    // Reload when the queued recording upload finishes, so the screen shows the stored recording.
    LaunchedEffect(id,online,uploading){if(online&&!uploading&&call!=null&&!call.optBoolean("pendingSync"))load()}
    DisposableEffect(id){onDispose{Playback.stop()}}
    val picker=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){uri->
        val target=pickTarget;pickTarget=null
        if(uri!=null&&target!=null)vm.run{
            require(Vault(ctx).load()?.identity==session?.identity){"Sign in again"}
            AutoCallCapture.attach(ctx,target,uri,true)
            consent=false;vm.say("Recording stored encrypted and queued for upload.")
        }
    }
    val downloadPicker=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("*/*")){uri->
        val target=downloadTarget;downloadTarget=null
        if(uri!=null&&target!=null)vm.run{
            val sealed=File.createTempFile("recording-download-",".sealed",ctx.cacheDir)
            try{
                withContext(Dispatchers.IO){vm.api().downloadAudio(ctx,target.first,target.second,sealed,"download")}
                val plain=DataKey.open(ctx,sealed.readBytes())
                withContext(Dispatchers.IO){ctx.contentResolver.openOutputStream(uri)?.use{it.write(plain)}?:error("The selected file could not be opened")}
                vm.say("Authorized recording download saved")
            }finally{sealed.delete()}
        }
    }
    val policy=remember(data.studioConfig){RecordingPolicy.from(data.studioConfig)}
    fun act(action:String,more:JSONObject=JSONObject()){
        val r=review?:return
        vm.run{
            val x=Sync.review(action,id).put("version",r.getInt("version")).put("consent",consent).put("nonce",UUID.randomUUID().toString())
            if(action=="text")x.put("text",note)
            more.keys().forEach{x.put(it,more.get(it))}
            review=withContext(Dispatchers.IO){vm.api().voice(x)}
            consent=false;cloudConsent=false;vm.say("Review updated")
            if(action in setOf("process","to_lead","item"))Sync.schedule(ctx)
        }
    }
    ScreenFrame(vm,nav,"Call review",subtitle=call?.let{data.leadName(it.optString("lead"))},back=true,actions={IconButton(onClick={load()},enabled=online){Icon(Icons.Filled.Refresh,"Refresh review")}}){
        if(call==null){EmptyState(Icons.Filled.PhoneDisabled,"Call not available","It may be outside your access.");return@ScreenFrame}
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp).widthIn(max=720.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
            CrmCard{
                Text(call.optString("direction")+" · "+call.optString("outcome"),style=MaterialTheme.typography.titleMedium)
                KeyValue("When",stamp(call.optLong("created")));KeyValue("Duration",minutes(call.optDouble("minutes",0.0)));KeyValue("Agent",call.optString("agent"));KeyValue("Notes",call.optString("note"))
                call.optJSONObject("session")?.let{s->KeyValue("SIM",(s.optJSONObject("sim")?:s.optJSONObject("simWanted"))?.let{(if(it.optInt("slot")>0)"SIM ${it.optInt("slot")} · " else "")+it.optString("label")+(if(s.has("sim"))"" else " (wanted, not confirmed)")}.orEmpty())}
                RecordingPill(call)
                call.optJSONObject("recording")?.optString("reason")?.takeIf{it.isNotBlank()}?.let{Text(it,style=MaterialTheme.typography.bodySmall,color=Brand.Sub)}
                TextButton(onClick={nav.navigate(Routes.lead(call.optString("lead")))}){Text("Open customer")}
            }
            CallTasks(vm,data,call=id)
            val r=review
            when{
                call.optBoolean("pendingSync")||!online->CrmCard{
                    Text(if(online)"This call is waiting to sync. Its recording and AI review open after it reaches the server." else "Listening and AI summaries need a connection.",color=Brand.Sub)
                    // A recording can be handed over offline. It waits encrypted on this phone.
                    if(policy.enabled&&policy.manual&&!uploading&&RecordingState.of(call).let{it==null||it in RecordingState.PHONE}&&access.can("calls","edit")){
                        CheckRow(consent,{consent=it},"Customer agreed to recording, storage and this processing.")
                        Button(enabled=consent,onClick={pickTarget=id;picker.launch(arrayOf("audio/*","video/mp4","application/octet-stream"))}){Icon(Icons.Filled.UploadFile,null);Spacer(Modifier.width(6.dp));Text("Choose recording (max 20 MB)")}
                    }
                    if(uploading)Text("Recording encrypted on this phone, waiting to upload.",color=Brand.Sub)
                }
                loadError!=null->ErrorState(loadError!!){load()}
                r==null->LoadingState("Loading review")
                else->{
                    val hasAudio=r.optJSONObject("audio")!=null||r.optBoolean("stored")
                    val perms=r.optJSONObject("permissions")
                    CrmCard{
                        Text("Recording",style=MaterialTheme.typography.titleSmall)
                        Text(if(hasAudio)"Private recording saved" else if(uploading)"Recording encrypted on this phone, uploading…" else "No recording stored",color=Brand.Sub)
                        CheckRow(consent,{consent=it},"Customer agreed to recording, storage and this processing.")
                        if(!hasAudio&&!uploading&&!(policy.enabled&&policy.manual))Text("Your business does not allow attaching recordings by hand.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                        else if(!hasAudio&&!uploading)Button(enabled=consent,onClick={pickTarget=id;picker.launch(arrayOf("audio/*","video/mp4","application/octet-stream"))}){Icon(Icons.Filled.UploadFile,null);Spacer(Modifier.width(6.dp));Text("Choose recording (max 20 MB)")}
                        if(hasAudio&&perms?.optBoolean("listen")==true)Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                            OutlinedButton(enabled=!playing,onClick={vm.run{
                                val f=File.createTempFile("review-",".audio",ctx.cacheDir)
                                try{
                                    withContext(Dispatchers.IO){vm.api().downloadAudio(ctx,id,r.getInt("version"),f,"audio")}
                                    check(lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)){"Return to the app to play the recording"}
                                    Playback.play(ctx,f){vm.say("Audio format not playable")}
                                }catch(e:Exception){f.delete();throw e}
                            }}){Icon(Icons.Filled.PlayArrow,null);Text("Play")}
                            if(playing)TextButton(onClick={Playback.stop()}){Icon(Icons.Filled.Stop,null);Text("Stop")}
                        }
                        if(hasAudio&&perms?.optBoolean("listen")!=true)Text("You do not have permission to listen to this recording.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                        if(hasAudio&&perms?.optBoolean("download")==true)TextButton(onClick={downloadTarget=id to r.getInt("version");downloadPicker.launch("call-recording.m4a")}){Icon(Icons.Filled.Download,null);Text("Download recording")}
                        Text("Priority CRM does not record telephone audio. It only takes over a recording that your phone's own dialer made, after the customer agreed.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                    }
                    CrmCard{
                        Text("Transcript",style=MaterialTheme.typography.titleSmall)
                        if(perms?.optBoolean("transcript")!=true)Text("You do not have permission to view or edit this transcript.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                        if(perms?.optBoolean("transcript")==true&&cloudAI&&!localAI)CheckRow(cloudConsent,{cloudConsent=it},"I have permission for cloud AI processing. Charges may apply.")
                        if(perms?.optBoolean("transcript")==true&&perms.optBoolean("aiReview")&&hasAudio&&r.optString("transcript").isBlank()){
                            if(localAI)Button(enabled=consent,onClick={act("localTranscribe")}){Text("Transcribe on server (Whisper)")}
                            else if(cloudTranscribe)Button(enabled=consent&&cloudConsent,onClick={act("transcribe")}){Text("Transcribe with OpenAI")}
                        }
                        if(perms?.optBoolean("transcript")==true&&perms.optBoolean("aiReview")&&policy.analysis!="off"&&(hasAudio||r.optString("transcript").isNotBlank())){
                            val waiting=RecordingState.of(call)=="transcription_pending"
                            OutlinedButton(enabled=consent&&!waiting,onClick={act("process")}){Icon(Icons.Filled.AutoAwesome,null);Spacer(Modifier.width(6.dp));Text(if(waiting)"Waiting for the voice engine" else if(r.optString("transcript").isBlank())"Write down with own voice engine" else "Read through with own AI")}
                            Text("Runs only on your own computer. Nothing goes to another company.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                        }
                        if(perms?.optBoolean("transcript")==true&&r.optString("transcript").isNotBlank())Transcript(r)
                        if(perms?.optBoolean("transcript")==true&&cloudAI&&r.optString("transcript").isNotBlank()){
                            Text("Translation keeps the original transcript unchanged.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                            CheckRow(cloudConsent,{cloudConsent=it},"I authorize cloud AI to process this transcript.")
                            FilterRow(listOf("English","Hindi","Kannada").map{it to it},targetLanguage,{targetLanguage=it;translation=null})
                            OutlinedButton(enabled=cloudConsent,onClick={vm.run{
                                translation=withContext(Dispatchers.IO){vm.api().crm(JSONObject().put("op","ai").put("action","translate_transcript").put("transcript",r.optString("transcript")).put("targetLanguage",targetLanguage))}
                            }}){Icon(Icons.Filled.Translate,null);Spacer(Modifier.width(6.dp));Text("Translate to $targetLanguage")}
                            translation?.let{Text("Translation (${it.optString("targetLanguage")})\n${it.optString("translation")}",style=MaterialTheme.typography.bodyMedium,modifier=Modifier.testTag("call-translation"))}
                        }
                        if(perms?.optBoolean("transcript")==true&&access.can("calls","edit")){
                            Field(note,{note=it},"Paste or correct transcript",lines=3)
                            OutlinedButton(enabled=consent&&note.isNotBlank(),onClick={act("text")}){Text("Save transcript")}
                        }
                        if(!consent)Text("Tick the customer consent above to save a transcript.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                    }
                    if(perms?.optBoolean("aiReview")==true)r.optJSONObject("insights")?.let{Insights(it,access.can("calls","edit"),access.can("leads","create"),::act)}
                    CrmCard{
                        Text("AI summary",style=MaterialTheme.typography.titleSmall)
                        val canSummarise=r.optString("transcript").isNotBlank()
                        if(r.optJSONObject("permissions")?.optBoolean("aiReview")!=true)Text("You do not have permission to view or request AI call insights.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                        else if(localAI)Button(enabled=consent&&canSummarise,onClick={act("localAnalyse")}){Icon(Icons.Filled.AutoAwesome,null);Spacer(Modifier.width(6.dp));Text("Summarise (local AI)")}
                        else if(cloudAI)Button(enabled=consent&&cloudConsent&&canSummarise,onClick={act("analyse")}){Icon(Icons.Filled.AutoAwesome,null);Spacer(Modifier.width(6.dp));Text(if(gateway)"Summarise with Neon AI Gateway" else "Summarise with OpenAI")}
                        else Text("AI summaries are not enabled on this server.",color=Brand.Sub,style=MaterialTheme.typography.bodySmall)
                        val brief=r.optJSONObject("brief")
                        if(brief==null)Text(if(canSummarise)"No summary yet." else "Save a transcript first.",color=Brand.Sub,style=MaterialTheme.typography.bodySmall)
                        else{
                            Pill(if(r.optBoolean("reviewed"))"Approved" else "AI draft — verify against the call",if(r.optBoolean("reviewed"))Brand.Green else Brand.Warn,if(r.optBoolean("reviewed"))Brand.Pale else Brand.WarnBg)
                            brief.keys().forEach{k->val v=brief.optString(k);if(v.isNotBlank())KeyValue(k.replaceFirstChar{it.uppercase()},v)}
                            if(!r.optBoolean("reviewed"))Button(onClick={act("approve")}){Text("Approve summary")}
                        }
                    }
                }
            }
        }
    }
}

// ---------- Unified inbox ----------

@Composable
fun InboxScreen(vm:CrmViewModel,nav:NavHostController){
    val data by vm.data.collectAsStateWithLifecycle()
    val channels by vm.channels.collectAsStateWithLifecycle()
    val status by vm.status.collectAsStateWithLifecycle()
    val access by vm.access.collectAsStateWithLifecycle()
    val online by vm.online.collectAsStateWithLifecycle()
    var channel by rememberSaveable{mutableStateOf("All")}
    var query by rememberSaveable{mutableStateOf("")}
    var unreadOnly by rememberSaveable{mutableStateOf(false)}
    val external=status?.optBoolean("external")==true
    val linked=(0 until channels.length()).map{channels.getJSONObject(it)}
    val list=data.threads.filter{t->
        (channel=="All"||t.lead.optString("channel")==channel)&&(!unreadOnly||t.unread)&&(query.isBlank()||(t.lead.optString("name")+t.last.optString("body")).contains(query,true))
    }
    ScreenFrame(vm,nav,"Inbox",subtitle="${data.threads.count{it.unread}} unread · ${linked.size} channel(s) linked",actions={
        IconButton(enabled=online,onClick={vm.refreshChannels();vm.syncNow()}){Icon(Icons.Filled.Refresh,"Refresh inbox")}
    }){
        Column(Modifier.padding(horizontal=16.dp,vertical=8.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            SearchField(query,{query=it},"Search conversations")
            FilterRow(listOf("All","WhatsApp","Instagram","Facebook").map{it to it},channel,{channel=it})
            Row(verticalAlignment=Alignment.CenterVertically){
                FilterChip(unreadOnly,{unreadOnly=!unreadOnly},label={Text("Unread only")})
                Spacer(Modifier.weight(1f))
                if(external&&access.can("inbox","edit"))linked.forEach{c->
                    TextButton(enabled=online,onClick={vm.run{
                        val r=withContext(Dispatchers.IO){vm.api().crm(JSONObject().put("op","sync").put("channel",c.optString("name")).put("account",c.optString("account")))}
                        vm.syncNow();vm.say("${c.optString("name")}: ${r.optInt("added")} new")
                    }}){Text("Sync "+c.optString("name"))}
                }
            }
            if(!external)Text("External channels are disabled by the administrator. Cached conversations remain readable.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
        }
        if(list.isEmpty())EmptyState(Icons.Filled.Inbox,if(data.threads.isEmpty())"No conversations" else "Nothing matches",
            if(data.threads.isEmpty())"Messages from WhatsApp, Instagram and Facebook appear here after the owner links channels on the web CRM." else "Change the channel or search.")
        else LazyColumn(contentPadding=PaddingValues(start=16.dp,end=16.dp,bottom=24.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            items(list,key={it.lead.optString("id")}){t->
                ListRow(t.lead.optString("name"),(if(t.last.optString("dir")=="out")"You: " else "")+t.last.optString("body"),
                    leading={Avatar(t.lead.optString("name"),t.lead.optString("channel"))},
                    meta=t.lead.optString("channel")+" · "+when_(t.last.optLong("created")),
                    trailing={if(t.unread)Box(Modifier.size(10.dp).background(Brand.Green,RoundedCornerShape(5.dp)))}){nav.navigate(Routes.thread(t.lead.optString("id")))}
            }
        }
    }
}

@Composable
fun ThreadScreen(vm:CrmViewModel,nav:NavHostController,id:String){
    val data by vm.data.collectAsStateWithLifecycle()
    val status by vm.status.collectAsStateWithLifecycle()
    val access by vm.access.collectAsStateWithLifecycle()
    val online by vm.online.collectAsStateWithLifecycle()
    val customer=data.byId[id]
    val external=status?.optBoolean("external")==true
    var reply by remember(id){mutableStateOf("")}
    var template by remember(id){mutableStateOf(false)}
    var templateName by remember(id){mutableStateOf("")}
    var language by remember(id){mutableStateOf("en")}
    var parameters by remember(id){mutableStateOf("")}
    var quickReplyMenu by remember(id){mutableStateOf(false)}
    var commentId by remember(id){mutableStateOf("")}
    var nonce by remember(id){mutableStateOf(UUID.randomUUID().toString())}
    var confirm by remember{mutableStateOf<JSONObject?>(null)}
    ScreenFrame(vm,nav,customer?.optString("name")?:"Conversation",subtitle=customer?.optString("channel"),back=true,actions={
        if(customer!=null)IconButton(onClick={nav.navigate(Routes.lead(id))}){Icon(Icons.Filled.Person,"Customer details")}
    }){
        if(customer==null){EmptyState(Icons.Filled.Inbox,"Conversation not available","It may be outside your access.");return@ScreenFrame}
        val ch=customer.optString("channel")
        val account=vm.channelAccount(ch)
        val thread=data.messages[id].orEmpty()
        val unread=thread.firstOrNull()?.let{it.optString("dir")=="in"&&it.optLong("created")>customer.optLong("readAt")}==true
        val recent=thread.any{it.optString("dir")=="in"&&!it.optBoolean("comment")&&System.currentTimeMillis()-it.optLong("created") in 0L until 86_400_000L}
        val allowed=!customer.optBoolean("archived")&&customer.optString("permission")!="Opted out"
        val allowedTemplate=ch=="WhatsApp"&&customer.optString("permission")=="Opted in"
        LazyColumn(Modifier.weight(1f).fillMaxWidth(),reverseLayout=true,contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            items(thread.take(200),key={it.optString("id")}){m->
                val mine=m.optString("dir")!="in"
                Row(Modifier.fillMaxWidth(),horizontalArrangement=if(mine)Arrangement.End else Arrangement.Start){
                    Column(Modifier.widthIn(max=320.dp).background(if(mine)Brand.Pale else Color.White,RoundedCornerShape(14.dp)).padding(10.dp)){
                        if(m.optBoolean("comment"))Text("Public comment",style=MaterialTheme.typography.labelSmall,color=Brand.Warn)
                        Text(m.optString("body"))
                        Text(when_(m.optLong("created")),style=MaterialTheme.typography.labelSmall,color=Brand.Sub)
                        if(m.optBoolean("comment")&&!mine&&ch!="WhatsApp")TextButton(onClick={commentId=m.optString("id");template=false}){Text("Reply publicly")}
                    }
                }
            }
        }
        Surface(color=Color.White,shadowElevation=4.dp){Column(Modifier.fillMaxWidth().padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            if(unread&&access.can("leads","edit"))TextButton(onClick={vm.queue(leadEdit(customer).put("readAt",System.currentTimeMillis()),done="Marked read")}){Icon(Icons.Filled.DoneAll,null);Text(" Mark as read")}
            when{
                !external->Text("Sending is disabled by the administrator.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                account==null->Text("$ch is not linked. The owner links channels on the web CRM.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                !allowed->Text("Archived or opted-out customer. Sending disabled.",style=MaterialTheme.typography.bodySmall,color=Brand.Danger)
                !access.can("inbox","create")->Text("Your access is read-only for the inbox.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                !online->Text("Replies need a connection; nothing is sent in the background.",style=MaterialTheme.typography.bodySmall,color=Brand.Warn)
                else->{
                    if(!recent&&commentId.isEmpty())Text("Outside the 24-hour service window. WhatsApp needs an approved template and opt-in.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                    if(commentId.isNotEmpty())AssistChip(onClick={commentId=""},label={Text("Public comment reply · clear")})
                    if(allowedTemplate&&commentId.isEmpty())CheckRow(template,{template=it},"Approved WhatsApp template")
                    if(template){
                        Field(templateName,{templateName=it},"Approved template name");Field(language,{language=it},"Locale e.g. en");Field(parameters,{parameters=it},"Body parameters, one per line",lines=2)
                    }
                    if(!template&&data.kind("snippet").isNotEmpty())Box{
                        TextButton(onClick={quickReplyMenu=true}){Icon(Icons.Filled.Forum,null);Text(" Quick replies")}
                        DropdownMenu(expanded=quickReplyMenu,onDismissRequest={quickReplyMenu=false}){
                            data.kind("snippet").forEach{s->DropdownMenuItem(text={Text(s.optString("title"))},onClick={
                                reply=s.optString("body").replace("{name}",customer.optString("name")).replace("{service}",customer.optString("service"));quickReplyMenu=false
                            })}
                        }
                    }
                    val valid=if(template)allowedTemplate&&templateName.isNotBlank()&&language.isNotBlank() else reply.isNotBlank()&&(recent||commentId.isNotEmpty())
                    Row(verticalAlignment=Alignment.CenterVertically){
                        if(!template)OutlinedTextField(reply,{reply=it.take(2000)},placeholder={Text("Reply")},modifier=Modifier.weight(1f),shape=RoundedCornerShape(20.dp),maxLines=4) else Spacer(Modifier.weight(1f))
                        IconButton(enabled=valid,onClick={
                            val d=JSONObject().put("body",if(template)"" else reply.trim())
                            if(template)d.put("template",templateName.trim()).put("language",language.trim()).put("parameters",JSONArray(parameters.lines().map{it.trim()}.filter{it.isNotEmpty()}))
                            confirm=JSONObject().put("op","send").put("id",id).put("rev",customer.optInt("rev")).put("channel",ch).put("account",account).put("data",d).put("nonce",nonce).also{if(commentId.isNotEmpty())it.put("comment",commentId)}
                        }){Icon(Icons.AutoMirrored.Filled.Send,"Review and send",tint=if(valid)Brand.Green else Brand.Sub)}
                    }
                }
            }
        }}
    }
    val action=confirm
    if(action!=null)ConfirmDialog("Send this reply?","This makes a real request to ${action.optString("channel")} from the connected business account. There is no automatic retry.","Send",false,{
        vm.run{
            withContext(Dispatchers.IO){vm.api().crm(action)}
            reply="";template=false;templateName="";parameters="";commentId="";nonce=UUID.randomUUID().toString()
            vm.syncNow();vm.say("Sent. Refreshing conversation.")
        }
    },{confirm=null})
}

// ---------- Social planner ----------

@Composable
fun SocialScreen(vm:CrmViewModel,nav:NavHostController){
    val data by vm.data.collectAsStateWithLifecycle()
    val access by vm.access.collectAsStateWithLifecycle()
    val profile by vm.profile.collectAsStateWithLifecycle()
    val status by vm.status.collectAsStateWithLifecycle()
    val online by vm.online.collectAsStateWithLifecycle()
    var filter by rememberSaveable{mutableStateOf("planned")}
    var confirm by remember{mutableStateOf<JSONObject?>(null)}
    val canPublish=profile?.optBoolean("canPublish")==true&&status?.optBoolean("external")==true
    val now=System.currentTimeMillis()
    val list=data.posts.filter{p->val pub=p.optLong("published")>0
        when(filter){"planned"->!pub&&p.optLong("due")>0;"drafts"->!pub&&p.optLong("due")<=0;"overdue"->!pub&&p.optLong("due") in 1 until now;"published"->pub;else->true}
    }.let{if(filter=="planned")it.sortedBy{p->p.optLong("due")} else it}
    ScreenFrame(vm,nav,"Social planner",subtitle="${data.posts.count{it.optLong("published")==0L}} unpublished",back=true,
        fab={if(access.can("social","create"))ExtendedFloatingActionButton(onClick={nav.navigate(Routes.post())},icon={Icon(Icons.Filled.Add,null)},text={Text("New post")},containerColor=Brand.Green,contentColor=Color.White)}){
        Column(Modifier.padding(horizontal=16.dp,vertical=8.dp)){FilterRow(listOf("planned" to "Planned","drafts" to "Unscheduled","overdue" to "Overdue","published" to "Published","all" to "All"),filter,{filter=it})}
        if(list.isEmpty())EmptyState(Icons.Filled.CalendarMonth,"No posts here","Plan Facebook and Instagram posts; publish manually when ready.")
        else LazyColumn(contentPadding=PaddingValues(start=16.dp,end=16.dp,bottom=96.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            items(list,key={it.optString("id")}){p->
                val published=p.optLong("published")>0
                val account=vm.channelAccount(p.optString("channel"))
                CrmCard(onClick={if(!published)nav.navigate(Routes.post(p.optString("id")))}){
                    Row(verticalAlignment=Alignment.CenterVertically){
                        Pill(p.optString("channel"),Color.White,Brand.channel(p.optString("channel")));Spacer(Modifier.width(8.dp))
                        Text(if(published)"Published "+when_(p.optLong("published")) else if(p.optLong("due")>0)"Planned "+when_(p.optLong("due")) else "Draft",style=MaterialTheme.typography.labelMedium,color=if(!published&&p.optLong("due") in 1 until now)Brand.Danger else Brand.Sub,modifier=Modifier.weight(1f))
                        if(p.optBoolean("pendingSync"))Pill("Waiting to sync",Brand.Warn,Brand.WarnBg)
                    }
                    Text(p.optString("body"),modifier=Modifier.padding(top=6.dp),maxLines=4)
                    if(p.optString("image").isNotBlank())Text(p.optString("image"),style=MaterialTheme.typography.labelSmall,color=Brand.Blue,maxLines=1)
                    if(!published&&canPublish&&access.can("social","edit"))OutlinedButton(enabled=online&&account!=null&&!p.optBoolean("pendingSync"),onClick={
                        confirm=JSONObject().put("op","publish").put("id",p.optString("id")).put("rev",p.optInt("rev")).put("channel",p.optString("channel")).put("account",account)
                    },modifier=Modifier.padding(top=6.dp)){Text(if(account==null)"Channel not linked" else "Review & publish")}
                }
            }
        }
    }
    val action=confirm
    if(action!=null)ConfirmDialog("Publish this post?","This publishes to ${action.optString("channel")} now using the connected business account. There is no automatic retry.","Publish",false,{
        vm.run{withContext(Dispatchers.IO){vm.api().crm(action)};vm.syncNow();vm.say("Published")}
    },{confirm=null})
}

@Composable
fun PostEditScreen(vm:CrmViewModel,nav:NavHostController,id:String?){
    val data by vm.data.collectAsStateWithLifecycle()
    val access by vm.access.collectAsStateWithLifecycle()
    val record=id?.let{data.byId[it]}
    val creating=record==null
    val key=(id?:"new")+(record?.optInt("rev")?:0)
    var channel by remember(key){mutableStateOf(record?.optString("channel")?:"Facebook")}
    var body by remember(key){mutableStateOf(record?.optString("body").orEmpty())}
    var image by remember(key){mutableStateOf(record?.optString("image").orEmpty())}
    var due by remember(key){mutableStateOf(record?.optLong("due")?.takeIf{it>0})}
    var confirmDelete by remember{mutableStateOf(false)}
    val imageOk=image.isBlank()||(image.startsWith("https://")&&image.length<=2048)
    val valid=body.isNotBlank()&&body.length<=2200&&imageOk&&(channel!="Instagram"||image.startsWith("https://"))
    ScreenFrame(vm,nav,if(creating)"New post" else "Edit post",back=true,actions={
        if(!creating&&access.can("social","delete"))IconButton(onClick={confirmDelete=true}){Icon(Icons.Filled.Delete,"Delete draft")}
    }){
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp).widthIn(max=640.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            FilterRow(listOf("Facebook" to "Facebook","Instagram" to "Instagram"),channel,{channel=it})
            Field(body,{body=it.take(2200)},"Caption (${body.length}/2200)",lines=5)
            Field(image,{image=it.trim()},if(channel=="Instagram")"Public HTTPS image URL *" else "Public HTTPS image URL (optional)",error=if(imageOk)null else "Use an https:// address")
            DateTimeField("Planned for",due,{due=it},allowClear=true)
            Button(enabled=valid,modifier=Modifier.fillMaxWidth().height(48.dp),onClick={
                val out=(record?.let{pick(it,listOf("id","kind","rev"))}?:JSONObject().put("id",UUID.randomUUID().toString()).put("kind","post"))
                    .put("channel",channel).put("body",body.trim()).put("image",image).put("due",due?:JSONObject.NULL)
                vm.queue(out,done=if(creating)"Draft saved" else "Draft updated"){nav.popBackStack()}
            }){Text("Save draft")}
            Text("Publishing is always a separate, confirmed online step.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
        }
    }
    if(confirmDelete&&record!=null)ConfirmDialog("Delete draft?","The draft is removed for everyone.","Delete",true,{vm.remove(record){nav.popBackStack()}},{confirmDelete=false})
}
