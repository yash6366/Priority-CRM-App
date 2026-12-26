package com.priority.crm

import android.os.Bundle
import android.content.Context
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import com.priority.crm.ui.CrmApp

class MainActivity:ComponentActivity() {
    private val vm:CrmViewModel by viewModels()
    override fun attachBaseContext(newBase:Context){super.attachBaseContext(AppLanguage.wrap(newBase))}
    override fun onCreate(savedInstanceState:Bundle?){
        super.onCreate(savedInstanceState)
        cacheDir.listFiles()?.filter{(it.name.startsWith("review-")&&it.name.endsWith(".audio"))||it.name.startsWith("upload-")}?.forEach{it.delete()}
        // Customer data on screen: block screenshots and the recents thumbnail. QA builds can lift this with -PcrmAllowScreenshots=true.
        if(!BuildConfig.ALLOW_SCREENSHOTS)window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        enableEdgeToEdge()
        if(savedInstanceState==null)openFrom(intent)
        // Somebody who taps a notice or shares a recording wants that, not a show.
        if(vm.shared.value!=null||vm.openVoice.value||vm.openNotices.value)com.priority.crm.ui.Opening.skip()
        setContent{CrmApp(vm)}
        // The dark colour is only for the start. Behind the app it would show at every keyboard and turn.
        window.decorView.post{window.setBackgroundDrawable(android.graphics.drawable.ColorDrawable(0xfff3f6f7.toInt()))}
    }
    override fun onNewIntent(intent:android.content.Intent){super.onNewIntent(intent);openFrom(intent)}
    /** Only chooses a screen; what it shows still depends on the signed-in employee. */
    private fun openFrom(intent:android.content.Intent?){
        if(intent?.action==android.content.Intent.ACTION_SEND&&intent.type?.startsWith("audio/")==true){
            @Suppress("DEPRECATION") val file=intent.getParcelableExtra<android.net.Uri>(android.content.Intent.EXTRA_STREAM)
            // Only what another app hands over. A file address could point into this app's own private storage.
            if(file?.scheme=="content"&&file.authority?.startsWith(packageName)!=true)vm.shared.value=file
        }
        if(intent?.getBooleanExtra(AiVoice.EXTRA,false)==true)vm.openVoice.value=true
        if(intent?.getBooleanExtra(Reminders.EXTRA_NOTICES,false)==true)vm.openNotices.value=true
    }
    override fun onStart(){super.onStart();vm.onForeground()}
    override fun onStop(){Playback.stop();super.onStop()}
}
