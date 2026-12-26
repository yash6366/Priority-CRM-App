package com.priority.crm.ui

import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import androidx.compose.runtime.saveable.rememberSaveable
import com.priority.crm.PasswordReminder
import com.priority.crm.CrmViewModel

/** Top-level destinations shown in the bottom bar / navigation rail. */
enum class Tab(val route:String,val labelRes:Int,val icon:ImageVector,val selected:ImageVector) {
    Home("home",com.priority.crm.R.string.nav_home,Icons.Outlined.Home,Icons.Filled.Home),
    Leads("leads",com.priority.crm.R.string.nav_leads,Icons.Outlined.People,Icons.Filled.People),
    Inbox("inbox",com.priority.crm.R.string.nav_inbox,Icons.Outlined.Inbox,Icons.Filled.Inbox),
    Calls("calls",com.priority.crm.R.string.nav_calls,Icons.Outlined.Call,Icons.Filled.Call),
    More("more",com.priority.crm.R.string.nav_more,Icons.Outlined.GridView,Icons.Filled.GridView);
    companion object {
        /** Maps any route to the tab that owns it, so detail screens keep their tab highlighted. */
        fun of(route:String?):Tab = when{
            route==null->Home
            route.startsWith("lead")||route.startsWith("note")->Leads
            route.startsWith("inbox")||route.startsWith("thread")->Inbox
            route.startsWith("call")->Calls
            route.startsWith("home")->Home
            else->More
        }
    }
}

object Routes {
    const val LEAD="lead/{id}"; fun lead(id:String)="lead/$id"
    const val LEAD_EDIT="lead-edit?id={id}"; fun leadEdit(id:String?=null)="lead-edit"+(id?.let{"?id=$it"}?:"")
    const val THREAD="thread/{id}"; fun thread(id:String)="thread/$id"
    const val CALL="call/{id}"; fun call(id:String)="call/$id"
    const val TASKS="tasks"
    const val TASK_EDIT="task-edit?id={id}&lead={lead}"; fun taskEdit(id:String?=null,lead:String?=null)="task-edit?"+listOfNotNull(id?.let{"id=$it"},lead?.let{"lead=$it"}).joinToString("&")
    const val PIPELINE="pipeline"
    const val WORKFLOWS="workflows"
    const val BOARD="board/{id}"; fun board(id:String)="board/$id"
    const val ENTRY="entry?board={board}&id={id}"; fun entry(board:String,id:String?=null)="entry?board=$board"+(id?.let{"&id=$it"}?:"")
    const val SYNC="sync"
    const val CONFLICT="conflict/{id}"; fun conflict(id:String)="conflict/$id"
    const val PROFILE="profile"
    const val REPORTS="reports"
    const val STUDIO="studio"
    const val TEAM="team"
    const val QUICK_REPLIES="quick-replies"
    const val CHANNELS="channels"
    const val AI_VOICE="ai-voice"
    const val BUSINESSES="businesses"
    const val NOTICES="notices"
    const val HANDOVERS="handovers"
    const val HANDOVER="handover/{id}"; fun handover(id:String)="handover/$id"
    const val AI_VOICE_CALL="ai-voice-call/{id}"; fun aiVoiceCall(id:String)="ai-voice-call/$id"
}

/** Width classes used to adapt layouts: compact phones, medium (rail), expanded (two panes). */
@Composable fun widthDp()=LocalConfiguration.current.screenWidthDp
@Composable fun isWide()=widthDp()>=600
@Composable fun isExpanded()=widthDp()>=840

@Composable
fun CrmApp(vm:CrmViewModel){
    val ready by vm.ready.collectAsStateWithLifecycle()
    val storageError by vm.storageError.collectAsStateWithLifecycle()
    val data by vm.data.collectAsStateWithLifecycle()
    val accent=(data.studioConfig?.optJSONObject("branding")?.optString("accent")?.takeIf{it.isNotBlank()}?:data.profile?.optString("accent"))?.let{try{Color(android.graphics.Color.parseColor(it))}catch(_:Exception){null}}
    val snackbar=remember{SnackbarHostState()}
    LaunchedEffect(Unit){vm.message.collect{snackbar.currentSnackbarData?.dismiss();snackbar.showSnackbar(it)}}
    val ctx=androidx.compose.ui.platform.LocalContext.current
    // 0: only the opening animation, 1: the app is drawn below it, 2: the app.
    var opening by remember{mutableIntStateOf(if(Opening.wanted(ctx))0 else 2)}
    CrmTheme(accent){Box{
        if(opening>0)CrmContent(vm,ready,storageError,snackbar)
        if(opening<2)OpeningScreen(ready||storageError.isNotBlank(),{opening=1}){opening=2}
    }}
}

