package com.priority.crm.ui

import com.priority.crm.Pipeline
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.priority.crm.SyncState
import java.text.DateFormat
import java.util.Calendar
import java.util.Date

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CrmTopBar(title:String,subtitle:String?=null,onBack:(()->Unit)?=null,actions:@Composable RowScope.()->Unit={}){
    TopAppBar(
        title={Column{Text(title,style=MaterialTheme.typography.titleLarge,maxLines=1,overflow=TextOverflow.Ellipsis)
            if(subtitle!=null)Text(subtitle,style=MaterialTheme.typography.bodySmall,color=Brand.Sub,maxLines=1,overflow=TextOverflow.Ellipsis)}},
        navigationIcon={if(onBack!=null)IconButton(onClick=onBack,modifier=Modifier.testTag("back")){Icon(Icons.AutoMirrored.Filled.ArrowBack,"Back")}},
        actions=actions,
        colors=TopAppBarDefaults.topAppBarColors(containerColor=Brand.Bg,scrolledContainerColor=Color.White))
}

/** Compact sync indicator shown in every top bar. */
@Composable
fun SyncBadge(state:SyncState,online:Boolean,pending:Int,attention:Int,onClick:()->Unit){
    val (label,fg,bg,icon)=when{
        !online->Quad("Offline"+if(pending>0)" · $pending" else "",Brand.Warn,Brand.WarnBg,Icons.Filled.CloudOff)
        attention>0->Quad("$attention need review",Brand.Danger,Brand.DangerBg,Icons.Filled.ErrorOutline)
        state.running->Quad("Syncing",Brand.Blue,Brand.BlueBg,Icons.Filled.Sync)
        pending>0->Quad("$pending pending",Brand.Warn,Brand.WarnBg,Icons.Filled.CloudUpload)
        else->Quad("Synced",Brand.Green,Brand.Pale,Icons.Filled.CloudDone)
    }
    Surface(onClick=onClick,shape=RoundedCornerShape(50),color=bg,modifier=Modifier.padding(end=8.dp).testTag("sync-badge")){
        Row(Modifier.padding(horizontal=10.dp,vertical=6.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(5.dp)){
            Icon(icon,null,tint=fg,modifier=Modifier.size(16.dp));Text(label,color=fg,style=MaterialTheme.typography.labelMedium)
        }
    }
}
data class Quad<A,B,C,D>(val a:A,val b:B,val c:C,val d:D)

@Composable
fun OfflineBanner(online:Boolean,pending:Int){
    if(online)return
    Row(Modifier.fillMaxWidth().background(Brand.WarnBg).padding(horizontal=16.dp,vertical=8.dp).testTag("offline-banner"),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
        Icon(Icons.Filled.CloudOff,null,tint=Brand.Warn,modifier=Modifier.size(18.dp))
        Text("You're offline. Showing saved data"+if(pending>0)"; $pending change(s) will sync when connected." else ".",style=MaterialTheme.typography.bodySmall,color=Brand.Warn)
    }
}

@Composable
fun CrmCard(modifier:Modifier=Modifier,onClick:(()->Unit)?=null,content:@Composable ColumnScope.()->Unit){
    val colors=CardDefaults.cardColors(containerColor=Color.White)
    val border=BorderStroke(1.dp,Brand.Line)
    if(onClick!=null)Card(onClick=onClick,modifier=modifier.fillMaxWidth(),colors=colors,border=border,shape=MaterialTheme.shapes.medium){Column(Modifier.padding(14.dp),content=content)}
    else Card(modifier=modifier.fillMaxWidth(),colors=colors,border=border,shape=MaterialTheme.shapes.medium){Column(Modifier.padding(14.dp),content=content)}
}

@Composable
fun StatCard(label:String,value:String,icon:ImageVector,tint:Color,modifier:Modifier=Modifier,hint:String?=null,onClick:(()->Unit)?=null){
    CrmCard(modifier,onClick){
        Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
            Box(Modifier.size(36.dp).clip(RoundedCornerShape(10.dp)).background(tint.copy(alpha=0.12f)),contentAlignment=Alignment.Center){Icon(icon,null,tint=tint,modifier=Modifier.size(20.dp))}
            Column{
                Text(value,style=MaterialTheme.typography.headlineSmall)
                Text(label,style=MaterialTheme.typography.bodySmall,color=Brand.Sub,maxLines=1,overflow=TextOverflow.Ellipsis)
            }
        }
        if(hint!=null)Text(hint,style=MaterialTheme.typography.labelSmall,color=Brand.Sub,modifier=Modifier.padding(top=6.dp))
    }
}

