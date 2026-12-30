'use strict'
// ArkWeb is only the overlay. The clock is anchored by AVPlayer callbacks.
// Read the interpolated clock on animation frames without a native round trip.
const movie=(()=>{
 let base=0,stamp=0,rate=1,volume=1,loop=false,playing=false,waiting=false,layout=null
 const mark=t=>{base=Math.max(0,t);stamp=performance.now()}
 const now=()=>Math.min(v.duration||Infinity,base+(playing&&!v.seeking?Math.min(750,performance.now()-stamp)*rate/1000:0))
 const send=(op,n=0)=>native.command(op,n)
 const emit=type=>v.dispatchEvent(new Event(type))
 const anchor=()=>mark(now())
 let seekTimer=0,recovering=false
 function watchSeek(id){
  clearTimeout(seekTimer)
  if(!v.seeking||v.readyState<2)return
  seekTimer=setTimeout(()=>{
   if(!current||session!==id||!v.seeking)return
   if(scrub){watchSeek(id);return}
   // A stalled decoder may still report seekDone after a failed preroll.
   // Replace the session once. Late events are rejected by the session check.
   const at=Math.max(0,Math.min(v.duration-.05,base)),resume=!v.paused&&!document.hidden
   if(recovering){
    notice('画面恢复超时，请重新打开视频')
    return
   }
   clearPreview();resetDan();resetOverlay()
   stripResume=performance.now()+4000
   restoring=true
   current.pos=at
   storePosition(current,at)
   const enhanced=window.sdrExpanded
   load(++session,current.uri,at,resume,true)
   notice(enhanced?'正在关闭画质增强并恢复画面':'正在恢复画面')
  },recovering?6500:2300)
 }
 function attach(el){
  Object.assign(el,{videoWidth:0,videoHeight:0,duration:0,readyState:0,paused:true,ended:false,seeking:false})
  Object.defineProperties(el,{
   currentTime:{get:now,set(t){
    if(!current||!isFinite(t))return
    mark(Math.max(0,Math.min(v.duration,t)));v.ended=false;v.seeking=true
    if(window.dvConverted&&info.scenes?.length){
     lastScene=sceneOffset(base)
     send('seekScene',lastScene)
    }
    send('seek',Math.round(base*1000));emit('seeking');watchSeek(session)
   }},
   playbackRate:{get:()=>rate,set(r){if(rate===r)return;anchor();rate=r;send('rate',rate);emit('ratechange')}},
   loop:{get:()=>loop,set(b){if(loop===b)return;loop=b;send('loop',+b)}},
   volume:{get:()=>volume,set(x){volume=x;send('volume',x)}}
  })
  el.play=()=>{
   if(!current)return
   if(el.ended)el.currentTime=0
   el.paused=false;send('play');syncPlayButton()
  }
  el.pause=()=>{
   if(!current)return
   anchor();playing=false;el.paused=true;send('pause');emit('pause')
  }
 }
 function load(id,path,at,auto,retry=false){
  clearTimeout(seekTimer);recovering=retry
  mark(at);playing=false;waiting=at>0
  Object.assign(v,{videoWidth:0,videoHeight:0,duration:current.duration||0,readyState:0,paused:!auto,ended:false,seeking:waiting})
  window.sdrExpanded=false
  native.open(id,path,Math.round(at*1000),auto)
 }
 function stop(id){
  clearTimeout(seekTimer);recovering=false
  playing=false;waiting=false;v.paused=true;v.readyState=0
  cancelAnimationFrame(frameId);send('stop',id)
 }
 function size(w,h){
  if(w>0&&h>0){v.videoWidth=w;v.videoHeight=h;alignVideo()}
  else if(!v.videoWidth){v.videoWidth=16;v.videoHeight=9}
  layoutVideo()
 }
 window.playerEvent=(id,type,a=0,b=0,c=0)=>{
  if(!current||id!==session)return
  if(type==='error'){
   leave();notice('视频无法打开，请检查文件授权或设备解码支持');return
  }
  if(type==='size'){size(a,b);clearEffects();tick();return}
  if(type==='ready'){
   current.duration=v.duration=a/1000;v.readyState=3
   size(b,c);restoring=false
   apply();progress();updateExpansion();save()
   if(v.seeking)watchSeek(id)
   else recovering=false
   prepareStrip(current,v.duration,id)
   return
  }
  if(type==='time'){
   if(!v.seeking&&!waiting){mark(a/1000);progress()}
   return
  }
  if(type==='seeked'){
   clearTimeout(seekTimer);recovering=false
   waiting=false;mark(a/1000);v.seeking=false
   emit('seeking');emit('seeked');progress();updateExpansion();return
  }
  if(type==='end'){
   mark(a/1000);playing=false;v.paused=true;v.ended=true
   emit('pause');emit('ended');return
  }
  if(type==='playing'||type==='paused'){
   if(!v.seeking)mark(a/1000)
   playing=type==='playing';v.paused=!playing
   emit(playing?'play':'pause')
  }
 }
 return {attach,load,stop,syncVolume(n){volume=n},layout(top){if(top!==layout){layout=top;send('top',+top)}}}
})()
