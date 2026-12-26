package com.priority.crm.ui

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.priority.crm.R

/** Design tokens shared with the web app (app/styles/globals.css). */
object Brand {
    val Green=Color(0xff058268)
    val GreenDark=Color(0xff123b35)
    val Ink=Color(0xff17222c)
    val Sub=Color(0xff647283)
    val Line=Color(0xffe3e8ed)
    val Bg=Color(0xfff3f6f7)
    val Pale=Color(0xffe7f7f1)
    val Hover=Color(0xfff4f8f8)
    val Danger=Color(0xffba4242)
    val DangerBg=Color(0xfffff1ef)
    val Warn=Color(0xffb36910)
    val WarnBg=Color(0xfffff2d9)
    val Blue=Color(0xff2e5fb9)
    val BlueBg=Color(0xffe7f0ff)
    val Purple=Color(0xff7754be)
    val PurpleBg=Color(0xfff0eaff)
    val Slate=Color(0xff506274)
    val SlateBg=Color(0xffeaf0f5)
    val Chip=Color(0xfff0f3f5)
    val Good=Color(0xff078169) to Color(0xffe1f5eb)
    /** Colours of a stage by its tone, see Pipeline.tone. */
    fun stage(tone:Int):Pair<Color,Color> = when(tone){
        0->Blue to BlueBg; 1->Slate to SlateBg; 2->Purple to PurpleBg; 3->Warn to WarnBg; 4->Good; 5->Danger to DangerBg
        else->Slate to Chip
    }
    /** A person always has the same colour, so a name is found faster in a list. */
    fun person(name:String):Pair<Color,Color> = PEOPLE[(name.trim().lowercase().hashCode() and 0x7fffffff)%PEOPLE.size]
    private val PEOPLE=listOf(GreenDark to Color(0xffd3efe5),Blue to Color(0xffdce8fd),Purple to Color(0xffe8dffc),Color(0xff9a4f0b) to Color(0xffffe6c7),Color(0xffa33a5d) to Color(0xfffbdde6),Color(0xff0f6a7d) to Color(0xffd2eef4))
    fun channel(c:String):Color = when(c){"WhatsApp"->Color(0xff1fa855);"Instagram"->Color(0xffc13584);"Facebook"->Color(0xff1877f2);else->Sub}
}

// One file holds every weight, so each has to be asked for. Without it, headings look like ordinary text.
@OptIn(androidx.compose.ui.text.ExperimentalTextApi::class)
private val Inter=FontFamily(listOf(FontWeight.Normal,FontWeight.Medium,FontWeight.SemiBold,FontWeight.Bold).map{w->
    Font(R.font.inter,w,variationSettings=androidx.compose.ui.text.font.FontVariation.Settings(androidx.compose.ui.text.font.FontVariation.weight(w.weight)))})

private fun crmType():Typography {
    val t=Typography()
    fun TextStyle.i(size:Int?=null,w:FontWeight?=null)=copy(fontFamily=Inter,letterSpacing=(-0.2).sp,fontSize=size?.sp?:fontSize,fontWeight=w?:fontWeight)
    return t.copy(
        displaySmall=t.displaySmall.i(30,FontWeight.Bold),
        headlineLarge=t.headlineLarge.i(28,FontWeight.Bold),headlineMedium=t.headlineMedium.i(24,FontWeight.SemiBold),headlineSmall=t.headlineSmall.i(21,FontWeight.SemiBold),
        titleLarge=t.titleLarge.i(19,FontWeight.SemiBold),titleMedium=t.titleMedium.i(16,FontWeight.SemiBold),titleSmall=t.titleSmall.i(14,FontWeight.SemiBold),
        bodyLarge=t.bodyLarge.i(16),bodyMedium=t.bodyMedium.i(14),bodySmall=t.bodySmall.i(12),
        labelLarge=t.labelLarge.i(14,FontWeight.Medium),labelMedium=t.labelMedium.i(12,FontWeight.Medium),labelSmall=t.labelSmall.i(11,FontWeight.Medium))
}

@Composable
fun CrmTheme(accent:Color?=null,content:@Composable ()->Unit){
    val primary=accent?:Brand.Green
    MaterialTheme(
        colorScheme=lightColorScheme(
            primary=primary,onPrimary=Color.White,primaryContainer=Brand.Pale,onPrimaryContainer=Brand.GreenDark,
            secondary=Brand.GreenDark,onSecondary=Color.White,secondaryContainer=Brand.Pale,onSecondaryContainer=Brand.GreenDark,
            background=Brand.Bg,onBackground=Brand.Ink,surface=Color.White,onSurface=Brand.Ink,surfaceVariant=Brand.Chip,onSurfaceVariant=Brand.Sub,
            surfaceContainer=Color.White,surfaceContainerLow=Color.White,surfaceContainerHigh=Color.White,surfaceContainerLowest=Color.White,
            outline=Brand.Line,outlineVariant=Brand.Line,error=Brand.Danger,errorContainer=Brand.DangerBg),
        shapes=Shapes(extraSmall=RoundedCornerShape(6.dp),small=RoundedCornerShape(9.dp),medium=RoundedCornerShape(18.dp),large=RoundedCornerShape(24.dp)),
        typography=crmType(),
        content=content)
}