@Composable
fun SearchField(value:String,onChange:(String)->Unit,placeholder:String,modifier:Modifier=Modifier){
    OutlinedTextField(value,onChange,modifier=modifier.fillMaxWidth().testTag("search"),singleLine=true,placeholder={Text(placeholder,maxLines=1,overflow=TextOverflow.Ellipsis)},
        leadingIcon={Icon(Icons.Filled.Search,null)},
        trailingIcon={if(value.isNotEmpty())IconButton(onClick={onChange("")}){Icon(Icons.Filled.Close,"Clear search")}},
        shape=RoundedCornerShape(12.dp),
        colors=OutlinedTextFieldDefaults.colors(unfocusedContainerColor=Color.White,focusedContainerColor=Color.White,unfocusedBorderColor=Brand.Line))
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun <T> FilterRow(options:List<Pair<T,String>>,selected:T,onSelect:(T)->Unit,modifier:Modifier=Modifier){
    Row(modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)){
        options.forEach{(value,label)->
            FilterChip(selected=selected==value,onClick={onSelect(value)},label={Text(label,Modifier.padding(horizontal=2.dp))},shape=RoundedCornerShape(50),
                border=FilterChipDefaults.filterChipBorder(true,selected==value,borderColor=Brand.Line),
                colors=FilterChipDefaults.filterChipColors(containerColor=Color.White,selectedContainerColor=Brand.GreenDark,selectedLabelColor=Color.White))
        }
    }
}

@Composable
fun Pill(text:String,fg:Color,bg:Color,modifier:Modifier=Modifier){
    Text(text,color=fg,style=MaterialTheme.typography.labelMedium,maxLines=1,modifier=modifier.clip(RoundedCornerShape(50)).background(bg).padding(horizontal=10.dp,vertical=4.dp))
}
@Composable fun StageBadge(stage:String,pipeline:Pipeline){val (fg,bg)=Brand.stage(pipeline.tone(stage));Pill(stage,fg,bg)}

@Composable
fun Avatar(name:String,channel:String="",size:Int=40){
    val initials=name.trim().split(Regex("\\s+")).map{w->w.filter{c->c.isLetterOrDigit()}}.filter{it.isNotEmpty()}.take(2).joinToString(""){it.first().uppercase()}.ifEmpty{"?"}
    val (fg,bg)=Brand.person(name)
    Box(Modifier.size(size.dp)){
        Box(Modifier.fillMaxSize().clip(CircleShape).background(bg),contentAlignment=Alignment.Center){Text(initials,color=fg,style=if(size>48)MaterialTheme.typography.titleLarge else MaterialTheme.typography.labelLarge)}
        if(channel.isNotEmpty()&&channel!="Other")Box(Modifier.size((size/3.5).dp).align(Alignment.BottomEnd).clip(CircleShape).background(Color.White).padding(1.5.dp).clip(CircleShape).background(Brand.channel(channel)))
    }
}

@Composable
fun ListRow(title:String,subtitle:String,modifier:Modifier=Modifier,leading:(@Composable ()->Unit)?=null,trailing:(@Composable ()->Unit)?=null,meta:String?=null,onClick:(()->Unit)?=null){
    CrmCard(modifier,onClick){
        Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
            leading?.invoke()
            Column(Modifier.weight(1f)){
                Text(title,style=MaterialTheme.typography.titleMedium,maxLines=1,overflow=TextOverflow.Ellipsis)
                if(subtitle.isNotBlank())Text(subtitle,style=MaterialTheme.typography.bodyMedium,color=Brand.Sub,maxLines=2,overflow=TextOverflow.Ellipsis)
                if(meta!=null)Text(meta,style=MaterialTheme.typography.labelSmall,color=Brand.Sub,maxLines=1)
            }
            trailing?.invoke()
        }
    }
}

