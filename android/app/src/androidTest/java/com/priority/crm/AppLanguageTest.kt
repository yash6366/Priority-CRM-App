package com.priority.crm

import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class AppLanguageTest {
    @Test fun selectedUiLanguagePersistsAndWrapsApplicationContext(){
        val ctx=ApplicationProvider.getApplicationContext<android.content.Context>()
        val before=AppLanguage.current(ctx)
        try{
            AppLanguage.set(ctx,"kn")
            assertEquals("kn",AppLanguage.current(ctx))
            assertEquals("kn",AppLanguage.wrap(ctx).resources.configuration.locales[0].language)
        }finally{AppLanguage.set(ctx,before)}
    }
}