@Composable
private fun CrmContent(vm:CrmViewModel,ready:Boolean,storageError:String,snackbar:SnackbarHostState){
    val session by vm.session.collectAsStateWithLifecycle()
    val opened by vm.opened.collectAsStateWithLifecycle()
    val workLost by vm.workLost.collectAsStateWithLifecycle()
    if(workLost)AlertDialog(onDismissRequest={},title={Text("Unsent work was lost")},text={Text("Android reset the key that protects the data on this phone, for example after a restore. What was not sent yet can no longer be read. Everything already in the CRM is safe. Please check your latest entries.")},confirmButton={TextButton(onClick={vm.lostSeen()}){Text("I understand")}})
    Surface(Modifier.fillMaxSize(),color=MaterialTheme.colorScheme.background){
        when{
            storageError.isNotBlank()->ErrorState(storageError+" Nothing was deleted. The app keeps trying.")
            !ready->LoadingState("Opening secure storage")
            session==null->Scaffold(snackbarHost={SnackbarHost(snackbar)}){p->Box(Modifier.padding(p)){LoginScreen(vm)}}
            // Another business starts from Home. A form of the one before must not stay open.
            else->key(opened){
                MainShell(vm,snackbar);SharedRecordingDialog(vm)
                // Asked once after signing in with a temporary password; the banner stays until it is done.
                val profile by vm.profile.collectAsStateWithLifecycle();var later by rememberSaveable{mutableStateOf(false)}
                if(!later&&PasswordReminder.until(profile)>0L)PasswordDialog(vm){later=true}
            }
        }
    }
}

