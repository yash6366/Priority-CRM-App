package com.priority.crm.ui

import android.app.Activity
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Paint
import android.provider.Settings
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.core.view.WindowCompat
import com.priority.crm.R
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.*
import kotlin.random.Random

/** The opening animation runs once for each start of the app, never again after turning the phone or coming back. */
object Opening {
    private var shown=false
    /** False when it was shown already, or when the person switched animations off in Android. */
    fun wanted(ctx:Context):Boolean{
        if(shown)return false
        shown=true
        return Settings.Global.getFloat(ctx.contentResolver,Settings.Global.ANIMATOR_DURATION_SCALE,1f)>0f
    }
    /** Something else was asked for, for example a notice. That opens at once. */
    fun skip(){shown=true}
}

private val Night=Color(0xff050b24)
private val Gold=Color(0xffffb21a)
private val Spark=Color(0xff5b93ff)

/** The logo as points of light. Each one knows where it belongs and where it comes from, in parts of the symbol's width and height. */
private class Lights(val symbol:ImageBitmap,val name:ImageBitmap,val gold:FloatArray,val blue:FloatArray)
private const val FIELDS=6
private fun lights(ctx:Context):Lights{
    // Symbol and name are cut from the logo at half its size. Where they touch, a rest of the neighbour is wiped away.
    val logo=BitmapFactory.decodeResource(ctx.resources,R.drawable.brand_logo,BitmapFactory.Options().apply{inSampleSize=2;inScaled=false})
    fun cut(x:Int,y:Int,w:Int,h:Int,wipe:android.graphics.Rect)=Bitmap.createBitmap(w,h,Bitmap.Config.ARGB_8888).also{android.graphics.Canvas(it).apply{drawBitmap(logo,-x.toFloat(),-y.toFloat(),null);drawRect(wipe,Paint().apply{blendMode()})}}
    val symbol=cut(8,20,446,334,android.graphics.Rect(434,205,446,334));val name=cut(445,150,523,163,android.graphics.Rect(0,0,11,80));logo.recycle()
    val r=Random(7);val gold=ArrayList<Float>();val blue=ArrayList<Float>();val step=8
    // Every eighth pixel is enough: about 900 points, which an ordinary phone moves without stutter.
    for(y in 0 until symbol.height step step)for(x in 0 until symbol.width step step){
        val c=symbol.getPixel(x,y);if((c ushr 24)<140)continue
        val tx=x/symbol.width.toFloat();val ty=y/symbol.height.toFloat()
        // They stream in from the left, where the logo dissolves into dots.
        listOf(tx,ty,-0.55f-r.nextFloat()*0.7f,ty+(r.nextFloat()-0.5f)*1.6f,tx*330f+r.nextFloat()*190f,(r.nextFloat()-0.5f)*0.6f).let{if((c shr 16 and 255)>(c and 255))gold+=it else blue+=it}
    }
    return Lights(symbol.asImageBitmap(),name.asImageBitmap(),gold.toFloatArray(),blue.toFloatArray())
}

private fun Paint.blendMode(){xfermode=android.graphics.PorterDuffXfermode(android.graphics.PorterDuff.Mode.CLEAR)}

private const val LENGTH=1800
/** Covers the app until it is ready. [showApp] is called while the picture is still closed, so that the app is drawn when it opens. */
@Composable
fun OpeningScreen(ready:Boolean,showApp:()->Unit,done:()->Unit){
    val ctx=LocalContext.current;val view=LocalView.current
    val time=remember{Animatable(0f)};val leave=remember{Animatable(0f)};val skip=remember{CompletableDeferred<Unit>()}
    var lights by remember{mutableStateOf<Lights?>(null)}
    val isReady=rememberUpdatedState(ready);val app=rememberUpdatedState(showApp);val end=rememberUpdatedState(done)
    LaunchedEffect(Unit){
        lights=withContext(Dispatchers.Default){runCatching{lights(ctx)}.getOrNull()}
        if(lights!=null){
            val run=launch{time.animateTo(LENGTH.toFloat(),tween(LENGTH,easing=LinearEasing))}
            launch{skip.await();run.cancel();time.snapTo(LENGTH.toFloat())}
            snapshotFlow{time.value}.first{it>=LENGTH}
        }
        // Drawing the app for the first time takes a moment. It happens behind the finished logo, so nothing moves then.
        app.value();withFrameNanos{};withFrameNanos{}
        snapshotFlow{isReady.value}.first{it}
        leave.animateTo(1f,tween(260));end.value()
    }
    // White signs in the status bar while the screen is dark.
    val bright by remember{derivedStateOf{time.value>1050f}}
    DisposableEffect(bright){(ctx as? Activity)?.window?.let{WindowCompat.getInsetsController(it,view).isAppearanceLightStatusBars=bright};onDispose{(ctx as? Activity)?.window?.let{WindowCompat.getInsetsController(it,view).isAppearanceLightStatusBars=true}}}
    val paint=remember{Paint(Paint.ANTI_ALIAS_FLAG).apply{style=Paint.Style.STROKE;strokeCap=Paint.Cap.ROUND}}
    val room=remember(lights){(maxOf(lights?.gold?.size?:0,lights?.blue?.size?:0)/FIELDS).let{FloatArray(it*4) to FloatArray(it*2)}}
    Canvas(Modifier.fillMaxSize().graphicsLayer{alpha=1f-leave.value;val s=1f+leave.value*0.08f;scaleX=s;scaleY=s}.testTag("opening")
        .semantics{contentDescription="Priority CRM is opening"}.pointerInput(Unit){detectTapGestures{skip.complete(Unit)}}){
        val l=lights;if(l==null)drawRect(Night) else picture(l,time.value,paint,room)
    }
}