/** A round button with its name below. The first thing a person does with a customer is marked [main]. */
@Composable
fun QuickAction(icon:ImageVector,label:String,modifier:Modifier=Modifier,main:Boolean=false,enabled:Boolean=true,onClick:()->Unit){
    val bg=when{!enabled->Brand.Chip;main->Brand.Green;else->Brand.Pale};val fg=when{!enabled->Brand.Sub.copy(alpha=0.5f);main->Color.White;else->Brand.GreenDark}
    Column(modifier.clip(RoundedCornerShape(16.dp)).clickable(enabled=enabled,role=androidx.compose.ui.semantics.Role.Button,onClick=onClick).padding(vertical=6.dp),horizontalAlignment=Alignment.CenterHorizontally){
        Box(Modifier.size(50.dp).clip(CircleShape).background(bg),contentAlignment=Alignment.Center){Icon(icon,null,tint=fg,modifier=Modifier.size(23.dp))}
        Text(label,style=MaterialTheme.typography.labelMedium,color=if(enabled)Brand.Ink else Brand.Sub,maxLines=1,overflow=TextOverflow.Ellipsis,modifier=Modifier.padding(top=6.dp))
    }
}

/** How somebody can sign in, as the server says. The admin sees it, never a password. */
data class SignIn(val state:String,val until:Long){
    val label get()=when(state){"none"->"No password yet";"temporary"->"Temporary password · ${com.priority.crm.PasswordReminder.hours(until)} h left";"locked"->"Locked";else->""}
    val action get()=when(state){"none"->"Give password";"locked"->"Unlock";else->"Reset password"}
    companion object{fun all(j:org.json.JSONObject):Map<String,SignIn>{val p=j.optJSONObject("people")?:return emptyMap();return p.keys().asSequence().associateWith{k->p.getJSONObject(k).let{SignIn(it.optString("state"),if(it.isNull("until"))0L else it.optLong("until"))}}}}
}
/** Gives [name] a temporary password: the first one, a new one, or the one that unlocks. */
@Composable
fun TemporaryPasswordDialog(vm:com.priority.crm.CrmViewModel,member:String,name:String,email:String,state:String,close:()->Unit){
    val ctx=androidx.compose.ui.platform.LocalContext.current;val busy by vm.busy.collectAsStateWithLifecycle();var given by remember(member){mutableStateOf("")}
    AlertDialog(onDismissRequest={if(given.isBlank())close()},title={Text(if(given.isBlank()&&state=="locked")"Unlock $name" else "Temporary password")},text={Column(Modifier.testTag("temporary-dialog"),verticalArrangement=Arrangement.spacedBy(8.dp)){
        if(given.isBlank())Text(when(state){"locked"->"This account is locked, because no own password was set within 24 hours. Unlocking gives a new temporary password.";"none"->"$name has no password yet.";else->"The present password of $name stops working, and they are signed out everywhere."})
        else{
            Text("Give this to $name privately. They sign in with $email.")
            OutlinedTextField(given,{},readOnly=true,label={Text("Temporary password")},textStyle=MaterialTheme.typography.titleLarge,modifier=Modifier.fillMaxWidth().testTag("temporary-password"))
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                FilledTonalButton(onClick={ctx.getSystemService(android.content.ClipboardManager::class.java).setPrimaryClip(android.content.ClipData.newPlainText("Temporary password",given).apply{if(android.os.Build.VERSION.SDK_INT>=33)description.extras=android.os.PersistableBundle().apply{putBoolean(android.content.ClipDescription.EXTRA_IS_SENSITIVE,true)}})}){Icon(Icons.Filled.ContentCopy,null,modifier=Modifier.size(18.dp));Spacer(Modifier.width(8.dp));Text("Copy")}
                OutlinedButton(onClick={ctx.startActivity(android.content.Intent.createChooser(android.content.Intent(android.content.Intent.ACTION_SEND).setType("text/plain").putExtra(android.content.Intent.EXTRA_TEXT,given),"Send to $name"))}){Icon(Icons.Filled.Share,null,modifier=Modifier.size(18.dp));Spacer(Modifier.width(8.dp));Text("Share")}
            }
            Text("They must set their own password within 24 hours and are reminded of it. Otherwise the account locks and you have to unlock it. This is not shown again.",style=MaterialTheme.typography.bodySmall,color=Brand.Sub)
        }
    }},confirmButton={if(given.isBlank())Button(enabled=!busy,modifier=Modifier.testTag("temporary-give"),onClick={vm.run{given=vm.voiceCall{it.auth(org.json.JSONObject().put("action","temporary").put("id",member))}.getString("password")}}){Text(when(state){"locked"->"Unlock";"none"->"Give password";else->"Reset"})} else Button(onClick=close){Text("Done")}},dismissButton={if(given.isBlank())TextButton(onClick=close){Text("Cancel")}})
}
/** Stays on every screen until the own password is set. */
@Composable
fun PasswordBanner(until:Long,onSet:()->Unit){
    if(until<=0L)return
    Row(Modifier.fillMaxWidth().background(Brand.WarnBg).padding(start=16.dp,end=8.dp,top=4.dp,bottom=4.dp).testTag("password-banner"),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
        Icon(Icons.Filled.Key,null,tint=Brand.Warn,modifier=Modifier.size(18.dp))
        Text("Set your own password. Your account locks in ${com.priority.crm.PasswordReminder.left(until)}.",style=MaterialTheme.typography.bodySmall,color=Brand.Warn,modifier=Modifier.weight(1f))
        TextButton(onClick=onSet,modifier=Modifier.testTag("password-set")){Text("Set now")}
    }
}

