package com.priority.crm

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.text.DateFormat
import java.util.Date
import java.util.UUID

// External operations are deliberately online and explicitly confirmed; never put these in the auto-retry outbox.
@Composable
fun Engagement(
    section:String,
    all:List<JSONObject>,
    api:()->Api,
    enabled:Boolean,
    refresh:()->Unit,
    enqueue:(JSONObject)->Unit
) {
    val scope=rememberCoroutineScope()
    var channels by remember{mutableStateOf<List<JSONObject>>(emptyList())}
    var canPublish by remember{mutableStateOf(false)}
    var busy by remember{mutableStateOf(false)}
    var status by remember{mutableStateOf("")}
    var selected by remember{mutableStateOf("")}
    var reply by remember{mutableStateOf("")}
    var template by remember{mutableStateOf(false)}
    var templateName by remember{mutableStateOf("")}
    var language by remember{mutableStateOf("en")}
    var parameters by remember{mutableStateOf("")}
    var commentId by remember{mutableStateOf("")}
    var nonce by remember{mutableStateOf(UUID.randomUUID().toString())}
    var confirm by remember{mutableStateOf<JSONObject?>(null)}
    var preparePost by remember{mutableStateOf(false)}
    var postCaption by remember{mutableStateOf("")}
    var postImage by remember{mutableStateOf("")}
    var postChannel by remember{mutableStateOf("Facebook")}
    var plannedDays by remember{mutableStateOf("0")}
    fun resetReply(){reply="";template=false;templateName="";parameters="";commentId="";nonce=UUID.randomUUID().toString()}
    fun request(block:suspend ()->Unit){
        if(busy)return
        busy=true;status=""
        scope.launch{try{block()}catch(e:Exception){status=e.message?:"Operation interrupted. Check account before retrying."}finally{busy=false}}
    }
    suspend fun refreshChannels(){
        val data=withContext(Dispatchers.IO){api().crm(JSONObject().put("op","load"))}
        val arr=data.optJSONArray("channels")?:JSONArray()
        channels=(0 until arr.length()).map{arr.getJSONObject(it)}
        canPublish=data.optJSONObject("user")?.optBoolean("canPublish")==true
    }
    fun linked(ch:String)=channels.firstOrNull{it.optString("name")==ch}
    LaunchedEffect(section){try{refreshChannels()}catch(_:Exception){status="Offline: cached records and local drafts are available."}}
    Column(Modifier.fillMaxSize(),verticalArrangement=Arrangement.spacedBy(6.dp)){
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
            Text(section,style=MaterialTheme.typography.headlineSmall)
            TextButton(enabled=!busy,onClick={request{refreshChannels();refresh();status="Refresh requested"}}){Text("Refresh")}
        }
        if(!enabled)Text("External integrations disabled. Drafts and cached data remain available.",style=MaterialTheme.typography.bodySmall)
        if(busy)LinearProgressIndicator(Modifier.fillMaxWidth())
        if(status.isNotEmpty())Text(status,style=MaterialTheme.typography.bodySmall)
        if(section=="Inbox"){
            val contacts=all.filter{it.optString("kind")=="lead" && it.optString("channel") in setOf("WhatsApp","Instagram","Facebook")}
            val messages=all.filter{it.optString("kind")=="msg"}
            val customer=contacts.firstOrNull{it.optString("id")==selected}
            if(customer==null){
                Row(Modifier.horizontalScroll(rememberScrollState())){
                    listOf("WhatsApp","Instagram","Facebook").forEach{ch->
                        val account=linked(ch)?.optString("account")
                        TextButton(enabled=enabled&&account!=null&&!busy,onClick={request{
                            withContext(Dispatchers.IO){api().crm(JSONObject().put("op","sync").put("channel",ch).put("account",account))}
                            refresh();status="Synced $ch"
                        }}){Text("Sync $ch")}
                    }
                }
                if(contacts.isEmpty())Text("No cached conversations. Connect channels in web admin, then sync.")
                LazyColumn(verticalArrangement=Arrangement.spacedBy(8.dp)){
                    items(contacts,key={it.optString("id")}){l->
                        val last=messages.filter{it.optString("lead")==l.optString("id")}.maxByOrNull{it.optLong("created")}
                        Card(onClick={selected=l.optString("id");resetReply()},modifier=Modifier.fillMaxWidth(),colors=CardDefaults.cardColors(containerColor=Color.White)){
                            Column(Modifier.padding(14.dp)){
                                Text(l.optString("name"),style=MaterialTheme.typography.titleMedium);Text(l.optString("channel")+" · "+l.optString("permission"))
                                Text(last?.optString("body")?.take(100)?:"No synced message")
                            }
                        }
                    }
                }
            }else{
                val ch=customer.optString("channel")
                val account=linked(ch)?.optString("account")
                val thread=messages.filter{it.optString("lead")==selected}.sortedByDescending{it.optLong("created")}
                val recent=thread.any{it.optString("dir")=="in"&&!it.optBoolean("comment")&&System.currentTimeMillis()-it.optLong("created") in 0L until 86400000L}
                val allowed=!customer.optBoolean("archived")&&customer.optString("permission")!="Opted out"
                val allowedTemplate=ch=="WhatsApp"&&customer.optString("permission")=="Opted in"
                Column(Modifier.weight(1f).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
                    TextButton(onClick={selected="";resetReply()}){Text("Back to inbox")}
                    Text(customer.optString("name"),style=MaterialTheme.typography.titleLarge)
                    thread.take(100).forEach{m->
                        Card(Modifier.fillMaxWidth(),colors=CardDefaults.cardColors(containerColor=Color.White)){Column(Modifier.padding(10.dp)){
                            Text(if(m.optString("dir")=="in")"Received" else "Sent",style=MaterialTheme.typography.labelSmall)
                            Text(m.optString("body"))
                            if(m.optBoolean("comment")&&m.optString("dir")=="in"&&ch!="WhatsApp")TextButton(onClick={commentId=m.optString("id");template=false}){Text("Reply to this public comment")}
                        }}
                    }
                    if(!allowed)Text("Archived or opted-out customer. Sending disabled.")
                    if(!recent&&commentId.isEmpty())Text("No inbound message in the 24-hour service window. WhatsApp approved templates require opt-in.")
                    if(ch!="WhatsApp"&&account!=null)OutlinedButton(enabled=enabled&&!busy,onClick={request{
                        withContext(Dispatchers.IO){api().crm(JSONObject().put("op","sync").put("channel",ch).put("account",account).put("comments",true))}
                        refresh();status="Comments synced"
                    }}){Text("Sync comments")}
                    if(commentId.isNotEmpty())TextButton(onClick={commentId=""}){Text("Public comment selected · Clear")}
                    if(allowedTemplate&&commentId.isEmpty())Row{Checkbox(template,{template=it});Text("Approved WhatsApp template",Modifier.padding(top=12.dp))}
                    if(template){
                        OutlinedTextField(templateName,{templateName=it},label={Text("Approved template name")},modifier=Modifier.fillMaxWidth())
                        OutlinedTextField(language,{language=it},label={Text("Template locale e.g. en")},modifier=Modifier.fillMaxWidth())
                        OutlinedTextField(parameters,{parameters=it},label={Text("Body parameters, one per line")},modifier=Modifier.fillMaxWidth())
                    }else OutlinedTextField(reply,{reply=it},label={Text("Reply")},modifier=Modifier.fillMaxWidth())
                    val valid=if(template)allowedTemplate&&templateName.isNotBlank()&&language.isNotBlank() else reply.isNotBlank()&&(recent||commentId.isNotEmpty())
                    Button(enabled=enabled&&account!=null&&allowed&&valid&&!busy,onClick={
                        val data=JSONObject().put("body",if(template)"" else reply.trim())
                        if(template)data.put("template",templateName.trim()).put("language",language.trim()).put("parameters",JSONArray(parameters.lines().map{it.trim()}.filter{it.isNotEmpty()}))
                        val payload=JSONObject().put("op","send").put("id",selected).put("rev",customer.optInt("rev")).put("channel",ch).put("account",account).put("data",data).put("nonce",nonce)
                        if(commentId.isNotEmpty())payload.put("comment",commentId)
                        confirm=payload
                    }){Text("Review & send")}
                    Text("Nothing sends in the background. For an interrupted request, refresh and check Meta before trying again.")
                }
            }
        }else{
            Button(enabled=!busy,onClick={preparePost=true}){Text("New draft")}
            Text("Drafts sync through your private CRM. Publishing is manual, requires a linked channel and authorised role.")
            LazyColumn(verticalArrangement=Arrangement.spacedBy(8.dp)){
                items(all.filter{it.optString("kind")=="post"}.sortedByDescending{it.optLong("created")},key={it.optString("id")}){p->
                    val ch=p.optString("channel")
                    val account=linked(ch)?.optString("account")
                    val published=p.optLong("published")>0
                    Card(Modifier.fillMaxWidth(),colors=CardDefaults.cardColors(containerColor=Color.White)){
                        Column(Modifier.padding(12.dp)){
                            Text(ch+" · "+if(published)"Published" else "Draft",style=MaterialTheme.typography.titleMedium)
                            Text(p.optString("body"));if(p.optLong("due")>0)Text("Planned "+DateFormat.getDateTimeInstance().format(Date(p.optLong("due"))))
                            if(!published)Button(enabled=enabled&&canPublish&&account!=null&&!busy,onClick={
                                confirm=JSONObject().put("op","publish").put("id",p.optString("id")).put("rev",p.optInt("rev")).put("channel",ch).put("account",account)
                            }){Text("Review & publish")}
                        }
                    }
                }
            }
        }
    }
    if(preparePost)AlertDialog(onDismissRequest={preparePost=false},title={Text("New social draft")},text={Column(Modifier.verticalScroll(rememberScrollState())){
        Row{listOf("Facebook","Instagram").forEach{ch->FilterChip(selected=postChannel==ch,onClick={postChannel=ch},label={Text(ch)})}}
        OutlinedTextField(postCaption,{postCaption=it},label={Text("Caption")})
        OutlinedTextField(postImage,{postImage=it},label={Text("Public HTTPS image URL")})
        OutlinedTextField(plannedDays,{plannedDays=it},label={Text("Planned in days (0 = today)")})
    }},confirmButton={Button(enabled=postCaption.isNotBlank()&&postCaption.length<=2200&&(postChannel!="Instagram"||postImage.startsWith("https://"))&&(postImage.isBlank()||postImage.startsWith("https://")),onClick={
        val d=plannedDays.toLongOrNull()?.coerceIn(0,365)?:0L
        enqueue(JSONObject().put("id",UUID.randomUUID().toString()).put("kind","post").put("channel",postChannel).put("body",postCaption.trim()).put("image",postImage.trim()).put("due",System.currentTimeMillis()+d*86400000))
        preparePost=false;postCaption="";postImage="";plannedDays="0"
    }){Text("Save draft")}},dismissButton={TextButton(onClick={preparePost=false}){Text("Cancel")}})
    val action=confirm
    if(action!=null)AlertDialog(onDismissRequest={confirm=null},title={Text(if(action.optString("op")=="send")"Send this reply?" else "Publish this draft?")},text={Text("This will make a real request to "+action.optString("channel")+" using your connected account. Confirm the content and recipient/account. No automatic retry.")},confirmButton={Button(enabled=!busy,onClick={
        confirm=null
        request{
            withContext(Dispatchers.IO){api().crm(action)}
            if(action.optString("op")=="send")resetReply()
            refresh();status="Provider accepted the request. Refresh to see the latest status."
        }
    }){Text("Confirm")}},dismissButton={TextButton(onClick={confirm=null}){Text("Cancel")}})
}