@Composable
fun MainShell(vm:CrmViewModel,snackbar:SnackbarHostState){
    val nav=rememberNavController()
    val entry by nav.currentBackStackEntryAsState()
    val current=Tab.of(entry?.destination?.route)
    val data by vm.data.collectAsStateWithLifecycle()
    val access by vm.access.collectAsStateWithLifecycle()
    val openVoice by vm.openVoice.collectAsStateWithLifecycle()
    val voiceAllowed by vm.voiceAllowed.collectAsStateWithLifecycle()
    LaunchedEffect(openVoice,voiceAllowed){if(openVoice&&voiceAllowed){
        vm.openVoice.value=false
        // Opened under More, where it lives; on top of Home it would be restored each time Home is tapped.
        nav.navigate(Tab.More.route){popUpTo(nav.graph.findStartDestination().id){saveState=true};launchSingleTop=true}
        nav.navigate(Routes.AI_VOICE){launchSingleTop=true}
    }}
    val openNotices by vm.openNotices.collectAsStateWithLifecycle()
    LaunchedEffect(openNotices){if(openNotices){
        vm.openNotices.value=false
        nav.navigate(Tab.More.route){popUpTo(nav.graph.findStartDestination().id){saveState=true};launchSingleTop=true}
        nav.navigate(Routes.NOTICES){launchSingleTop=true}
    }}
    val allowedRoutes=remember(data,access){com.priority.crm.NavigationRules.visibleTabRoutes(data,access)}
    fun label(tab:Tab):String{
        val module=when(tab){Tab.Leads->"leads";Tab.Inbox->"inbox";Tab.Calls->"calls";else->""}
        return data.studioConfig?.optJSONObject("modules")?.optJSONObject(module)?.optString("label")?.takeIf{it.isNotBlank()}?:when(tab){Tab.Home->"Home";Tab.Leads->"Leads";Tab.Inbox->"Inbox";Tab.Calls->"Calls";Tab.More->"More"}
    }
    val unread=data.threads.count{it.unread}
    val wide=isWide()
    val visibleTabs=remember(allowedRoutes){Tab.entries.filter{it.route in allowedRoutes}}
    fun go(tab:Tab){
        // Re-selecting the current tab returns to that tab's first screen (standard bottom-navigation behaviour).
        if(tab==current&&entry?.destination?.route!=tab.route){
            if(!nav.popBackStack(tab.route,inclusive=false))nav.navigate(tab.route){popUpTo(nav.graph.findStartDestination().id);launchSingleTop=true}
            return
        }
        nav.navigate(tab.route){popUpTo(nav.graph.findStartDestination().id){saveState=true};launchSingleTop=true;restoreState=true}
    }
    @Composable fun badge(tab:Tab)=if(tab==Tab.Inbox&&unread>0)unread.toString() else null
    if(wide){
        Row(Modifier.fillMaxSize()){
            NavigationRail(containerColor=Color.White,modifier=Modifier.testTag("nav-rail")){
                Spacer(Modifier.height(12.dp))
                    visibleTabs.forEach{tab->
                    val tabLabel=label(tab)
                    NavigationRailItem(selected=current==tab,onClick={go(tab)},label={Text(tabLabel)},
                        icon={BadgedBox(badge={badge(tab)?.let{Badge{Text(it)}}}){Icon(if(current==tab)tab.selected else tab.icon,tabLabel)}},
                        modifier=Modifier.testTag("tab-"+tab.route),
                        colors=NavigationRailItemDefaults.colors(indicatorColor=Brand.Pale,selectedIconColor=Brand.GreenDark,selectedTextColor=Brand.GreenDark))
                }
            }
            Scaffold(snackbarHost={SnackbarHost(snackbar)},containerColor=Brand.Bg){p->Box(Modifier.padding(p)){Graph(vm,nav)}}
        }
    }else{
        Scaffold(
            snackbarHost={SnackbarHost(snackbar)},
            containerColor=Brand.Bg,
            bottomBar={
                NavigationBar(containerColor=Color.White,tonalElevation=0.dp,modifier=Modifier.testTag("bottom-nav")){
                    visibleTabs.forEach{tab->
                        val tabLabel=label(tab)
                        NavigationBarItem(selected=current==tab,onClick={go(tab)},label={Text(tabLabel)},
                            icon={BadgedBox(badge={badge(tab)?.let{Badge{Text(it)}}}){Icon(if(current==tab)tab.selected else tab.icon,tabLabel)}},
                            modifier=Modifier.testTag("tab-"+tab.route),
                            colors=NavigationBarItemDefaults.colors(indicatorColor=Brand.Pale,selectedIconColor=Brand.GreenDark,selectedTextColor=Brand.GreenDark))
                    }
                }
            }){p->Box(Modifier.padding(p).consumeWindowInsets(p)){Graph(vm,nav)}}
    }
}

