package com.priority.crm.ui

import com.priority.crm.Pipeline
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.priority.crm.BuildConfig
import com.priority.crm.CrmViewModel
import com.priority.crm.R
import com.priority.crm.Vault
import org.json.JSONObject

@Composable
fun LoginScreen(vm:CrmViewModel){
    val ctx=androidx.compose.ui.platform.LocalContext.current
    var email by rememberSaveable{mutableStateOf(Vault(ctx).lastEmail().orEmpty())}
    var password by remember{mutableStateOf("")}
    var show by remember{mutableStateOf(false)}
    var withCode by rememberSaveable{mutableStateOf(false)}
    var code by remember{mutableStateOf("")}
    var again by remember{mutableStateOf("")}
    var confirmClear by remember{mutableStateOf(false)}
    val busy by vm.busy.collectAsStateWithLifecycle()
    val loginError by vm.loginError.collectAsStateWithLifecycle()
    val sync by vm.sync.collectAsStateWithLifecycle()
    val pending by vm.pending.collectAsStateWithLifecycle()
    val online by vm.online.collectAsStateWithLifecycle()
    Box(Modifier.fillMaxSize(),contentAlignment=Alignment.TopCenter){
        Column(Modifier.widthIn(max=480.dp).fillMaxWidth().verticalScroll(rememberScrollState()).padding(24.dp),verticalArrangement=Arrangement.spacedBy(14.dp)){
            Spacer(Modifier.height(24.dp))
            Image(painterResource(R.drawable.brand_logo),contentDescription="Priority CRM logo",modifier=Modifier.width(190.dp).height(70.dp),contentScale=ContentScale.Fit)
            Text(if(withCode)"Set your password" else "Sign in",style=MaterialTheme.typography.headlineLarge)
            Text(if(withCode)"For new team members and forgotten passwords. Enter the one-time code from your admin. It works for 30 minutes." else "For the owner, admins, managers and every team member. Use the same email and password as on the web.",color=Brand.Sub)
            if(!online)Pill("No connection — sign-in needs internet",Brand.Warn,Brand.WarnBg)
            if(sync.lockedReason.isNotBlank())CrmCard{Row(horizontalArrangement=Arrangement.spacedBy(10.dp)){Icon(Icons.Filled.Lock,null,tint=Brand.Warn);Text(sync.lockedReason,style=MaterialTheme.typography.bodyMedium)}}
            if(loginError.isNotBlank())CrmCard(modifier=Modifier.testTag("login-error")){
                Row(verticalAlignment=Alignment.Top,horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    Icon(Icons.Filled.ErrorOutline,null,tint=Brand.Danger)
                    Column(Modifier.weight(1f)){
                        Text(loginError,color=Brand.Danger,style=MaterialTheme.typography.bodyMedium)
                        Text(if(withCode)"Check the email and the code. Codes are used once and expire after 30 minutes." else "Check the email, password and connection, then try again.",color=Brand.Sub,style=MaterialTheme.typography.bodySmall)
                    }
                }
            }
            if(pending.isNotEmpty())Text("${pending.size} unsynced change(s) are stored encrypted on this phone and will sync after ${Vault(ctx).lastEmail()?:"the same employee"} signs in.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
            OutlinedTextField(email,{email=it;vm.clearLoginError()},label={Text("Email")},singleLine=true,modifier=Modifier.fillMaxWidth().testTag("login-email"),
                keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Email,imeAction=ImeAction.Next),leadingIcon={Icon(Icons.Filled.Email,null)},shape=RoundedCornerShape(12.dp))
            if(withCode)OutlinedTextField(code,{code=it.trim().take(99);vm.clearLoginError()},label={Text("One-time code")},singleLine=true,modifier=Modifier.fillMaxWidth().testTag("login-code"),
                keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Password,autoCorrectEnabled=false,imeAction=ImeAction.Next),leadingIcon={Icon(Icons.Filled.Key,null)},shape=RoundedCornerShape(12.dp))
            val problem=if(withCode&&password.isNotEmpty())com.priority.crm.Rules.newPassword(password,again) else null
            OutlinedTextField(password,{password=it;vm.clearLoginError()},label={Text(if(withCode)"New password" else "Password")},singleLine=true,modifier=Modifier.fillMaxWidth().testTag("login-password"),
                visualTransformation=if(show)VisualTransformation.None else PasswordVisualTransformation(),
                keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Password,imeAction=ImeAction.Done),leadingIcon={Icon(Icons.Filled.Lock,null)},
                trailingIcon={IconButton(onClick={show=!show}){Icon(if(show)Icons.Filled.VisibilityOff else Icons.Filled.Visibility,if(show)"Hide password" else "Show password")}},shape=RoundedCornerShape(12.dp))
            if(withCode)OutlinedTextField(again,{again=it;vm.clearLoginError()},label={Text("Repeat new password")},singleLine=true,modifier=Modifier.fillMaxWidth().testTag("login-again"),isError=problem!=null&&again.isNotEmpty(),
                supportingText={Text(problem?:"At least ${com.priority.crm.Rules.PASSWORD_MIN} characters")},visualTransformation=if(show)VisualTransformation.None else PasswordVisualTransformation(),
                keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Password,imeAction=ImeAction.Done),leadingIcon={Icon(Icons.Filled.Lock,null)},shape=RoundedCornerShape(12.dp))
            val ready=email.isNotBlank()&&password.isNotEmpty()&&(!withCode||(code.isNotBlank()&&again.isNotEmpty()&&problem==null))
            Button(enabled=!busy&&ready,onClick={vm.login(email,password,if(withCode)code else ""){password="";again="";code="";withCode=false}},modifier=Modifier.fillMaxWidth().height(50.dp).testTag("login-submit"),shape=RoundedCornerShape(12.dp)){
                if(busy)CircularProgressIndicator(Modifier.size(20.dp),color=MaterialTheme.colorScheme.onPrimary,strokeWidth=2.dp) else Text(if(withCode)"Set password and sign in" else "Sign in")
            }
            OutlinedButton(onClick={withCode=!withCode;password="";again="";code="";vm.clearLoginError()},modifier=Modifier.fillMaxWidth().height(50.dp).testTag("login-use-code"),shape=RoundedCornerShape(12.dp)){Text(if(withCode)"Back to sign in" else "I have an invitation or recovery code")}
            TextButton(onClick={confirmClear=true}){Text("Clear local data on this phone")}
            Text("No code yet? Ask your admin: Team, your name, Sign-in code.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
            Text("Server: "+BuildConfig.CRM_BACKEND_URL,style=MaterialTheme.typography.labelSmall,color=Brand.Sub)
        }
    }
    if(confirmClear)ConfirmDialog("Clear local data?","Deletes cached CRM data and ${pending.size} unsynced change(s) or recordings from this phone. Records already on the server are not affected.","Clear",true,{vm.clearLocal()},{confirmClear=false})
}