private fun part(t:Float,from:Float,to:Float)=((t-from)/(to-from)).coerceIn(0f,1f)
private fun out(p:Float)=1f-(1f-p).pow(4)
private fun soft(p:Float)=p*p*(3f-2f*p)

private fun DrawScope.picture(l:Lights,t:Float,paint:Paint,room:Pair<FloatArray,FloatArray>){
    val s=min(size.width,size.height)*0.74f;val box=Size(s,s*l.symbol.height/l.symbol.width);val at=Offset((size.width-s)/2f,size.height*0.40f-box.height/2f)
    val middle=at+Offset(s*0.568f,box.height*0.5f);val ring=s*0.354f
    val wave=soft(part(t,880f,1330f));val scan=soft(part(t,800f,1180f))
    drawRect(Night)
    if(wave<1f){
        drawCircle(Brush.radialGradient(listOf(Color(0xff14317f).copy(alpha=0.55f*out(part(t,0f,500f))),Color.Transparent),middle,s*1.05f),s*1.05f,middle)
        instruments(middle,s,t)
    }
    // The wave of light that turns night into the app's own background.
    if(wave>0f){
        val r=wave*hypot(size.width,size.height);drawCircle(Brand.Bg,r,middle)
        if(wave<1f){drawCircle(Gold.copy(alpha=0.9f*(1f-wave)),r,middle,style=Stroke(s*0.012f));drawCircle(Spark.copy(alpha=0.5f*(1f-wave)),r*1.05f,middle,style=Stroke(s*0.004f))}
    }
    if(scan<1f){
        swarm(l.gold,Gold,at,box,t,scan,paint,room);swarm(l.blue,Spark,at,box,t,scan,paint,room)
        // A point of light draws the golden ring of the logo.
        val drawn=soft(part(t,60f,820f));val fade=1f-part(t,900f,1150f)
        if(drawn>0f&&fade>0f){
            val sweep=-252f*drawn;val round=Size(ring*2,ring*2);val corner=middle-Offset(ring,ring)
            drawArc(Gold.copy(alpha=0.25f*fade),-58f,sweep,false,corner,round,style=Stroke(s*0.035f,cap=StrokeCap.Round))
            drawArc(Gold.copy(alpha=fade),-58f,sweep,false,corner,round,style=Stroke(s*0.009f,cap=StrokeCap.Round))
            val a=(-58f+sweep)*PI.toFloat()/180f;val head=middle+Offset(cos(a),sin(a))*ring
            drawCircle(Brush.radialGradient(listOf(Color.White.copy(alpha=fade),Gold.copy(alpha=0.6f*fade),Color.Transparent),head,s*0.075f),s*0.075f,head)
        }
    }
    // Behind the scan line the points become the real logo.
    if(scan>0f){
        val x=at.x+s*scan;val pulse=1f+0.035f*sin(PI.toFloat()*part(t,1150f,1450f))
        scale(pulse,middle){clipRect(right=if(scan<1f)x else size.width){shining(l.symbol,at,box,part(t,1420f,1780f))}}
        if(scan<1f){
            val glow=s*0.13f
            drawRect(Brush.horizontalGradient(listOf(Color.Transparent,Spark.copy(alpha=0.45f)),x-glow,x),Offset(x-glow,at.y),Size(glow,box.height))
            drawLine(Brush.verticalGradient(listOf(Color.Transparent,Color.White,Gold,Color.White,Color.Transparent),at.y,at.y+box.height),Offset(x,at.y),Offset(x,at.y+box.height),s*0.008f)
        }
    }
    // The name, cut from the full logo.
    val name=out(part(t,1130f,1560f))
    if(name>0f){
        val w=s*0.94f;val h=w*l.name.height/l.name.width;val to=Offset((size.width-w)/2f,at.y+box.height+s*(0.09f+(1f-name)*0.05f))
        clipRect(right=to.x+w*name){shining(l.name,to,Size(w,h),part(t,1480f,1800f),name)}
    }
}