data class MenuItem(val icon:ImageVector,val title:String,val sub:String,val tag:String,val tint:Color=Brand.Green,val count:Int=0,val onClick:()->Unit)
/** Entries that belong together, in one card. */
@Composable
fun MenuGroup(title:String,items:List<MenuItem>){
    if(items.isEmpty())return
    Column{
        if(title.isNotBlank())Text(title,style=MaterialTheme.typography.labelLarge,color=Brand.Sub,modifier=Modifier.padding(start=6.dp,top=10.dp,bottom=8.dp))
        Card(colors=CardDefaults.cardColors(containerColor=Color.White),border=BorderStroke(1.dp,Brand.Line),shape=MaterialTheme.shapes.medium){
            items.forEachIndexed{i,m->
                Row(Modifier.fillMaxWidth().clickable(onClick=m.onClick).testTag(m.tag).padding(horizontal=14.dp,vertical=12.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(14.dp)){
                    Box(Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)).background(m.tint.copy(alpha=0.12f)),contentAlignment=Alignment.Center){Icon(m.icon,null,tint=m.tint,modifier=Modifier.size(21.dp))}
                    Column(Modifier.weight(1f)){Text(m.title,style=MaterialTheme.typography.titleSmall,fontSize=androidx.compose.ui.unit.TextUnit(15f,androidx.compose.ui.unit.TextUnitType.Sp));Text(m.sub,style=MaterialTheme.typography.bodySmall,color=Brand.Sub,maxLines=2,overflow=TextOverflow.Ellipsis)}
                    if(m.count>0)Pill(m.count.toString(),Color.White,Brand.Danger)
                    Icon(Icons.Filled.ChevronRight,null,tint=Brand.Sub.copy(alpha=0.6f),modifier=Modifier.size(20.dp))
                }
                if(i<items.lastIndex)HorizontalDivider(Modifier.padding(start=68.dp),color=Brand.Line)
            }
        }
    }
}

/** Parts of one screen. */
@Composable
fun SectionTabs(options:List<Pair<String,String>>,selected:String,onSelect:(String)->Unit){
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Color(0xffe6ecee)).padding(4.dp)){
        options.forEach{(key,label)->val on=key==selected
            Box(Modifier.weight(1f).clip(RoundedCornerShape(11.dp)).background(if(on)Color.White else Color.Transparent).selectable(on,role=androidx.compose.ui.semantics.Role.Tab){onSelect(key)}.heightIn(min=40.dp).testTag("section-"+key),contentAlignment=Alignment.Center){
                Text(label,style=MaterialTheme.typography.labelLarge,color=if(on)Brand.GreenDark else Brand.Sub,maxLines=1)
            }
        }
    }
}

