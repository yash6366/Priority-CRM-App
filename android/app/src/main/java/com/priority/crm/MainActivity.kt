package com.priority.crm

import android.Manifest
import android.os.Build
import android.app.role.RoleManager
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.Alignment
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import java.io.File
import java.text.DateFormat
import java.util.Date
import java.util.UUID

class MainActivity:ComponentActivity() {
    private var player:android.media.MediaPlayer?=null
    private var playbackFile:File?=null
    private fun stopPlayback(){player?.release();player=null;playbackFile?.delete();playbackFile=null}
    override fun onStop(){stopPlayback();super.onStop()}
    override fun onDestroy(){stopPlayback();super.onDestroy()}

    override fun onCreate(savedInstanceState:Bundle?){
        super.onCreate(savedInstanceState)
        cacheDir.listFiles()?.filter{it.name.startsWith("review-") && it.name.endsWith(".audio")}?.forEach{it.delete()}
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        setContent { Crm() }
    }
    @Composable private fun Crm(){
        val ctx=this
        val db=remember{CrmDatabase.get(ctx)}
        val dao=db.dao()
        val records by dao.observe().collectAsState(initial=emptyList())
        val pending by dao.pendingFlow().collectAsState(initial=emptyList())
        val scope=rememberCoroutineScope()
        var session by remember{mutableStateOf(Vault(ctx).load())}
        var origin by remember{mutableStateOf(session?.origin.orEmpty())}
        var email by remember{mutableStateOf(session?.email.orEmpty())}
        var password by remember{mutableStateOf("")}
        var message by remember{mutableStateOf("")}
        var busy by remember{mutableStateOf(false)}
        var tab by remember{mutableStateOf("Dashboard")}
        var search by remember{mutableStateOf("")}
        var lead by remember{mutableStateOf<JSONObject?>(null)}
        var call by remember{mutableStateOf<JSONObject?>(null)}
        var review by remember{mutableStateOf<JSONObject?>(null)}
        var create by remember{mutableStateOf("")}
        var note by remember{mutableStateOf("")}
        var consent by remember{mutableStateOf(false)}
        var pickTarget by remember{mutableStateOf<Pair<String,Int>?>(null)}
        var pickIdentity by remember{mutableStateOf<String?>(null)}
        var callHistory by remember{mutableStateOf<List<HistoryCall>>(emptyList())}
        var logoutConfirm by remember{mutableStateOf(false)}
        var localAvailable by remember{mutableStateOf(false)}
        var external by remember{mutableStateOf(false)}
        var cloudAvailable by remember{mutableStateOf(false)}
        var cloudTranscribeAvailable by remember{mutableStateOf(false)}
        var aiGatewayAvailable by remember{mutableStateOf(false)}
        var cloudConsent by remember{mutableStateOf(false)}
        var remindersEnabled by remember{mutableStateOf(ctx.getSharedPreferences(Reminders.PREF,MODE_PRIVATE).getBoolean("enabled",false))}
        var callerIdEnabled by remember{mutableStateOf(ctx.getSharedPreferences("crm_caller_id",MODE_PRIVATE).getBoolean("enabled",false))}
        var isOwner by remember{mutableStateOf(session?.identity!=null&&ctx.getSharedPreferences(Reminders.PREF,MODE_PRIVATE).getString("owner_identity","")==session?.identity)}
        var editLead by remember{mutableStateOf<JSONObject?>(null)}
        var editBoard by remember{mutableStateOf<JSONObject?>(null)}
        var editEntry by remember{mutableStateOf<JSONObject?>(null)}
        val profile=records.firstOrNull{it.kind=="profile"}?.let{Sync.record(it).optJSONObject("config")}
        val brand=profile?.optString("name")?.takeIf{it.isNotBlank()}?:getString(R.string.app_name)
        val primary=try{Color(android.graphics.Color.parseColor(profile?.optString("accent")?:"#057861"))}catch(_:Exception){Color(0xff057861)}
        val active=session?.let{it.expiry>System.currentTimeMillis()}==true
        fun task(block:suspend ()->Unit){
            if(busy)return
            busy=true;message=""
            scope.launch{
                try{block()}catch(e:Exception){ message=e.message?:"Operation failed" }
                finally{busy=false}
            }
        }
        fun api():Api {val s=session?:error("Sign in first");require(s.expiry>System.currentTimeMillis()){"Session expired. Sign in again."};return Api(s.origin,s.cookie)}
        fun queue(data:JSONObject,op:String="save"){
            task{
                withContext(Dispatchers.IO){Sync.lock.withLock{
                    require(Vault(ctx).load()?.identity==session?.identity){"Sign in again"}
                    dao.enqueue(Pending(UUID.randomUUID().toString(),op,Sync.payload(op,data).toString()))
                }}
                Sync.schedule(ctx);Reminders.schedule(ctx);message="Saved to offline queue. Sync will run when connected.";create=""
            }
        }
        fun openReview(c:JSONObject){
            call=c;review=null;consent=false;cloudConsent=false;note=""
            task{review=withContext(Dispatchers.IO){api().voice(Sync.review("read",c.getString("id")))}}
        }
        fun log(l:JSONObject,direction:String,outcome:String,seconds:Long,n:String,stable:String=UUID.randomUUID().toString()){
            queue(JSONObject().put("id",stable).put("kind","call").put("lead",l.getString("id")).put("direction",direction).put("outcome",outcome).put("minutes",seconds/60.0).put("note",n))
            callHistory=emptyList()
        }
        val notificationPermission=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){granted->
            if(granted){Reminders.optIn(ctx,true);remindersEnabled=true}else message="Notification permission denied. Tasks remain visible in CRM."
        }
        val screeningRole=rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()){
            val granted=Build.VERSION.SDK_INT>=29 && getSystemService(RoleManager::class.java).isRoleHeld(RoleManager.ROLE_CALL_SCREENING)
            callerIdEnabled=granted
            ctx.getSharedPreferences("crm_caller_id",MODE_PRIVATE).edit().putBoolean("enabled",granted).apply()
            message=if(granted)"Caller identification enabled. Calls are never blocked." else "Caller identification not enabled."
        }
        val permission=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){granted->
            val selected=lead
            if(granted && selected!=null)task{callHistory=withContext(Dispatchers.IO){Phone.history(ctx,selected.optString("phone"))}}
            else message="Call history unavailable; log calls manually."
        }
        val picker=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){uri->
            val selected=pickTarget;val identity=pickIdentity
            pickTarget=null;pickIdentity=null
            if(uri!=null && selected!=null && identity!=null){
                task{
                    withContext(Dispatchers.IO){Sync.lock.withLock{
                        require(Vault(ctx).load()?.let{it.origin+"|"+it.identity}==identity){"Sign in again"}
                        val p=Phone.importRecording(ctx,uri,selected.first,selected.second)
                        try{dao.enqueue(p)}catch(e:Exception){File(ctx.filesDir,"recordings/"+p.file).delete();throw e}
                    }}
                    Sync.schedule(ctx);consent=false;message="Recording queued privately. Refresh the call after sync."
                }
            }
        }
        fun runReview(action:String){
            val c=call?:return;val r=review?:return
            task{
                val x=Sync.review(action,c.getString("id")).put("version",r.getInt("version")).put("consent",consent).put("nonce",UUID.randomUUID().toString())
                if(action=="text")x.put("text",note)
                review=withContext(Dispatchers.IO){api().voice(x)}
                consent=false;cloudConsent=false;message="Review updated"
            }
        }
        LaunchedEffect(session){
            if(active){
                Sync.schedule(ctx)
                try{
                    val status=withContext(Dispatchers.IO){api().auth("status")}
                    if(status.optJSONObject("user")==null){
                        withContext(Dispatchers.IO){Sync.lock.withLock{Vault(ctx).clear();Sync.purge(ctx)}}
                        session=null
                    }else {localAvailable=status.optBoolean("localAI");external=status.optBoolean("external");cloudAvailable=status.optBoolean("cloudAI");cloudTranscribeAvailable=status.optBoolean("cloudTranscribe");aiGatewayAvailable=status.optBoolean("aiGateway");isOwner=status.optJSONObject("user")?.optBoolean("owner")==true;ctx.getSharedPreferences(Reminders.PREF,MODE_PRIVATE).edit().putString("owner_identity",if(isOwner)session!!.identity else "").apply()}
                }catch(_:Exception){}
            }
        }
        LaunchedEffect(Unit){
            while(true){
                kotlinx.coroutines.delay(3000)
                val saved=Vault(ctx).load()
                if(session!=null && saved==null){session=null;lead=null;call=null;editLead=null;editBoard=null;editEntry=null;remindersEnabled=false;callerIdEnabled=false;isOwner=false}
                if(session?.expiry?.let{it<=System.currentTimeMillis()}==true){lead=null;call=null;session=session?.copy(expiry=0)}
            }
        }
        MaterialTheme(
            colorScheme=lightColorScheme(primary=primary,onPrimary=Color.White,primaryContainer=primary.copy(alpha=0.12f),onPrimaryContainer=Color(0xff17222c),
                background=Color(0xfff6f8fa),surface=Color.White,onSurface=Color(0xff17222c),onSurfaceVariant=Color(0xff647283),outline=Color(0xffe3e8ed)),
            shapes=Shapes(small=RoundedCornerShape(9.dp),medium=RoundedCornerShape(15.dp),large=RoundedCornerShape(18.dp)),
            typography=crmTypography()
        ){
            Surface(Modifier.fillMaxSize().safeDrawingPadding(),color=MaterialTheme.colorScheme.background){
                if(!active){
                    Column(Modifier.fillMaxSize().padding(24.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(12.dp)){
                        Spacer(Modifier.height(28.dp))
                        Image(painterResource(R.drawable.brand_logo),contentDescription="Priority CRM logo",modifier=Modifier.width(200.dp).height(76.dp),contentScale=ContentScale.Fit)
                        Text(getString(R.string.app_name),style=MaterialTheme.typography.headlineLarge,fontWeight=FontWeight.Bold)
                        Text("Connect to your company's private CRM.")
                        OutlinedTextField(origin,{origin=it},label={Text("CRM HTTPS address")},singleLine=true,modifier=Modifier.fillMaxWidth())
                        OutlinedTextField(email,{email=it},label={Text("Employee email")},singleLine=true,modifier=Modifier.fillMaxWidth())
                        OutlinedTextField(password,{password=it},label={Text("Password")},visualTransformation=PasswordVisualTransformation(),modifier=Modifier.fillMaxWidth())
                        Button(enabled=!busy,onClick={task{
                            val address=Rules.origin(origin)
                            val next=withContext(Dispatchers.IO){Api(address).login(email,password)}
                            withContext(Dispatchers.IO){Sync.lock.withLock{
                                val old=Vault(ctx).load()
                                if(old==null || old.identity!=next.identity || old.origin!=next.origin){
                                    require(dao.pending().isEmpty()){"Pending work belongs to the previous account. Sign in there, or clear local data."}
                                    Sync.purge(ctx)
                                }
                                Vault(ctx).save(next)
                            }}
                            password="";session=next;tab="Dashboard";Sync.schedule(ctx)
                        }},modifier=Modifier.fillMaxWidth()){Text("Sign in")}
                        OutlinedButton(enabled=!busy,onClick={logoutConfirm=true}){Text("Clear local data")}
                        Text("First-time owner setup and employee invitations are completed on the web CRM.")
                        if(busy)LinearProgressIndicator(Modifier.fillMaxWidth())
                        if(message.isNotEmpty())Text(message,color=MaterialTheme.colorScheme.error)
                    }
                }else{
                    Column(Modifier.fillMaxSize().padding(12.dp)){
                        Row(Modifier.fillMaxWidth().background(Color.White,RoundedCornerShape(15.dp)).padding(12.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
                            Image(painterResource(R.drawable.brand_icon),contentDescription="Priority CRM",modifier=Modifier.size(42.dp))
                            Column(Modifier.weight(1f)){Text(brand,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.SemiBold);Text(session!!.email,style=MaterialTheme.typography.bodySmall)}
                            TextButton(onClick={logoutConfirm=true}){Text("Sign out")}
                        }
                        Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                            listOf("Dashboard","Inbox","Leads","Pipeline","Workflows","Tasks","Calls","Social planner","Sync queue").forEach{t->
                                FilterChip(selected=tab==t,onClick={stopPlayback();tab=t;lead=null;call=null;review=null;callHistory=emptyList()},label={Text(t)})
                            }
                        }
                        if(busy)LinearProgressIndicator(Modifier.fillMaxWidth())
                        if(message.isNotEmpty())Text(message,style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.primary)
                        val all=records.map{Sync.record(it)}
                        when{
                            tab=="Dashboard"->Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(12.dp)){
                                Text("Dashboard",style=MaterialTheme.typography.headlineSmall)
                                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(10.dp)){
                                    Metric("Leads",records.count{it.kind=="lead"},Modifier.weight(1f));Metric("Calls",records.count{it.kind=="call"},Modifier.weight(1f))
                                }
                                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(10.dp)){
                                    Metric("Open tasks",all.count{it.optString("kind")=="task"&&!it.optBoolean("done")},Modifier.weight(1f));Metric("Pending sync",pending.size,Modifier.weight(1f))
                                }
                                Button(onClick={Sync.schedule(ctx);message="Sync requested"}){Text("Sync now")}
                                Text("Last sync: "+ctx.getSharedPreferences("sync_status",MODE_PRIVATE).getLong("last",0).let{if(it==0L)"Not yet" else DateFormat.getDateTimeInstance().format(Date(it))})
                                Text("Local AI: "+if(localAvailable)"Enabled" else "Disabled")
                                Text("Cloud AI: "+if(cloudAvailable)"Configured" else "Disabled")
                                Row{Checkbox(remindersEnabled,{on->
                                    if(!on){Reminders.optIn(ctx,false);remindersEnabled=false}
                                    else if(Reminders.permitted(ctx)){Reminders.optIn(ctx,true);remindersEnabled=true}
                                    else if(Build.VERSION.SDK_INT>=33)notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
                                });Column(Modifier.padding(top=8.dp)){Text("Assigned follow-up notifications");Text("Best-effort background reminders; open CRM for exact task status.",style=MaterialTheme.typography.bodySmall)}}
                                if(BuildConfig.CALL_LOG_ENABLED&&Build.VERSION.SDK_INT>=29)Row{
                                    Checkbox(callerIdEnabled,{on->
                                        if(!on){callerIdEnabled=false;ctx.getSharedPreferences("crm_caller_id",MODE_PRIVATE).edit().putBoolean("enabled",false).apply()}
                                        else {
                                            val role=getSystemService(RoleManager::class.java)
                                            if(!role.isRoleAvailable(RoleManager.ROLE_CALL_SCREENING))message="Caller identification role unavailable"
                                            else if(role.isRoleHeld(RoleManager.ROLE_CALL_SCREENING)){callerIdEnabled=true;ctx.getSharedPreferences("crm_caller_id",MODE_PRIVATE).edit().putBoolean("enabled",true).apply()}
                                            else screeningRole.launch(role.createRequestRoleIntent(RoleManager.ROLE_CALL_SCREENING))
                                        }
                                    })
                                    Column(Modifier.padding(top=8.dp)){Text("Identify known CRM callers");Text("Internal build, Android 10+. Requires call-screening role and notifications. No calls are blocked.",style=MaterialTheme.typography.bodySmall)}
                                }

                                Text("External providers: "+if(external)"Enabled by administrator" else "Disabled")
                                OutlinedButton(onClick={startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(session!!.origin)))}){Text("Open web admin & social channels")}
                                Text("Your app can work with cached CRM data while offline. Pending changes are visible in Queue. Keep your phone locked and sign out before sharing it.")
                            }
                            (tab=="Leads" || tab=="Pipeline") && lead!=null->Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
                                val l=all.firstOrNull{it.optString("id")==lead!!.optString("id")}?:lead!!
                                TextButton(onClick={lead=null;callHistory=emptyList()}){Text(if(tab=="Pipeline")"Back to pipeline" else "Back to leads")}
                                Text(l.optString("name"),style=MaterialTheme.typography.headlineSmall);Text(l.optString("phone"));Text(l.optString("service")+" • "+l.optString("stage"))
                                OutlinedButton(onClick={editLead=l}){Text("Edit customer")}
                                val allowed=l.optString("permission")!="Opted out"&&!l.optBoolean("archived")
                                var authorized by remember(l.getString("id"),l.optInt("rev")){mutableStateOf(false)}
                                Row{Checkbox(authorized,{authorized=it});Text("I am authorised to contact this customer.",Modifier.padding(top=12.dp))}
                                Button(enabled=allowed&&authorized,onClick={try{Phone.dial(ctx,l.optString("phone"))}catch(e:Exception){message=e.message?:"Dialer unavailable"}}){Text("Open SIM dialer")}
                                Text("Choose SIM in the phone dialer. Cached permission may be stale; confirm current contact eligibility before calling.")
                                if(external){
                                    var exotelConsent by remember(l.optString("id"),l.optInt("rev")){mutableStateOf(false)}
                                    Row{Checkbox(exotelConsent,{exotelConsent=it});Text("Customer has agreed to Exotel recording.",Modifier.padding(top=10.dp))}
                                    OutlinedButton(enabled=allowed&&authorized&&exotelConsent&&!busy,onClick={task{
                                        withContext(Dispatchers.IO){api().voice(JSONObject().put("action","dial").put("lead",l.getString("id")).put("rev",l.getInt("rev")).put("consent",true).put("authorized",true).put("nonce",UUID.randomUUID().toString()))}
                                        exotelConsent=false;Sync.schedule(ctx);message="Call requested. Check your registered phone."
                                    }}){Text("Call using optional Exotel")}
                                }

                                OutlinedButton(onClick={create="call"}){Text("Log a call")}
                                OutlinedButton(onClick={create="task"}){Text("Add follow-up")}
                                if(BuildConfig.CALL_LOG_ENABLED)OutlinedButton(onClick={
                                    if(checkSelfPermission(Manifest.permission.READ_CALL_LOG)==android.content.pm.PackageManager.PERMISSION_GRANTED)task{callHistory=withContext(Dispatchers.IO){Phone.history(ctx,l.optString("phone"))}}
                                    else permission.launch(Manifest.permission.READ_CALL_LOG)
                                }){Text("Look up this lead's call history")}
                                callHistory.forEach{h->
                                    Card(Modifier.fillMaxWidth()){Column(Modifier.padding(12.dp)){Text(DateFormat.getDateTimeInstance().format(Date(h.date)));Text("${h.direction} • ${h.outcome} • ${h.duration}s")
                                        TextButton(onClick={
                                            val stable=UUID.nameUUIDFromBytes((session!!.identity+l.getString("id")+h.date+h.direction).toByteArray()).toString()
                                            log(l,h.direction,h.outcome,h.duration,"Device history: "+DateFormat.getDateTimeInstance().format(Date(h.date)),stable)
                                        }){Text("Import this call")}
                                    }}
                                }
                                if(!allowed)Text("This lead is opted out or archived. Outbound dialling disabled.")
                                Text("Stage",style=MaterialTheme.typography.titleMedium)
                                Row(Modifier.horizontalScroll(rememberScrollState())){listOf("New","Contacted","Qualified","Proposal","Won","Lost").forEach{stage->
                                    FilterChip(selected=l.optString("stage")==stage,onClick={
                                        val updated=JSONObject(l.toString()).put("stage",stage)
                                        // Strip server-only fields so retry comparison is deterministic.
                                        val edit=JSONObject();listOf("id","kind","rev","name","company","phone","email","city","service","channel","stage","value","owner","permission","archived","tags").forEach{key->if(updated.has(key))edit.put(key,updated.get(key))}
                                        queue(edit)
                                    },label={Text(stage)})
                                }}
                            }
                            tab=="Leads"->Column{
                                Row{OutlinedTextField(search,{search=it},label={Text("Search leads")},modifier=Modifier.weight(1f),singleLine=true);TextButton(onClick={editLead=JSONObject()}){Text("Add")}}
                                LazyColumn(verticalArrangement=Arrangement.spacedBy(8.dp)){items(all.filter{it.optString("kind")=="lead"&&(it.optString("name")+it.optString("phone")+it.optString("service")).contains(search,true)},key={it.getString("id")}){l->Tile(l.optString("name"),l.optString("stage")+" · "+l.optString("service"),l.optString("phone")){lead=l}}}
                            }
                            tab=="Pipeline"->LazyColumn(verticalArrangement=Arrangement.spacedBy(10.dp)){
                                items(listOf("New","Contacted","Qualified","Proposal","Won","Lost")){stage->
                                    val group=all.filter{it.optString("kind")=="lead" && !it.optBoolean("archived") && it.optString("stage")==stage}
                                    Card(Modifier.fillMaxWidth(),colors=CardDefaults.cardColors(containerColor=Color.White)){
                                        Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                                            Text("$stage · ${group.size}",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.SemiBold)
                                            group.forEach{l->Tile(l.optString("name"),l.optString("service"),l.optString("phone")){lead=l}}
                                        }
                                    }
                                }
                            }
                            tab=="Calls"&&call!=null->Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
                                TextButton(onClick={stopPlayback();call=null;review=null}){Text("Back to calls")}
                                Text("Call review",style=MaterialTheme.typography.headlineSmall)
                                Text(call!!.optString("outcome")+" · "+call!!.optString("minutes")+" min")
                                OutlinedButton(onClick={openReview(call!!)}){Text("Refresh review")}
                                Text("Import an existing recording from a supported dialer (max 4 MB). This app does not intercept SIM audio.")
                                Row{Checkbox(consent,{consent=it});Text("Customer agreed to recording, storage and this processing.",Modifier.padding(top=10.dp))}
                                Button(enabled=review!=null&&consent&&!busy,onClick={pickTarget=Pair(call!!.getString("id"),review!!.getInt("version"));pickIdentity=session!!.origin+"|"+session!!.identity;picker.launch(arrayOf("audio/*","video/mp4","application/octet-stream"))}){Text("Choose recording")}
                                val r=review
                                if(r!=null){
                                    Text(if(r.optJSONObject("audio")!=null)"Private recording saved" else "No recording stored")
                                    if(r.optJSONObject("audio")!=null)Row{
                                        OutlinedButton(enabled=!busy,onClick={task{
                                            stopPlayback()
                                            val selected=call!!.getString("id")
                                            val f=File.createTempFile("review-",".audio",cacheDir)
                                            playbackFile=f
                                            try{
                                                withContext(Dispatchers.IO){api().downloadAudio(selected,r.getInt("version"),f)}
                                                if(!lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.STARTED))error("Return to the app to play the recording")
                                                player=android.media.MediaPlayer().apply{
                                                    setDataSource(f.absolutePath)
                                                    setOnCompletionListener{stopPlayback()}
                                                    setOnErrorListener{_,_,_->stopPlayback();message="Audio format not playable";true}
                                                    prepare();start()
                                                }
                                            }catch(e:Exception){stopPlayback();throw e}
                                        }}){Text("Play recording")}
                                        TextButton(onClick={stopPlayback()}){Text("Stop")}
                                    }
                                    if(cloudAvailable && !localAvailable)Row{Checkbox(cloudConsent,{cloudConsent=it});Text("I have permission for cloud AI processing. Charges may apply.",Modifier.padding(top=10.dp))}
                                    if(r.optJSONObject("audio")!=null && r.optString("transcript").isBlank()) {
                                        if(localAvailable)Button(enabled=consent&&!busy,onClick={runReview("localTranscribe")}){Text("Transcribe with Whisper")}
                                        else if(cloudTranscribeAvailable)Button(enabled=consent&&cloudConsent&&!busy,onClick={runReview("transcribe")}){Text("Transcribe with OpenAI")}
                                    }
                                    if(r.optString("transcript").isNotBlank())Text(r.optString("transcript"))
                                    OutlinedTextField(note,{note=it},label={Text("Paste or correct transcript")},modifier=Modifier.fillMaxWidth())
                                    OutlinedButton(enabled=consent&&note.isNotBlank()&&!busy,onClick={runReview("text")}){Text("Save transcript")}
                                    if(localAvailable)Button(enabled=consent&&r.optString("transcript").isNotBlank()&&!busy,onClick={runReview("localAnalyse")}){Text("Summarise with Ollama")}
                                    else if(cloudAvailable)Button(enabled=consent&&cloudConsent&&r.optString("transcript").isNotBlank()&&!busy,onClick={runReview("analyse")}){Text(if(aiGatewayAvailable)"Summarise with Neon AI Gateway" else "Summarise with OpenAI")}
                                    r.optJSONObject("brief")?.let{b->
                                        Text("AI draft — verify against the call",style=MaterialTheme.typography.titleMedium)
                                        b.keys().forEach{k->Text(k.replaceFirstChar{it.uppercase()}+": "+b.optString(k))}
                                        Button(enabled=!busy&&!r.optBoolean("reviewed"),onClick={runReview("approve")}){Text("Approve review")}
                                    }
                                }
                                Text("Playback requires a current connection and supported audio format.")
                            }
                            tab=="Calls"->LazyColumn(verticalArrangement=Arrangement.spacedBy(8.dp)){items(all.filter{it.optString("kind")=="call"}.sortedByDescending{it.optLong("created")},key={it.getString("id")}){c->
                                Tile(all.firstOrNull{it.optString("id")==c.optString("lead")}?.optString("name")?:"Customer",c.optString("direction")+" · "+c.optString("outcome"),c.optString("minutes")+" min"){openReview(c)}
                            }}
                            tab=="Tasks"->LazyColumn(verticalArrangement=Arrangement.spacedBy(8.dp)){items(all.filter{it.optString("kind")=="task"}.sortedBy{it.optLong("due")},key={it.getString("id")}){t->
                                Card(Modifier.fillMaxWidth()){Row(Modifier.padding(12.dp)){Checkbox(t.optBoolean("done"),{done->val data=JSONObject();listOf("id","kind","rev","title","due","done","lead","owner").forEach{k->if(t.has(k))data.put(k,t.get(k))};queue(data.put("done",done))});Column{Text(t.optString("title"));Text(DateFormat.getDateTimeInstance().format(Date(t.optLong("due"))))}}}
                            }}
                            tab=="Workflows"->LazyColumn(verticalArrangement=Arrangement.spacedBy(8.dp)){items(all.filter{it.optString("kind")=="workflow"},key={it.getString("id")}){w->
                                Card(Modifier.fillMaxWidth()){Column(Modifier.padding(12.dp)){Text(w.optJSONObject("config")?.optString("name")?:"Workflow",style=MaterialTheme.typography.titleMedium);TextButton(onClick={editBoard=w;editEntry=null}){Text("New record")};all.filter{it.optString("board")==w.optString("id")}.forEach{entry->
                                    Text(entry.optString("title")+" • "+entry.optString("stage"));TextButton(onClick={editBoard=w;editEntry=entry}){Text("Edit record")}
                                    val stages=w.optJSONObject("config")?.optJSONArray("stages")
                                    Row(Modifier.horizontalScroll(rememberScrollState())){
                                        if(stages!=null)for(i in 0 until stages.length()){
                                            val stage=stages.getString(i)
                                            FilterChip(selected=entry.optString("stage")==stage,onClick={
                                                val data=JSONObject()
                                                listOf("id","kind","rev","board","title","contact","stage","due","amount","values","lead","owner","note","archived").forEach{k->if(entry.has(k))data.put(k,entry.get(k))}
                                                queue(data.put("stage",stage),"studio")
                                            },label={Text(stage)})
                                        }
                                    }
                                };Text("Change workflow templates and definitions in web admin.")}}
                            }}
                            tab=="Inbox" || tab=="Social planner" -> key(tab,session!!.identity) {
                                Engagement(tab,all,{api()},external,{Sync.schedule(ctx)},{data->queue(data)})
                            }
                            else->LazyColumn(verticalArrangement=Arrangement.spacedBy(8.dp)){items(pending,key={it.id}){p->
                                Card(Modifier.fillMaxWidth()){
                                    Column(Modifier.padding(12.dp)){
                                        Text(p.operation+" · "+if(p.error.isEmpty())"Pending" else "Needs attention")
                                        Text(p.error)
                                        if(p.error.isNotEmpty()){
                                            TextButton(onClick={
                                                task{
                                                    withContext(Dispatchers.IO){dao.error(p.id,"")}
                                                    Sync.schedule(ctx)
                                                }
                                            }){Text("Retry")}
                                        }
                                        TextButton(onClick={
                                            task{
                                                withContext(Dispatchers.IO){
                                                    Sync.lock.withLock{
                                                        dao.remove(p.id)
                                                        if(p.file.isNotEmpty())File(ctx.filesDir,"recordings/"+p.file).delete()
                                                    }
                                                }
                                            }
                                            message="Pending item discarded"
                                        }){Text("Discard")}
                                    }
                                }
                            }}
                        }
                    }
                }
                if(active&&editLead!=null)key(editLead!!.optString("id","new")){LeadEditor(editLead!!,if(isOwner)"me" else session!!.identity,{data->queue(data)},{editLead=null})}
                if(active&&editBoard!=null)key(editBoard!!.optString("id"),editEntry?.optString("id")){WorkflowEditor(editBoard!!,editEntry,if(isOwner)"me" else session!!.identity,{data->queue(data,"studio")},{editBoard=null;editEntry=null})}
                if(create.isNotEmpty()){
                    var title by remember(create){mutableStateOf("")};var num by remember(create){mutableStateOf("")};var service by remember(create){mutableStateOf(profile?.optJSONArray("services")?.optString(0)?:"General enquiry")};var direction by remember(create){mutableStateOf("Outgoing")}
                    AlertDialog(onDismissRequest={create=""},title={Text(when(create){"lead"->"New lead";"call"->"Call result";else->"Follow-up"})},text={Column{
                        OutlinedTextField(title,{title=it},label={Text(when(create){"lead"->"Name";"call"->"Outcome";else->"Task title"})})
                        if(create=="lead"){OutlinedTextField(num,{num=it},label={Text("Phone")});OutlinedTextField(service,{service=it},label={Text("Service")})}
                        if(create=="call"){OutlinedTextField(num,{num=it},label={Text("Duration in seconds")});Row{listOf("Outgoing","Incoming").forEach{d->FilterChip(selected=direction==d,onClick={direction=d},label={Text(d)})}}}
                        if(create=="task")OutlinedTextField(num,{num=it},label={Text("Due in days (blank = tomorrow)")})
                    }},confirmButton={Button(enabled=title.isNotBlank()&&!busy,onClick={
                        try{
                            if(create=="lead")queue(JSONObject().put("id",UUID.randomUUID().toString()).put("kind","lead").put("name",title).put("phone",if(num.isBlank())"" else Rules.phone(num)).put("service",service).put("channel","Other").put("stage","New").put("value",0).put("owner","me").put("permission","Unknown"))
                            else if(create=="call")log(lead!!,direction,title,num.toLongOrNull()?.coerceIn(0,86400)?:0,"Manually logged")
                            else queue(JSONObject().put("id",UUID.randomUUID().toString()).put("kind","task").put("title",title).put("due",System.currentTimeMillis()+(num.toLongOrNull()?.coerceIn(0,365)?:1L)*86400000).put("done",false).put("lead",lead!!.getString("id")).put("owner",if(isOwner)"me" else session!!.identity))
                        }catch(e:Exception){message=e.message?:"Invalid input"}
                    }){Text("Save")}},dismissButton={TextButton(onClick={create=""}){Text("Cancel")}})
                }
                if(logoutConfirm)AlertDialog(onDismissRequest={logoutConfirm=false},title={Text("Sign out & clear local data?")},text={Text("This deletes cached CRM data and ${pending.size} queued operations/recordings from this phone. Synced server records remain.")},confirmButton={Button(onClick={logoutConfirm=false;stopPlayback();task{
                    withContext(Dispatchers.IO){Sync.lock.withLock{
                        try{Vault(ctx).load()?.let{Api(it.origin,it.cookie).auth("logout")}}catch(_:Exception){}
                        Vault(ctx).clear();Sync.purge(ctx)
                    }}
                    session=null;lead=null;call=null;editLead=null;editBoard=null;editEntry=null;password="";remindersEnabled=false;callerIdEnabled=false;isOwner=false;message="Local data cleared."
                }}){Text("Clear and sign out")}},dismissButton={TextButton(onClick={logoutConfirm=false}){Text("Cancel")}})
            }
        }
    }
    private fun crmTypography():Typography {
        val family=FontFamily(Font(R.font.inter,FontWeight.Normal))
        val t=Typography()
        return t.copy(headlineLarge=t.headlineLarge.copy(fontFamily=family),headlineSmall=t.headlineSmall.copy(fontFamily=family),headlineMedium=t.headlineMedium.copy(fontFamily=family),titleLarge=t.titleLarge.copy(fontFamily=family),titleMedium=t.titleMedium.copy(fontFamily=family),titleSmall=t.titleSmall.copy(fontFamily=family),bodyLarge=t.bodyLarge.copy(fontFamily=family),bodyMedium=t.bodyMedium.copy(fontFamily=family),bodySmall=t.bodySmall.copy(fontFamily=family),labelLarge=t.labelLarge.copy(fontFamily=family),labelMedium=t.labelMedium.copy(fontFamily=family),labelSmall=t.labelSmall.copy(fontFamily=family))
    }
    @Composable private fun Metric(label:String,value:Int,modifier:Modifier){Card(modifier,colors=CardDefaults.cardColors(containerColor=Color.White)){Column(Modifier.padding(18.dp)){Text(label);Text(value.toString(),style=MaterialTheme.typography.headlineMedium)}}}
    @Composable private fun Tile(title:String,sub:String,detail:String,onClick:()->Unit){Card(onClick=onClick,modifier=Modifier.fillMaxWidth(),colors=CardDefaults.cardColors(containerColor=Color.White)){Column(Modifier.padding(14.dp)){Text(title,style=MaterialTheme.typography.titleMedium);Text(sub);Text(detail,style=MaterialTheme.typography.bodySmall)}}}
}