/** Fine turning marks around the logo, like an instrument that is locking on. */
private fun DrawScope.instruments(c:Offset,s:Float,t:Float){
    val a=out(part(t,0f,420f))*(1f-part(t,860f,1120f));if(a<=0f)return
    fun arcs(r:Float,start:Float,sweep:Float,n:Int,alpha:Float,w:Float){for(i in 0 until n)drawArc(Spark.copy(alpha=alpha*a),start+i*360f/n,sweep,false,c-Offset(r,r),Size(r*2,r*2),style=Stroke(w,cap=StrokeCap.Round))}
    val lock=(1f-out(part(t,0f,900f)))
    arcs(s*(0.50f+0.22f*lock),t*0.09f,58f,3,0.55f,s*0.005f);arcs(s*(0.56f+0.34f*lock),-t*0.06f,16f,8,0.4f,s*0.004f)
    for(i in 0 until 60){val g=i*6f*PI.toFloat()/180f;val d=Offset(cos(g),sin(g));val r=s*(0.62f+0.4f*lock);drawLine(Spark.copy(alpha=(if(i%5==0)0.5f else 0.2f)*a),c+d*r,c+d*(r+s*(if(i%5==0)0.028f else 0.014f)),s*0.003f)}
}

/** All points of one colour together: a streak while they fly, a dot when they have arrived. */
private fun DrawScope.swarm(p:FloatArray,color:Color,at:Offset,box:Size,t:Float,scan:Float,paint:Paint,room:Pair<FloatArray,FloatArray>){
    val (line,dot)=room;var n=0;var d=0;var i=0
    while(i<p.size){
        val q=(t-p[i+4])/560f
        if(q>0f&&p[i]>scan){
            if(q>=0.86f){dot[d]=at.x+box.width*p[i];dot[d+1]=at.y+box.height*p[i+1];d+=2}
            else{
                val now=out(q);val before=out(max(0f,q-0.09f))
                fun x(k:Float)=at.x+box.width*(p[i+2]+(p[i]-p[i+2])*k)
                fun y(k:Float)=at.y+box.height*(p[i+3]+(p[i+1]-p[i+3])*k+p[i+5]*sin(PI.toFloat()*k))
                line[n]=x(before);line[n+1]=y(before);line[n+2]=x(now)+1f;line[n+3]=y(now);n+=4
            }
        }
        i+=FIELDS
    }
    drawIntoCanvas{c->
        paint.color=color.toArgb()
        if(n>0){paint.strokeCap=Paint.Cap.BUTT;paint.strokeWidth=box.width*0.006f;c.nativeCanvas.drawLines(line,0,n,paint)}
        if(d>0){paint.strokeCap=Paint.Cap.ROUND;paint.strokeWidth=box.width*0.0125f;c.nativeCanvas.drawPoints(dot,0,d,paint)}
    }
}

/** A picture with a band of light passing over it. The band only touches the picture, not what is around it. */
private fun DrawScope.shining(img:ImageBitmap,to:Offset,box:Size,shine:Float,alpha:Float=1f){
    fun draw()=drawImage(img,IntOffset.Zero,IntSize(img.width,img.height),IntOffset(to.x.roundToInt(),to.y.roundToInt()),IntSize(box.width.roundToInt(),box.height.roundToInt()),alpha,filterQuality=FilterQuality.High)
    if(shine<=0f||shine>=1f){draw();return}
    drawIntoCanvas{it.saveLayer(Rect(to,box),androidx.compose.ui.graphics.Paint())}
    draw()
    val w=box.width*0.35f;val x=to.x-w+(box.width+2*w)*shine
    drawRect(Brush.linearGradient(listOf(Color.Transparent,Color.White.copy(alpha=0.85f),Color.Transparent),Offset(x-w/2,to.y),Offset(x+w/2,to.y+w*0.35f)),to,box,blendMode=BlendMode.SrcAtop)
    drawIntoCanvas{it.restore()}
}