@Composable
fun SectionTitle(text:String,modifier:Modifier=Modifier,action:(@Composable ()->Unit)?=null){
    Row(modifier.fillMaxWidth().padding(top=8.dp),verticalAlignment=Alignment.CenterVertically){
        Text(text,style=MaterialTheme.typography.titleMedium,modifier=Modifier.weight(1f));action?.invoke()
    }
}

@Composable
fun EmptyState(icon:ImageVector,title:String,body:String,modifier:Modifier=Modifier,action:(@Composable ()->Unit)?=null){
    Column(modifier.fillMaxWidth().padding(32.dp).testTag("empty-state"),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(8.dp)){
        Box(Modifier.size(56.dp).clip(CircleShape).background(Brand.Pale),contentAlignment=Alignment.Center){Icon(icon,null,tint=Brand.Green)}
        Text(title,style=MaterialTheme.typography.titleMedium)
        Text(body,style=MaterialTheme.typography.bodyMedium,color=Brand.Sub,textAlign=androidx.compose.ui.text.style.TextAlign.Center)
        action?.invoke()
    }
}
@Composable
fun ErrorState(message:String,onRetry:(()->Unit)?=null){
    Column(Modifier.fillMaxWidth().padding(24.dp).testTag("error-state"),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(8.dp)){
        Icon(Icons.Filled.ErrorOutline,null,tint=Brand.Danger,modifier=Modifier.size(36.dp))
        Text(message,style=MaterialTheme.typography.bodyMedium,color=Brand.Ink,textAlign=androidx.compose.ui.text.style.TextAlign.Center)
        if(onRetry!=null)OutlinedButton(onClick=onRetry){Text("Try again")}
    }
}
@Composable
fun LoadingState(label:String="Loading"){
    Column(Modifier.fillMaxWidth().padding(40.dp).testTag("loading-state"),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(12.dp)){
        CircularProgressIndicator(color=Brand.Green);Text(label,color=Brand.Sub)
    }
}

@Composable
fun TimelineEntry(icon:ImageVector,tint:Color,title:String,body:String,time:Long,last:Boolean,onClick:(()->Unit)?=null){
    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min).then(if(onClick!=null)Modifier.clickable(onClick=onClick) else Modifier)){
        Column(horizontalAlignment=Alignment.CenterHorizontally,modifier=Modifier.width(36.dp)){
            Box(Modifier.size(30.dp).clip(CircleShape).background(tint.copy(alpha=0.12f)),contentAlignment=Alignment.Center){Icon(icon,null,tint=tint,modifier=Modifier.size(16.dp))}
            if(!last)Box(Modifier.width(2.dp).weight(1f).background(Brand.Line))
        }
        Column(Modifier.weight(1f).padding(start=8.dp,bottom=14.dp)){
            Row{Text(title,style=MaterialTheme.typography.labelLarge,modifier=Modifier.weight(1f));Text(when_(time),style=MaterialTheme.typography.labelSmall,color=Brand.Sub)}
            if(body.isNotBlank())Text(body,style=MaterialTheme.typography.bodyMedium,color=Brand.Ink)
        }
    }
}

@Composable
fun KeyValue(label:String,value:String){
    if(value.isBlank())return
    Row(Modifier.fillMaxWidth().padding(vertical=4.dp)){Text(label,style=MaterialTheme.typography.bodyMedium,color=Brand.Sub,modifier=Modifier.width(120.dp));Text(value,style=MaterialTheme.typography.bodyMedium,modifier=Modifier.weight(1f))}
}

