package com.priority.crm

data class DueTask(val id:String,val owner:String,val due:Long,val done:Boolean)
object ReminderRules {
    /** [identity] is the member id in the open business; it differs from one business to the next. */
    fun assigned(task:DueTask,identity:String,isOwner:Boolean)= task.owner==identity || (task.owner=="me" && isOwner)
    fun due(tasks:List<DueTask>,identity:String,isOwner:Boolean,now:Long)=tasks.filter{
        !it.done && it.due>0 && it.due<=now && assigned(it,identity,isOwner)
    }.distinctBy{it.id}
}