@Composable
private fun Graph(vm:CrmViewModel,nav:NavHostController){
    val opt={name:String->navArgument(name){type=NavType.StringType;nullable=true;defaultValue=null}}
    // The standard change takes 0.7 seconds, which feels slow between two tabs.
    val quick=androidx.compose.animation.core.tween<Float>(160)
    NavHost(nav,startDestination=Tab.Home.route,enterTransition={androidx.compose.animation.fadeIn(quick)},exitTransition={androidx.compose.animation.fadeOut(quick)}){
        composable(Tab.Home.route){HomeScreen(vm,nav)}
        composable(Tab.Leads.route){LeadsScreen(vm,nav)}
        composable(Tab.Inbox.route){InboxScreen(vm,nav)}
        composable(Tab.Calls.route){CallsScreen(vm,nav)}
        composable(Tab.More.route){MoreScreen(vm,nav)}
        composable(Routes.LEAD){LeadDetailRoute(vm,nav,it.arguments?.getString("id").orEmpty())}
        composable(Routes.LEAD_EDIT,listOf(opt("id"))){LeadEditScreen(vm,nav,it.arguments?.getString("id"))}
        composable(Routes.THREAD){ThreadScreen(vm,nav,it.arguments?.getString("id").orEmpty())}
        composable(Routes.CALL){CallReviewScreen(vm,nav,it.arguments?.getString("id").orEmpty())}
        composable(Routes.TASKS){TasksScreen(vm,nav)}
        composable(Routes.TASK_EDIT,listOf(opt("id"),opt("lead"))){TaskEditScreen(vm,nav,it.arguments?.getString("id"),it.arguments?.getString("lead"))}
        composable(Routes.PIPELINE){PipelineScreen(vm,nav)}
        composable(Routes.WORKFLOWS){WorkflowsScreen(vm,nav)}
        composable(Routes.BOARD){BoardScreen(vm,nav,it.arguments?.getString("id").orEmpty())}
        composable(Routes.ENTRY,listOf(opt("board"),opt("id"))){EntryEditScreen(vm,nav,it.arguments?.getString("board").orEmpty(),it.arguments?.getString("id"))}
        composable(Routes.SYNC){SyncScreen(vm,nav)}
        composable(Routes.CONFLICT){ConflictScreen(vm,nav,it.arguments?.getString("id").orEmpty())}
        composable(Routes.PROFILE){ProfileScreen(vm,nav)}
        composable(Routes.REPORTS){ReportsScreen(vm,nav)}
        composable(Routes.STUDIO){ConfigStudioScreen(vm,nav)}
        composable(Routes.TEAM){TeamScreen(vm,nav)}
        composable(Routes.QUICK_REPLIES){QuickRepliesScreen(vm,nav)}
        composable(Routes.CHANNELS){ChannelsScreen(vm,nav)}
        composable(Routes.BUSINESSES){BusinessesScreen(vm,nav)}
        composable(Routes.NOTICES){NoticesScreen(vm,nav)}
        composable(Routes.HANDOVERS){HandoversScreen(vm,nav)}
        composable(Routes.HANDOVER){HandoverScreen(vm,nav,it.arguments?.getString("id").orEmpty())}
        composable(Routes.AI_VOICE){AiVoiceScreen(vm,nav)}
        composable(Routes.AI_VOICE_CALL){AiVoiceCallScreen(vm,nav,it.arguments?.getString("id").orEmpty())}
    }
}

/** Sync badge wired to the shared state; tapping opens the sync queue. */
@Composable
fun SyncAction(vm:CrmViewModel,nav:NavHostController){
    val state by vm.sync.collectAsStateWithLifecycle()
    val online by vm.online.collectAsStateWithLifecycle()
    val pending by vm.pending.collectAsStateWithLifecycle()
    SyncBadge(state,online,pending.count{it.state.isEmpty()},pending.count{it.state.isNotEmpty()}){nav.navigate(Routes.SYNC){launchSingleTop=true}}
}

/** Standard screen frame: top bar with sync badge, offline banner, optional FAB. */
@Composable
fun ScreenFrame(vm:CrmViewModel,nav:NavHostController,title:String,subtitle:String?=null,back:Boolean=false,
                fab:(@Composable ()->Unit)?=null,actions:@Composable RowScope.()->Unit={},content:@Composable ColumnScope.()->Unit){
    val online by vm.online.collectAsStateWithLifecycle()
    val pending by vm.pending.collectAsStateWithLifecycle()
    val busy by vm.busy.collectAsStateWithLifecycle()
    Scaffold(
        topBar={CrmTopBar(title,subtitle,if(back)({nav.popBackStack()}) else null){actions();SyncAction(vm,nav)}},
        floatingActionButton={fab?.invoke()},
        containerColor=Brand.Bg,
        contentWindowInsets=WindowInsets(0)
    ){p->
        Column(Modifier.padding(p).fillMaxSize()){
            OfflineBanner(online,pending.size)
            val profile by vm.profile.collectAsStateWithLifecycle();var setPassword by remember{mutableStateOf(false)}
            PasswordBanner(com.priority.crm.PasswordReminder.until(profile)){setPassword=true}
            if(setPassword)PasswordDialog(vm){setPassword=false}
            if(busy)LinearProgressIndicator(Modifier.fillMaxWidth(),color=Brand.Green)
            content()
        }
    }
}