@Composable
fun ConfirmDialog(title:String,body:String,confirm:String,danger:Boolean=false,onConfirm:()->Unit,onDismiss:()->Unit){
    AlertDialog(onDismissRequest=onDismiss,title={Text(title)},text={Text(body)},
        confirmButton={Button(onClick={onDismiss();onConfirm()},colors=if(danger)ButtonDefaults.buttonColors(containerColor=Brand.Danger) else ButtonDefaults.buttonColors()){Text(confirm)}},
        dismissButton={TextButton(onClick=onDismiss){Text("Cancel")}})
}

@Composable
fun Field(value:String,onChange:(String)->Unit,label:String,modifier:Modifier=Modifier,number:Boolean=false,phone:Boolean=false,lines:Int=1,enabled:Boolean=true,error:String?=null){
    OutlinedTextField(value,onChange,label={Text(label)},modifier=modifier.fillMaxWidth(),singleLine=lines==1,minLines=lines,enabled=enabled,isError=error!=null,
        supportingText=error?.let{{Text(it)}},
        keyboardOptions=KeyboardOptions(keyboardType=when{number->KeyboardType.Decimal;phone->KeyboardType.Phone;else->KeyboardType.Text}),
        shape=RoundedCornerShape(12.dp),colors=OutlinedTextFieldDefaults.colors(unfocusedContainerColor=Color.White,focusedContainerColor=Color.White,errorContainerColor=Color.White,unfocusedBorderColor=Color(0xffd3dbe0)))
}

/** Date + time picker returning epoch millis. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DateTimeField(label:String,value:Long?,onChange:(Long?)->Unit,allowClear:Boolean=false,withTime:Boolean=true){
    var pickDate by remember{mutableStateOf(false)}
    var pickTime by remember{mutableStateOf<Long?>(null)}
    OutlinedCard(onClick={pickDate=true},modifier=Modifier.fillMaxWidth(),shape=RoundedCornerShape(12.dp),border=BorderStroke(1.dp,Brand.Line)){
        Row(Modifier.padding(14.dp),verticalAlignment=Alignment.CenterVertically){
            Icon(Icons.Filled.Event,null,tint=Brand.Sub);Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)){Text(label,style=MaterialTheme.typography.labelSmall,color=Brand.Sub);Text(if(value==null||value<=0)"Not set" else if(withTime)stamp(value) else DateFormat.getDateInstance(DateFormat.MEDIUM).format(Date(value)))}
            if(allowClear&&value!=null&&value>0)IconButton(onClick={onChange(null)}){Icon(Icons.Filled.Close,"Clear date")}
        }
    }
    if(pickDate){
        val state=rememberDatePickerState(initialSelectedDateMillis=(value?.takeIf{it>0}?:System.currentTimeMillis()).let{utcMidnight(it)})
        DatePickerDialog(onDismissRequest={pickDate=false},confirmButton={TextButton(onClick={
            pickDate=false
            val sel=state.selectedDateMillis
            if(sel!=null){ if(withTime)pickTime=sel else onChange(localFromUtcDate(sel,12,0)) }
        }){Text("Next")}},dismissButton={TextButton(onClick={pickDate=false}){Text("Cancel")}}){DatePicker(state)}
    }
    val day=pickTime
    if(day!=null){
        val cal=Calendar.getInstance().apply{timeInMillis=value?.takeIf{it>0}?:System.currentTimeMillis()}
        val t=rememberTimePickerState(cal.get(Calendar.HOUR_OF_DAY),cal.get(Calendar.MINUTE))
        AlertDialog(onDismissRequest={pickTime=null},title={Text("Time")},text={TimePicker(t)},
            confirmButton={TextButton(onClick={pickTime=null;onChange(localFromUtcDate(day,t.hour,t.minute))}){Text("Set")}},
            dismissButton={TextButton(onClick={pickTime=null}){Text("Cancel")}})
    }
}
private fun utcMidnight(local:Long):Long{val c=Calendar.getInstance().apply{timeInMillis=local};val u=Calendar.getInstance(java.util.TimeZone.getTimeZone("UTC"));u.clear();u.set(c.get(Calendar.YEAR),c.get(Calendar.MONTH),c.get(Calendar.DAY_OF_MONTH));return u.timeInMillis}
private fun localFromUtcDate(utc:Long,h:Int,m:Int):Long{val u=Calendar.getInstance(java.util.TimeZone.getTimeZone("UTC")).apply{timeInMillis=utc};return Calendar.getInstance().apply{clear();set(u.get(Calendar.YEAR),u.get(Calendar.MONTH),u.get(Calendar.DAY_OF_MONTH),h,m)}.timeInMillis}

fun stamp(t:Long):String=if(t<=0)"" else DateFormat.getDateTimeInstance(DateFormat.MEDIUM,DateFormat.SHORT).format(Date(t))
/** Relative short time label ("Today 14:30", "Yesterday", "12 Mar"). */
fun when_(t:Long):String {
    if(t<=0)return ""
    val now=Calendar.getInstance();val c=Calendar.getInstance().apply{timeInMillis=t}
    val time=DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(t))
    val days=dayIndex(c)-dayIndex(now)
    return when(days){0L->"Today $time";-1L->"Yesterday $time";1L->"Tomorrow $time";else->DateFormat.getDateInstance(DateFormat.MEDIUM).format(Date(t))}
}
fun dayName(t:Long):String{
    val days=dayIndex(Calendar.getInstance().apply{timeInMillis=t})-dayIndex(Calendar.getInstance())
    return when(days){0L->"Today";-1L->"Yesterday";else->DateFormat.getDateInstance(DateFormat.FULL).format(Date(t))}
}
fun dayIndex(c:Calendar):Long=(c.timeInMillis+c.get(Calendar.ZONE_OFFSET)+c.get(Calendar.DST_OFFSET))/86_400_000L
fun startOfToday():Long=Calendar.getInstance().apply{set(Calendar.HOUR_OF_DAY,0);set(Calendar.MINUTE,0);set(Calendar.SECOND,0);set(Calendar.MILLISECOND,0)}.timeInMillis
fun money(v:Double):String="₹"+java.text.NumberFormat.getNumberInstance(java.util.Locale("en","IN")).apply{maximumFractionDigits=0}.format(v)

