package com.priority.crm.ui

import android.Manifest
import android.app.Activity
import android.app.role.RoleManager
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.priority.crm.*
import org.json.JSONObject

private val TINT=mapOf("more-tasks" to Brand.Green,"more-pipeline" to Brand.Blue,"more-workflows" to Brand.Purple,"more-reports" to Brand.Warn,"more-quick-replies" to Brand.Blue,"more-ai-voice" to Brand.Purple,"more-handovers" to Brand.Warn,"more-businesses" to Brand.Slate,"more-studio" to Brand.Purple,"more-team" to Brand.Blue,"more-channels" to Brand.Green,"more-notices" to Brand.Danger,"more-sync" to Brand.Green,"more-profile" to Brand.Slate,"more-web" to Brand.Blue)

@Composable
fun MoreScreen(vm:CrmViewModel,nav:NavHostController){
    val ctx=LocalContext.current
    val data by vm.data.collectAsStateWithLifecycle()
    val profile by vm.profile.collectAsStateWithLifecycle()
    val session by vm.session.collectAsStateWithLifecycle()
    val access by vm.access.collectAsStateWithLifecycle()
    val pending by vm.pending.collectAsStateWithLifecycle()
    val voiceAllowed by vm.voiceAllowed.collectAsStateWithLifecycle()
    val voice by vm.voice.collectAsStateWithLifecycle()
    val businesses by vm.businesses.collectAsStateWithLifecycle()
    val elsewhere by vm.elsewhere.collectAsStateWithLifecycle()
    val name=profile?.optString("name")?.takeIf{it.isNotBlank()}?:session?.email.orEmpty()
    ScreenFrame(vm,nav,"More"){
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            CrmCard(onClick={nav.navigate(Routes.PROFILE)}){
                Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
                    Avatar(name,size=52)
                    Column(Modifier.weight(1f)){Text(name,style=MaterialTheme.typography.titleMedium);Text(session?.email.orEmpty(),color=Brand.Sub,style=MaterialTheme.typography.bodySmall);if(profile!=null)Row(Modifier.padding(top=6.dp),horizontalArrangement=Arrangement.spacedBy(6.dp)){Pill(access.roleLabel(profile?.optString("role").orEmpty()),Color.White,Brand.GreenDark,Modifier.testTag("my-role"));Pill(when(access.scope){"own"->"Own records";"team"->"Team records";else->"All records"},Brand.GreenDark,Brand.Pale)}}
                    Icon(Icons.Filled.ChevronRight,null,tint=Brand.Sub)
                }
            }
            MenuGroup("",buildList{
                fun item(icon:ImageVector,title:String,sub:String,tag:String,onClick:()->Unit)=add(MenuItem(icon,title,sub,tag,TINT[tag]?:Brand.Green,if(tag=="more-notices")data.notifications.count{!it.optBoolean("read")} else 0,onClick))
                if(businesses.size>1||access.owner)item(Icons.Filled.Business,if(access.owner)"Businesses and admins" else "Business",businesses.firstOrNull{it.id==session?.business}?.name.orEmpty()+" · ${businesses.size} available"+(if(elsewhere.isNotEmpty())" · ${elsewhere.size} unsent elsewhere" else ""),"more-businesses"){nav.navigate(Routes.BUSINESSES)}
            })
            MenuGroup("Work",buildList{
                fun item(icon:ImageVector,title:String,sub:String,tag:String,onClick:()->Unit)=add(MenuItem(icon,title,sub,tag,TINT[tag]?:Brand.Green,if(tag=="more-notices")data.notifications.count{!it.optBoolean("read")} else 0,onClick))
                if(data.isModuleEnabled("leads")&&access.can("leads","read")&&data.studioConfig?.optJSONObject("modules")?.optJSONObject("aivoice")?.optBoolean("enabled")==true)item(Icons.Filled.Handshake,"Customers from the AI","Interested customers with their conversation","more-handovers"){nav.navigate(Routes.HANDOVERS)}
                if(data.isModuleEnabled("tasks")&&access.can("tasks","read"))item(Icons.Filled.EventAvailable,"Follow-ups","${data.tasks.count{!it.optBoolean("done")}} open","more-tasks"){nav.navigate(Routes.TASKS)}
                if(data.isModuleEnabled("leads")&&access.can("leads","read"))item(Icons.Filled.ViewKanban,"Pipeline","Leads by stage","more-pipeline"){nav.navigate(Routes.PIPELINE)}
                if(data.isModuleEnabled("workflows")&&access.can("workflows","read"))item(Icons.Filled.AccountTree,"Workflows","${data.workflows.size} installed","more-workflows"){nav.navigate(Routes.WORKFLOWS)}
                if(voiceAllowed)item(Icons.Filled.SupportAgent,"AI Voice",(voice?.let{it.requests.size+it.undecided.size}?:0).let{if(it>0)"$it waiting for a person" else "Calls, campaigns and appointments"},"more-ai-voice"){nav.navigate(Routes.AI_VOICE)}
                if(data.isModuleEnabled("reports")&&access.can("leads","read"))item(Icons.Filled.Assessment,"Sales reports","Pipeline, conversion and team performance","more-reports"){nav.navigate(Routes.REPORTS)}
                if(data.isModuleEnabled("inbox")&&access.can("inbox","read"))item(Icons.Filled.Forum,"Quick replies","Reusable, personalized message templates","more-quick-replies"){nav.navigate(Routes.QUICK_REPLIES)}
            })
            MenuGroup("Manage",buildList{
                fun item(icon:ImageVector,title:String,sub:String,tag:String,onClick:()->Unit)=add(MenuItem(icon,title,sub,tag,TINT[tag]?:Brand.Green,if(tag=="more-notices")data.notifications.count{!it.optBoolean("read")} else 0,onClick))
                if(access.admin)item(Icons.Filled.Tune,"CRM Studio","Branding, modules, workflows and dashboard","more-studio"){nav.navigate(Routes.STUDIO)}
                if(access.admin)item(Icons.Filled.Groups,"Team","Employees, passwords and what each may use","more-team"){nav.navigate(Routes.TEAM)}
                if(access.admin)item(Icons.Filled.Link,"Channels","Connect and sync business messaging accounts","more-channels"){nav.navigate(Routes.CHANNELS)}
            })
            MenuGroup("App",buildList{
                fun item(icon:ImageVector,title:String,sub:String,tag:String,onClick:()->Unit)=add(MenuItem(icon,title,sub,tag,TINT[tag]?:Brand.Green,if(tag=="more-notices")data.notifications.count{!it.optBoolean("read")} else 0,onClick))
                item(Icons.Filled.Notifications,"Notices","${data.notifications.count{!it.optBoolean("read")}} unread","more-notices"){nav.navigate(Routes.NOTICES)}
                item(Icons.Filled.Sync,"Sync & offline queue",if(pending.isEmpty())"Everything synced" else "${pending.size} queued","more-sync"){nav.navigate(Routes.SYNC)}
                item(Icons.Filled.Settings,"Profile & settings","Notifications, permissions, account","more-profile"){nav.navigate(Routes.PROFILE)}
                item(Icons.AutoMirrored.Filled.OpenInNew,"Open web CRM","Admin, team and channel setup","more-web"){session?.let{ctx.startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(it.origin)))}}
            })
        }
    }
}

