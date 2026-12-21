package com.priority.crm

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.telecom.Call
import android.telecom.CallScreeningService
import androidx.annotation.RequiresApi
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first

// Internal build only. Never blocks or silences calls, never transmits a number.
@RequiresApi(29)
class CallerIdentification:CallScreeningService(){
    private val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main.immediate)
    override fun onScreenCall(details:Call.Details){
        if(details.callDirection!=Call.Details.DIRECTION_INCOMING)return
        // Never delay ringing for a CRM lookup.
        respondToCall(details,CallResponse.Builder().setDisallowCall(false).setRejectCall(false).setSilenceCall(false).setSkipCallLog(false).setSkipNotification(false).build())
        scope.launch {
            val number=details.handle?.schemeSpecificPart.orEmpty()
            val match=try{
                withTimeoutOrNull(500){
                    withContext(Dispatchers.IO){
                        if(!BuildConfig.CALL_LOG_ENABLED || !getSharedPreferences("crm_caller_id",MODE_PRIVATE).getBoolean("enabled",false))return@withContext null
                        val s=Vault(this@CallerIdentification).load()?:return@withContext null
                        if(s.expiry<=System.currentTimeMillis())return@withContext null
                        CrmDatabase.get(this@CallerIdentification).dao().observe().first().asSequence().filter{it.kind=="lead"}.map{Sync.record(it)}
                            .firstOrNull{!it.optBoolean("archived") && Rules.matchIndian(number,it.optString("phone"))}?.optString("name")
                    }
                }
            }catch(_:Exception){null}
            if(!match.isNullOrBlank()&&Reminders.permitted(this@CallerIdentification)){
                val nm=getSystemService(NotificationManager::class.java)
                nm.createNotificationChannel(NotificationChannel("crm_caller","CRM caller identification",NotificationManager.IMPORTANCE_DEFAULT))
                val pi=PendingIntent.getActivity(this@CallerIdentification,1002,Intent(this@CallerIdentification,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
                val publicNotice=Notification.Builder(this@CallerIdentification,"crm_caller").setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("Known CRM caller").setContentText("Unlock to view customer.").build()
                nm.notify(1002,Notification.Builder(this@CallerIdentification,"crm_caller").setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("Known CRM caller").setContentText(match).setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(publicNotice).setContentIntent(pi).setAutoCancel(true).build())
            }
        }
    }
    override fun onDestroy(){scope.cancel();super.onDestroy()}
}
