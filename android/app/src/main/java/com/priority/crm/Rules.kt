package com.priority.crm
import java.net.URI
object Rules {
    /** The server asks for the same. */
    const val PASSWORD_MIN=10
    fun newPassword(first:String,again:String):String?=when{first.trim().length<PASSWORD_MIN->"Use at least $PASSWORD_MIN characters";first.length>160->"Use at most 160 characters";again.isNotEmpty()&&first!=again->"The two passwords are not the same";else->null}
    const val MAX_AUDIO_BYTES = 20_000_000L
    /** Vercel and the CRM accept at most 4 MB in one request; larger recordings go in parts. */
    const val PART_BYTES = 3_500_000
    val AUDIO=setOf("wav","mp3","mpeg","m4a","mp4","ogg","flac","webm","amr","3gp","aac")
    fun origin(raw: String): String {
        val u=URI(raw.trim())
        require(u.scheme=="https" && u.host!=null && u.userInfo==null && (u.path.isEmpty() || u.path=="/") && u.query==null && u.fragment==null) { "Use your CRM HTTPS address, without a path." }
        return "https://"+u.rawAuthority
    }
    fun phone(raw: String): String {
        require(raw.matches(Regex("[+0-9(). -]{7,30}"))) { "Enter a valid number" }
        val digits=raw.filter(Char::isDigit)
        require(digits.matches(Regex("[0-9]{8,15}"))) { "Enter a valid number" }
        return if(raw.trim().startsWith("+")) "+$digits" else digits
    }
    fun matchIndian(a: String,b: String): Boolean = try {
        fun normalize(s:String):String {
            val d=phone(s).removePrefix("+")
            return when { d.length==12 && d.startsWith("91")->d.drop(2); d.length==11 && d.startsWith("0")->d.drop(1); else->d }
        }
        normalize(a)==normalize(b)
    } catch (_: Exception) { false }
    fun audioExtension(name:String):String {
        val ext=name.substringAfterLast('.', "").lowercase()
        require(ext in AUDIO) {"Unsupported audio format"}
        return ext
    }
}