@Composable
fun ProfileScreen(vm:CrmViewModel,nav:NavHostController){
    val data by vm.data.collectAsStateWithLifecycle()
    val ctx=LocalContext.current
    val profile by vm.profile.collectAsStateWithLifecycle()
    val session by vm.session.collectAsStateWithLifecycle()
    val access by vm.access.collectAsStateWithLifecycle()
    val status by vm.status.collectAsStateWithLifecycle()
    val pending by vm.pending.collectAsStateWithLifecycle()
    val elsewhere by vm.elsewhere.collectAsStateWithLifecycle()
    var language by remember{mutableStateOf(AppLanguage.current(ctx))}
    var languageMenu by remember{mutableStateOf(false)}
    var change by remember{mutableStateOf(false)}
    val online by vm.online.collectAsStateWithLifecycle()
    var reminders by remember{mutableStateOf(vm.remindersEnabled())}
    var callerId by remember{mutableStateOf(vm.callerIdEnabled())}
    var autoCallLog by remember{mutableStateOf(AutoCallCapture.logEnabled(ctx)&&ctx.checkSelfPermission(Manifest.permission.READ_CALL_LOG)==android.content.pm.PackageManager.PERMISSION_GRANTED)}
    val audioPermissionName=if(Build.VERSION.SDK_INT>=33)Manifest.permission.READ_MEDIA_AUDIO else Manifest.permission.READ_EXTERNAL_STORAGE
    var autoRecordingImport by remember{mutableStateOf(AutoCallCapture.audioEnabled(ctx)&&AutoCallCapture.logEnabled(ctx)&&ctx.checkSelfPermission(audioPermissionName)==android.content.pm.PackageManager.PERMISSION_GRANTED)}
    var confirmOut by remember{mutableStateOf(false)}
    val notify=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){ok->
        if(ok){Reminders.optIn(ctx,true);reminders=true}else vm.say("Notification permission denied. Follow-ups remain visible in the app.")
    }
    val role=rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()){
        val granted=Build.VERSION.SDK_INT>=29&&ctx.getSystemService(RoleManager::class.java).isRoleHeld(RoleManager.ROLE_CALL_SCREENING)
        callerId=granted;vm.setCallerId(granted)
        vm.say(if(granted)"Caller identification enabled. Calls are never blocked." else "Caller identification not enabled.")
    }
    val callLogPermission=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){granted->
        autoCallLog=granted
        AutoCallCapture.setLogEnabled(ctx,granted)
        vm.say(if(granted)"Automatic call history is on for matching CRM leads." else "Call history permission was denied.")
    }
    val recordingPermission=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){granted->
        autoRecordingImport=granted&&autoCallLog
        AutoCallCapture.setAudioEnabled(ctx,granted&&autoCallLog)
        vm.say(if(granted&&autoCallLog)"Dialer recording import is on when a matching recording is shared with Android." else "Audio access was denied or automatic call history is off.")
    }
    ScreenFrame(vm,nav,"Profile & settings",back=true){
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp).widthIn(max=720.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            CrmCard{
                Text(stringResource(com.priority.crm.R.string.language_label),style=MaterialTheme.typography.titleMedium)
                Box {
                    OutlinedButton(onClick={languageMenu=true},modifier=Modifier.testTag("language-selector")){
                        Text(ctx.getString(when(language){"kn"->com.priority.crm.R.string.language_kannada;"hi"->com.priority.crm.R.string.language_hindi;else->com.priority.crm.R.string.language_english}))
                    }
                    DropdownMenu(expanded=languageMenu,onDismissRequest={languageMenu=false}){
                        listOf("en" to com.priority.crm.R.string.language_english,"kn" to com.priority.crm.R.string.language_kannada,"hi" to com.priority.crm.R.string.language_hindi).forEach{(code,label)->
                            DropdownMenuItem(text={Text(ctx.getString(label))},onClick={
                                languageMenu=false
                                if(language!=code){AppLanguage.set(ctx,code);language=code;(ctx as? Activity)?.recreate()}
                            },modifier=Modifier.testTag("language-$code"))
                        }
                    }
                }
                Text("UI language is separate from call transcription language.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
            }
            CrmCard{
                Text("Employee",style=MaterialTheme.typography.titleMedium)
                KeyValue("Name",profile?.optString("name").orEmpty());KeyValue("Email",session?.email.orEmpty());KeyValue("Role",access.roleLabel(profile?.optString("role").orEmpty()))
                KeyValue("Record access",access.scopeLabel);KeyValue("Session ends",session?.expiry?.let{stamp(it)}.orEmpty())
                Text("Name, role and access are managed by the business admin on the Team page.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
            }
            CrmCard{
                Text("Permissions",style=MaterialTheme.typography.titleMedium)
                Row(Modifier.padding(top=6.dp)){Text("Module",Modifier.weight(1.4f),style=MaterialTheme.typography.labelMedium,color=Brand.Sub);Access.ACTIONS.forEach{Text(it.replaceFirstChar{c->c.uppercase()},Modifier.weight(1f),style=MaterialTheme.typography.labelSmall,color=Brand.Sub)}}
                Access.MODULES.forEach{m->
                    Row(Modifier.padding(vertical=3.dp).testTag("perm-$m"),verticalAlignment=Alignment.CenterVertically){
                        Text(m.replaceFirstChar{it.uppercase()},Modifier.weight(1.4f),style=MaterialTheme.typography.bodyMedium)
                        Access.ACTIONS.forEach{a->Box(Modifier.weight(1f)){Icon(if(access.can(m,a))Icons.Filled.Check else Icons.Filled.Remove,if(access.can(m,a))"$m $a allowed" else "$m $a not allowed",tint=if(access.can(m,a))Brand.Green else Brand.Line,modifier=Modifier.size(18.dp))}}
                    }
                }
                Text("Enforced by the server for both web and Android.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
            }
            CrmCard{
                Text("Notifications",style=MaterialTheme.typography.titleMedium)
                Row(verticalAlignment=Alignment.CenterVertically){
                    Column(Modifier.weight(1f)){Text("Follow-ups and notices");Text("Due follow-ups, newly assigned leads and AI results. Checked about every 15 minutes.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)}
                    Switch(reminders,{on->
                        if(!on){Reminders.optIn(ctx,false);reminders=false}
                        else if(Reminders.permitted(ctx)){Reminders.optIn(ctx,true);reminders=true}
                        else if(Build.VERSION.SDK_INT>=33)notify.launch(Manifest.permission.POST_NOTIFICATIONS)
                    },modifier=Modifier.testTag("reminders-switch"))
                }
                if(BuildConfig.CALL_LOG_ENABLED&&Build.VERSION.SDK_INT>=29)Row(verticalAlignment=Alignment.CenterVertically){
                    Column(Modifier.weight(1f)){Text("Identify known callers");Text("Internal build. Needs call-screening role. Calls are never blocked.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)}
                    Switch(callerId,{on->
                        if(!on){callerId=false;vm.setCallerId(false)}
                        else{
                            val rm=ctx.getSystemService(RoleManager::class.java)
                            if(!rm.isRoleAvailable(RoleManager.ROLE_CALL_SCREENING))vm.say("Caller identification is unavailable on this phone")
                            else if(rm.isRoleHeld(RoleManager.ROLE_CALL_SCREENING)){callerId=true;vm.setCallerId(true)}
                            else role.launch(rm.createRequestRoleIntent(RoleManager.ROLE_CALL_SCREENING))
                        }
                    })
                }
            }
            if(BuildConfig.CALL_LOG_ENABLED)CrmCard{
                Text("Call capture",style=MaterialTheme.typography.titleMedium)
                Row(verticalAlignment=Alignment.CenterVertically){
                    Column(Modifier.weight(1f)){
                        Text("Automatically log calls")
                        Text("Only calls matching a CRM lead are added. Requires call history access.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                    }
                    Switch(autoCallLog,{on->
                        if(!on){autoCallLog=false;autoRecordingImport=false;AutoCallCapture.setLogEnabled(ctx,false);AutoCallCapture.setAudioEnabled(ctx,false)}
                        else if(ctx.checkSelfPermission(Manifest.permission.READ_CALL_LOG)==android.content.pm.PackageManager.PERMISSION_GRANTED){autoCallLog=true;AutoCallCapture.setLogEnabled(ctx,true)}
                        else callLogPermission.launch(Manifest.permission.READ_CALL_LOG)
                    },modifier=Modifier.testTag("auto-call-log-switch"))
                }
                Row(verticalAlignment=Alignment.CenterVertically){
                    Column(Modifier.weight(1f)){
                        Text("Import dialer recordings")
                        Text("Only after recording consent, and only when the phone exposes a matching audio file. Requires automatic call logging.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                    }
                    Switch(autoRecordingImport,{on->
                        if(!on){autoRecordingImport=false;AutoCallCapture.setAudioEnabled(ctx,false)}
                        else if(!autoCallLog)vm.say("Turn on automatic call logging first.")
                        else if(ctx.checkSelfPermission(audioPermissionName)==android.content.pm.PackageManager.PERMISSION_GRANTED){autoRecordingImport=true;AutoCallCapture.setAudioEnabled(ctx,true)}
                        else recordingPermission.launch(audioPermissionName)
                    },modifier=Modifier.testTag("auto-recording-import-switch"))
                }
                Text("Calls always go through your phone's own dialer. Priority CRM cannot hear or record them. It only takes over a recording the dialer saved as a file, and only after you confirm that the customer agreed.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
            }
            RecordingCheck(data,autoCallLog to autoRecordingImport)
            CrmCard{
                Text("Server & AI",style=MaterialTheme.typography.titleMedium)
                KeyValue("Server",session?.origin.orEmpty())
                KeyValue("External channels",if(status?.optBoolean("external")==true)"Enabled" else "Disabled")
                KeyValue("Local AI",if(status?.optBoolean("localAI")==true)"Enabled" else "Disabled")
                KeyValue("Cloud AI",if(status?.optBoolean("cloudAI")==true)"Configured" else "Disabled")
                KeyValue("App version",BuildConfig.VERSION_NAME+" ("+BuildConfig.FLAVOR+")")
            }
            CrmCard{
                Text("Privacy",style=MaterialTheme.typography.titleMedium)
                Text("Cached records, queued edits and recordings are encrypted on this phone with a key held by Android Keystore. Screenshots of the app are blocked by default.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
            }
            OutlinedButton(onClick={change=true},enabled=online,modifier=Modifier.fillMaxWidth().height(48.dp).testTag("change-password")){Icon(Icons.Filled.Key,null);Spacer(Modifier.width(8.dp));Text("Change my password")}
            Button(onClick={confirmOut=true},colors=ButtonDefaults.buttonColors(containerColor=Brand.Danger),modifier=Modifier.fillMaxWidth().testTag("sign-out")){Icon(Icons.AutoMirrored.Filled.Logout,null);Spacer(Modifier.width(6.dp));Text("Sign out & clear local data")}
        }
    }
    if(change)PasswordDialog(vm){change=false}
    if(confirmOut)ConfirmDialog("Sign out & clear local data?",
        if(pending.isEmpty()&&elsewhere.isEmpty())"Cached CRM data is removed from this phone. Server records are not affected." else "${pending.size+elsewhere.size} change(s) have not synced yet and will be lost. Sync first if possible.",
        "Sign out",true,{vm.signOut()},{confirmOut=false})
}

@Composable
fun PasswordDialog(vm:CrmViewModel,close:()->Unit){
    val profile by vm.profile.collectAsStateWithLifecycle();val until=PasswordReminder.until(profile);val temporary=until>0L
    val busy by vm.busy.collectAsStateWithLifecycle()
    var old by remember{mutableStateOf("")};var first by remember{mutableStateOf("")};var again by remember{mutableStateOf("")}
    val problem=if(first.isEmpty())null else Rules.newPassword(first,again)
    @Composable fun secret(value:String,label:String,tag:String,help:String?=null,set:(String)->Unit)=OutlinedTextField(value,set,label={Text(label)},singleLine=true,modifier=Modifier.fillMaxWidth().testTag(tag),supportingText=help?.let{{Text(it)}},
        visualTransformation=androidx.compose.ui.text.input.PasswordVisualTransformation(),keyboardOptions=androidx.compose.foundation.text.KeyboardOptions(keyboardType=androidx.compose.ui.text.input.KeyboardType.Password))
    AlertDialog(onDismissRequest=close,title={Text(if(temporary)"Set your own password" else "Change my password")},text={Column(verticalArrangement=Arrangement.spacedBy(6.dp)){
        if(temporary)Text("You signed in with a temporary password. Your account locks in ${PasswordReminder.left(until)} if you do not set your own.",style=MaterialTheme.typography.bodySmall)
        secret(old,if(temporary)"Temporary password" else "Current password","password-old"){old=it};secret(first,"New password","password-new"){first=it};secret(again,"Repeat new password","password-again",problem?:"At least ${Rules.PASSWORD_MIN} characters"){again=it}
    }},confirmButton={Button(enabled=!busy&&old.isNotEmpty()&&first.isNotEmpty()&&again.isNotEmpty()&&problem==null,onClick={vm.changePassword(old,first,close)},modifier=Modifier.testTag("password-save")){Text(if(temporary)"Set password" else "Change")}},dismissButton={TextButton(onClick=close,modifier=Modifier.testTag("password-later")){Text(if(temporary)"Later" else "Cancel")}})
}

@Composable
fun SyncScreen(vm:CrmViewModel,nav:NavHostController){
    val pending by vm.pending.collectAsStateWithLifecycle()
    val sync by vm.sync.collectAsStateWithLifecycle()
    val online by vm.online.collectAsStateWithLifecycle()
    val data by vm.data.collectAsStateWithLifecycle()
    val elsewhere by vm.elsewhere.collectAsStateWithLifecycle()
    val businesses by vm.businesses.collectAsStateWithLifecycle()
    var discard by remember{mutableStateOf<Pending?>(null)}
    var drop by remember{mutableStateOf<List<Pending>?>(null)}
    ScreenFrame(vm,nav,"Sync & offline queue",back=true,actions={IconButton(onClick={vm.syncNow()},modifier=Modifier.testTag("sync-now")){Icon(Icons.Filled.Sync,"Sync now")}}){
        LazyColumn(contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp),modifier=Modifier.testTag("sync-list")){
            item{
                CrmCard{
                    KeyValue("Connection",if(online)"Online" else "Offline")
                    KeyValue("Status",when{sync.running->"Syncing now";pending.any{it.state.isNotEmpty()}->"Needs review";pending.isNotEmpty()->"Waiting to sync";else->"Up to date"})
                    KeyValue("Last sync",if(sync.lastSuccess>0)stamp(sync.lastSuccess) else "Not yet")
                    if(sync.lastError.isNotBlank())KeyValue("Last problem",sync.lastError)
                    Text("Edits are saved on this phone first and sent in order. Several edits to one record are combined. Nothing is sent twice.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                }
            }
            if(sync.withdrawn>0)item{CrmCard(Modifier.testTag("sync-withdrawn")){
                Text("${sync.withdrawn} unsent change(s) were removed",style=MaterialTheme.typography.titleSmall)
                Text("The customer was given to somebody else or your access changed before they could be sent. Tell your manager if something important is missing.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                TextButton(onClick={vm.withdrawnSeen()}){Text("OK")}
            }}
            // Only how much is waiting: what it says belongs to the other business.
            items(elsewhere.groupBy{WorkspaceBinding.businessOf(it.ownerScope)}.toList(),key={"b"+it.first}){(business,items)->
                val known=businesses.firstOrNull{it.id==business}
                CrmCard(Modifier.testTag("sync-elsewhere")){
                    Text("${items.size} unsent change(s) for "+(known?.name?:"a business you no longer work in"),style=MaterialTheme.typography.titleSmall)
                    Text(if(known!=null)"They are sent when you open that business." else "They stay encrypted on this phone. They are sent only if you get access again.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                    if(known!=null&&known.active)OutlinedButton(onClick={nav.navigate(Routes.BUSINESSES)}){Text("Businesses")}
                    else TextButton(onClick={drop=items}){Text("Delete them")}
                }
            }
            if(pending.isEmpty())item{EmptyState(Icons.Filled.CloudDone,"All changes synced","Offline edits will wait here until a connection is available.")}
            items(pending,key={it.id}){p->
                val payload=try{JSONObject(p.payload)}catch(_:Exception){JSONObject()}
                val rec=payload.optJSONObject("data")?:payload
                val kind=rec.optString("kind").ifEmpty{when(p.operation){"upload"->"recording";"call"->"call";else->"record"}}
                val title=rec.optString("name").ifBlank{rec.optString("title")}.ifBlank{rec.optString("body").take(40)}.ifBlank{data.leadName(rec.optString("lead")).orEmpty()}.ifBlank{data.byId[p.record]?.optString("name").orEmpty()}
                CrmCard(Modifier.testTag("pending-${p.state.ifEmpty{"waiting"}}")){
                    Row(verticalAlignment=Alignment.CenterVertically){
                        Column(Modifier.weight(1f)){
                            Text((when(p.operation){"remove"->"Delete ";"upload"->"Upload ";"call"->"Complete ";else->if(rec.optInt("rev")>0)"Edit " else "New "})+kind+if(title.isNotBlank())" · $title" else "",style=MaterialTheme.typography.titleSmall)
                            Text("Queued "+when_(p.created)+(if(p.attempts>0)" · ${p.attempts} attempt(s)" else ""),style=MaterialTheme.typography.labelSmall,color=Brand.Sub)
                        }
                        when(p.state){"conflict"->Pill("Conflict",Brand.Danger,Brand.DangerBg);"rejected"->Pill("Rejected",Brand.Warn,Brand.WarnBg);else->Pill(if(online)"Pending" else "Offline",Brand.Blue,Brand.BlueBg)}
                    }
                    if(p.error.isNotBlank())Text(p.error,style=MaterialTheme.typography.bodySmall,color=Brand.Danger,modifier=Modifier.padding(top=4.dp))
                    Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                        if(p.state=="conflict"&&p.operation!="upload")Button(onClick={nav.navigate(Routes.conflict(p.id))},modifier=Modifier.testTag("compare")){Text("Compare")}
                        if(p.state=="rejected"||(p.state=="conflict"&&p.operation=="upload"))OutlinedButton(onClick={vm.retry(p)}){Text("Retry")}
                        TextButton(onClick={discard=p}){Text("Discard")}
                    }
                }
            }
        }
    }
    drop?.let{all->ConfirmDialog("Delete unsent work?","${all.size} change(s) are removed from this phone and never sent.","Delete",true,{all.forEach{vm.discard(it)}},{drop=null})}
    discard?.let{p->ConfirmDialog("Discard this change?","Your queued ${p.operation} is removed from this phone and the last server version is restored.","Discard",true,{vm.discard(p)},{discard=null})}
}

@Composable
fun ConflictScreen(vm:CrmViewModel,nav:NavHostController,id:String){
    val pending by vm.pending.collectAsStateWithLifecycle()
    val data by vm.data.collectAsStateWithLifecycle()
    val p=pending.firstOrNull{it.id==id}
    val picks=remember(id){mutableStateMapOf<String,Conflicts.Pick>()}
    var confirmDiscard by remember{mutableStateOf(false)}
    ScreenFrame(vm,nav,"Review conflict",back=true){
        if(p==null){EmptyState(Icons.Filled.CheckCircle,"Resolved","This change is no longer waiting.");return@ScreenFrame}
        val payload=JSONObject(p.payload)
        val local=payload.optJSONObject("data")?:payload
        val server=p.server.takeIf{it.isNotEmpty()}?.let{JSONObject(it)}
        val base=p.base.takeIf{it.isNotEmpty()}?.let{JSONObject(it)}
        val kind=local.optString("kind").ifEmpty{server?.optString("kind").orEmpty()}
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp).widthIn(max=860.dp).testTag("conflict"),verticalArrangement=Arrangement.spacedBy(10.dp)){
            CrmCard{
                Text("Someone changed this ${kind.ifEmpty{"record"}} on the server after you edited it offline.",style=MaterialTheme.typography.bodyMedium)
                Text("Your changes are kept below. Fields only you changed are reapplied automatically; fields changed by both need a choice.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
            }
            if(server==null){
                CrmCard{Text(if(p.operation=="remove")"Waiting for the latest server copy. Sync again to compare." else "The server copy is not available yet. Sync again, or discard your change.",color=Brand.Sub)}
                OutlinedButton(onClick={vm.syncNow()}){Text("Sync now")}
            }else if(p.operation=="remove"){
                CrmCard{Text("You deleted this item, but it was edited on the server.",style=MaterialTheme.typography.titleSmall)
                    Conflicts.editable(kind).forEach{k->KeyValue(label(k),show(server.opt(k)))}}
                Button(onClick={vm.resolve(p,JSONObject().put("id",server.getString("id")).put("rev",server.getInt("rev")).put("kind",kind)){nav.popBackStack()}}){Text("Delete the latest version")}
                OutlinedButton(onClick={confirmDiscard=true}){Text("Keep it")}
            }else{
                val fields=Conflicts.compare(kind,base,local,server)
                Row(Modifier.fillMaxWidth()){
                    Text("Field",Modifier.weight(1f),style=MaterialTheme.typography.labelMedium,color=Brand.Sub)
                    Text("Before",Modifier.weight(1f),style=MaterialTheme.typography.labelMedium,color=Brand.Sub)
                    Text("Yours",Modifier.weight(1f),style=MaterialTheme.typography.labelMedium,color=Brand.Sub)
                    Text("Server now",Modifier.weight(1f),style=MaterialTheme.typography.labelMedium,color=Brand.Sub)
                }
                fields.filter{it.change!=Conflicts.Change.UNCHANGED}.forEach{f->
                    CrmCard(Modifier.testTag("field-${f.key}")){
                        Row{
                            Text(Conflicts.customKey(f.key)?.let{k->data.leadCustomFields.firstOrNull{it.optString("key")==k}?.optString("label")?:k}?:label(f.key),Modifier.weight(1f),style=MaterialTheme.typography.titleSmall)
                            Text(show(f.base),Modifier.weight(1f),style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                            Text(show(f.local),Modifier.weight(1f),style=MaterialTheme.typography.bodySmall,color=if(f.change==Conflicts.Change.LOCAL||f.change==Conflicts.Change.CONFLICT)Brand.GreenDark else Brand.Ink)
                            Text(show(f.server),Modifier.weight(1f),style=MaterialTheme.typography.bodySmall,color=if(f.change==Conflicts.Change.SERVER||f.change==Conflicts.Change.CONFLICT)Brand.Blue else Brand.Ink)
                        }
                        when(f.change){
                            Conflicts.Change.CONFLICT->Row(Modifier.selectableGroup(),verticalAlignment=Alignment.CenterVertically){
                                // The whole option (circle and label) is the touch target.
                                for((pick,label,tag) in listOf(Triple(Conflicts.Pick.LOCAL,"Use mine","pick-local-${f.key}"),Triple(Conflicts.Pick.SERVER,"Use server","pick-server-${f.key}"))){
                                    Row(Modifier.testTag(tag).selectable(picks[f.key]==pick,role=Role.RadioButton){picks[f.key]=pick}.padding(end=12.dp),verticalAlignment=Alignment.CenterVertically){
                                        RadioButton(picks[f.key]==pick,null,modifier=Modifier.padding(12.dp));Text(label)
                                    }
                                }
                            }
                            Conflicts.Change.LOCAL->Pill("Your change will be reapplied",Brand.GreenDark,Brand.Pale)
                            Conflicts.Change.SERVER->Pill("Server change is kept",Brand.Blue,Brand.BlueBg)
                            else->Pill("Same on both",Brand.Slate,Brand.SlateBg)
                        }
                    }
                }
                val missing=Conflicts.unresolved(fields,picks)
                Button(enabled=missing.isEmpty(),modifier=Modifier.fillMaxWidth().testTag("apply-merge"),onClick={
                    try{vm.resolve(p,Conflicts.reapply(kind,base,local,server,picks)){nav.popBackStack()}}catch(e:Exception){vm.say(e.message?:"Choose values first")}
                }){Text(if(missing.isEmpty())"Reapply my changes to the latest version" else "Choose ${missing.size} field(s) first")}
                OutlinedButton(onClick={confirmDiscard=true},modifier=Modifier.fillMaxWidth().testTag("keep-server")){Text("Keep the server version")}
            }
        }
    }
    if(confirmDiscard&&p!=null)ConfirmDialog("Keep the server version?","Your queued change is discarded.","Discard mine",true,{vm.discard(p);nav.popBackStack()},{confirmDiscard=false})
}
private fun label(k:String)=k.replaceFirstChar{it.uppercase()}
private fun show(v:Any?):String=when{v==null||v==JSONObject.NULL->"—";v is Boolean->if(v)"Yes" else "No";v is JSONObject->"Own settings";v is org.json.JSONArray->(0 until v.length()).joinToString(", "){v.optString(it)}.ifBlank{"—"};v is Number&&v.toLong()>1_000_000_000_000L->stamp(v.toLong());else->v.toString().ifBlank{"—"}}