@Composable
fun HomeScreen(vm:CrmViewModel,nav:NavHostController){
    val data by vm.data.collectAsStateWithLifecycle()
    val loaded by vm.loaded.collectAsStateWithLifecycle()
    val access by vm.access.collectAsStateWithLifecycle()
    val profile by vm.profile.collectAsStateWithLifecycle()
    val sync by vm.sync.collectAsStateWithLifecycle()
    val session by vm.session.collectAsStateWithLifecycle()
    val name=profile?.optString("name")?.takeIf{it.isNotBlank()}?:session?.email.orEmpty()
    val brand=data.studioConfig?.optJSONObject("branding")?.optString("companyName")?.takeIf{it.isNotBlank()}?:data.profile?.optString("name")?.takeIf{it.isNotBlank()}?:"Priority CRM"
    val today=startOfToday();val tomorrow=today+86_400_000L
    val openTasks=data.tasks.filter{!it.optBoolean("done")}
    val overdue=openTasks.count{it.optLong("due") in 1 until today}
    val dueToday=openTasks.filter{it.optLong("due") in today until tomorrow}
    val activeLeads=data.leads.filter{!it.optBoolean("archived") && data.pipeline.isOpen(it.optString("stage"))}
    val weekCalls=data.calls.count{it.optLong("created")>=today-6*86_400_000L}
    val unread=data.threads.count{it.unread}
    val widgets=data.studioConfig?.optJSONObject("dashboard")?.optJSONArray("widgets")
    fun widgetEnabled(id:String):Boolean{
        if(widgets==null)return true
        for(i in 0 until widgets.length()){val w=widgets.optJSONObject(i)?:continue;if(w.optString("id")==id)return w.optBoolean("enabled",true)}
        return true
    }
    fun widgetOrder(id:String):Int{
        if(widgets==null)return 99
        for(i in 0 until widgets.length()){val w=widgets.optJSONObject(i)?:continue;if(w.optString("id")==id)return w.optInt("order",99)}
        return 99
    }
    val cols=if(isExpanded())4 else 2
    val unreadNotices=data.notifications.count{!it.optBoolean("read")}
    ScreenFrame(vm,nav,brand,actions={IconButton(onClick={nav.navigate(Routes.NOTICES)},modifier=Modifier.testTag("home-notices")){BadgedBox(badge={if(unreadNotices>0)Badge{Text(unreadNotices.toString())}}){Icon(Icons.Filled.Notifications,"Notices, $unreadNotices unread")}}}){
        if(!loaded){LoadingState("Loading your CRM");return@ScreenFrame}
        if(data.all.isEmpty() && sync.lastSuccess==0L){
            if(sync.lastError.isNotBlank())ErrorState(sync.lastError){vm.syncNow()} else LoadingState("Downloading your records")
            return@ScreenFrame
        }
        LazyVerticalGrid(GridCells.Fixed(cols),contentPadding=PaddingValues(16.dp),horizontalArrangement=Arrangement.spacedBy(10.dp),verticalArrangement=Arrangement.spacedBy(10.dp),modifier=Modifier.testTag("home")){
            item(span={GridItemSpan(maxLineSpan)}){
                val hour=java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY);val tasksOn=data.isModuleEnabled("tasks")&&access.can("tasks","read")
                Column(Modifier.fillMaxWidth().clip(MaterialTheme.shapes.large).background(Brand.GreenDark).padding(20.dp)){
                    Text((if(hour<12)"Good morning, " else if(hour<17)"Good afternoon, " else "Good evening, ")+name.substringBefore(' ').substringBefore('@'),style=MaterialTheme.typography.headlineSmall,color=Color.White)
                    Text(when{!tasksOn->"Here is your day.";overdue>0&&dueToday.isNotEmpty()->"$overdue overdue and ${dueToday.size} planned for today.";overdue>0->"$overdue overdue. Start with these.";dueToday.isNotEmpty()->"${dueToday.size} planned for today.";else->"Nothing is due today."},style=MaterialTheme.typography.bodyMedium,color=Color.White.copy(alpha=0.85f),modifier=Modifier.padding(top=4.dp))
                    Row(Modifier.padding(top=16.dp),horizontalArrangement=Arrangement.spacedBy(10.dp)){
                        if(access.can("leads","create")&&data.isModuleEnabled("leads"))Button(onClick={nav.navigate(Routes.leadEdit())},colors=ButtonDefaults.buttonColors(containerColor=Color.White,contentColor=Brand.GreenDark)){Icon(Icons.Filled.PersonAdd,null,modifier=Modifier.size(18.dp));Spacer(Modifier.width(8.dp));Text("New lead")}
                        if(tasksOn&&access.can("tasks","create"))OutlinedButton(onClick={nav.navigate(Routes.taskEdit())},border=androidx.compose.foundation.BorderStroke(1.dp,Color.White.copy(alpha=0.45f)),colors=ButtonDefaults.outlinedButtonColors(contentColor=Color.White)){Icon(Icons.Filled.Add,null,modifier=Modifier.size(18.dp));Spacer(Modifier.width(8.dp));Text("Follow-up")}
                    }
                }
            }
            val order=listOf("sales_performance","followup_metrics","employee_activity","task_completion","lead_conversion","pipeline_summary").sortedBy(::widgetOrder).filter(::widgetEnabled)
            // Figures first and side by side, then the wider parts, each in the order set in CRM Studio.
            order.forEach{widget->when(widget){
                "sales_performance"->if(data.isModuleEnabled("leads")&&access.can("leads","read"))item{StatCard("Active leads",activeLeads.size.toString(),Icons.Filled.People,Brand.Blue,onClick={nav.navigate(Tab.Leads.route)})}
                "followup_metrics"->if(data.isModuleEnabled("tasks")&&access.can("tasks","read"))item{StatCard("Follow-ups today",dueToday.size.toString(),Icons.Filled.Event,Brand.Green,onClick={nav.navigate(Routes.TASKS)})}
                "employee_activity"->{
                    if(data.isModuleEnabled("calls")&&access.can("calls","read"))item{StatCard("Calls · 7 days",weekCalls.toString(),Icons.Filled.Call,Brand.Purple,onClick={nav.navigate(Tab.Calls.route)})}
                    if(data.isModuleEnabled("inbox")&&access.can("inbox","read"))item{StatCard("Unread chats",unread.toString(),Icons.Filled.Inbox,Brand.Warn,onClick={nav.navigate(Tab.Inbox.route)})}
                }
            }}
            order.forEach{widget->
                when(widget){
                    "pipeline_summary"->if(data.isModuleEnabled("leads")&&access.can("leads","read"))item(span={GridItemSpan(maxLineSpan)}){CrmCard{
                        Text("Pipeline",style=MaterialTheme.typography.titleMedium)
                        Row(Modifier.fillMaxWidth().padding(vertical=10.dp).height(10.dp).clip(RoundedCornerShape(5.dp))){data.pipeline.columns(data.leads).forEach{s->val n=data.leads.count{!it.optBoolean("archived")&&it.optString("stage")==s};if(n>0)Box(Modifier.weight(n.toFloat()).fillMaxHeight().background(Brand.stage(data.pipeline.tone(s)).first))};if(data.leads.none{!it.optBoolean("archived")})Box(Modifier.weight(1f).fillMaxHeight().background(Brand.Line))}
                        FlowRowStages(data.leads,data.pipeline){nav.navigate(Routes.PIPELINE)}
                        val wonValue=data.leads.filter{data.pipeline.isWon(it.optString("stage"))}.sumOf{it.optDouble("value",0.0)};if(wonValue>0)Text("Won value · "+money(wonValue),style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
                    }}
                    "task_completion"->if(data.isModuleEnabled("tasks")&&access.can("tasks","read")){
                        item(span={GridItemSpan(maxLineSpan)}){SectionTitle("Today's follow-ups"){Row(verticalAlignment=Alignment.CenterVertically){if(access.can("tasks","create"))TextButton(onClick={nav.navigate(Routes.taskEdit())}){Icon(Icons.Filled.Add,null,modifier=Modifier.size(18.dp));Spacer(Modifier.width(4.dp));Text("Add")};TextButton(onClick={nav.navigate(Routes.TASKS)}){Text("All")}}}}
                        if(dueToday.isEmpty()&&overdue==0)item(span={GridItemSpan(maxLineSpan)}){CrmCard{Text("Nothing due today.",color=Brand.Sub)}}
                        items(openTasks.filter{it.optLong("due")<tomorrow}.take(6),span={GridItemSpan(maxLineSpan)},key={"t"+it.optString("id")}){t->TaskRow(t,data,access.can("tasks","edit"),{vm.queue(taskEdit(t,done=it),done=if(it)"Follow-up completed" else "Follow-up reopened")}){nav.navigate(Routes.taskEdit(t.optString("id")))}}
                    }
                    "lead_conversion"->if(data.isModuleEnabled("leads")&&access.can("leads","read")){
                        item(span={GridItemSpan(maxLineSpan)}){SectionTitle("Recent leads"){if(access.can("leads","create"))TextButton(onClick={nav.navigate(Routes.leadEdit())}){Text("New lead")}}}
                        items(data.leads.filter{!it.optBoolean("archived")}.take(5),span={GridItemSpan(maxLineSpan)},key={"l"+it.optString("id")}){l->LeadRow(l,data){nav.navigate(Routes.lead(l.optString("id")))} }
                    }
                }
            }
            item(span={GridItemSpan(maxLineSpan)}){
                Text("Last synced: "+(if(sync.lastSuccess>0)when_(sync.lastSuccess) else "not yet")+" · "+access.scopeLabel,style=MaterialTheme.typography.labelSmall,color=Brand.Sub,modifier=Modifier.padding(top=8.dp))
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FlowRowStages(leads:List<JSONObject>,pipeline:Pipeline,onClick:()->Unit){
    FlowRow(horizontalArrangement=Arrangement.spacedBy(6.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
        pipeline.columns(leads.filter{!it.optBoolean("archived")}).forEach{s->val n=leads.count{!it.optBoolean("archived")&&it.optString("stage")==s};val (fg,bg)=Brand.stage(pipeline.tone(s))
            Surface(onClick=onClick,color=bg,shape=RoundedCornerShape(50)){Text("$s · $n",color=fg,style=MaterialTheme.typography.labelMedium,modifier=Modifier.padding(horizontal=10.dp,vertical=6.dp))}}
    }
}