@Composable
fun FormSection(title:String,content:@Composable ColumnScope.()->Unit){
    Text(title,style=MaterialTheme.typography.labelLarge,color=Brand.Sub,modifier=Modifier.padding(top=12.dp,bottom=4.dp))
    Column(verticalArrangement=Arrangement.spacedBy(8.dp),content=content)
}

@Composable
fun OwnerPicker(owners:List<Pair<String,String>>,selected:String,onSelect:(String)->Unit,enabled:Boolean=true,label:String="Assigned to"){
    var open by remember{mutableStateOf(false)}
    Box{
        OutlinedCard(onClick={if(enabled)open=true},modifier=Modifier.fillMaxWidth().testTag("owner-picker"),shape=RoundedCornerShape(12.dp),border=BorderStroke(1.dp,Brand.Line)){
            Row(Modifier.padding(14.dp),verticalAlignment=Alignment.CenterVertically){
                Icon(Icons.Filled.Person,null,tint=Brand.Sub);Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)){Text(label,style=MaterialTheme.typography.labelSmall,color=Brand.Sub);Text(owners.firstOrNull{it.first==selected}?.second?:"Unassigned")}
                if(enabled)Icon(Icons.Filled.ArrowDropDown,null)
            }
        }
        DropdownMenu(open,{open=false}){owners.forEach{(id,name)->DropdownMenuItem(text={Text(name)},onClick={open=false;onSelect(id)})}}
    }
}

/** Checkbox with its label; the whole row toggles, as touch users expect. */
@Composable
fun CheckRow(checked:Boolean,onChange:(Boolean)->Unit,label:String,enabled:Boolean=true,modifier:Modifier=Modifier){
    Row(modifier.fillMaxWidth().toggleable(checked,enabled=enabled,role=androidx.compose.ui.semantics.Role.Checkbox,onValueChange=onChange).padding(vertical=4.dp),
        verticalAlignment=Alignment.CenterVertically){
        Checkbox(checked,null,enabled=enabled,modifier=Modifier.padding(horizontal=12.dp))
        Text(label,style=MaterialTheme.typography.bodyMedium,color=if(enabled)Brand.Ink else Brand.Sub)
    }
}
