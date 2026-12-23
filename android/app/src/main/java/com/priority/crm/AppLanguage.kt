package com.priority.crm

import android.content.Context
import android.content.res.Configuration
import java.util.Locale

/** App-level UI locale, independent from transcription language. */
object AppLanguage {
    private const val PREF="crm_ui_language"
    private const val KEY="language"
    val supported=listOf("en","kn","hi")
    fun current(ctx:Context)=ctx.getSharedPreferences(PREF,Context.MODE_PRIVATE).getString(KEY,"en")
        ?.takeIf{it in supported}?:"en"
    fun set(ctx:Context,language:String){require(language in supported);ctx.getSharedPreferences(PREF,Context.MODE_PRIVATE).edit().putString(KEY,language).apply()}
    fun wrap(ctx:Context):Context {
        val config=Configuration(ctx.resources.configuration)
        config.setLocale(Locale.forLanguageTag(current(ctx)))
        return ctx.createConfigurationContext(config)
    }
}
