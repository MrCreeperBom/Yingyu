'use strict'
// Rasterize the actual attachment outlines with FreeType and libass, off the UI thread.
let assWorker=null,assBroken=false
const movieFonts=[]
function releaseRaster(){
 if(!assWorker)return
 assWorker.worker.terminate()
 URL.revokeObjectURL(assWorker.url)
 clearTimeout(assWorker.timer)
 $('dialogBackdrop').hidden=true
 assWorker.canvas.remove()
 assWorker=null
}
function rasterFail(state,message){
 if(assWorker!==state)return
 console.error('ASS worker: '+message)
 assBroken=true;releaseRaster();tick()
}
function startRaster(t){
 const width=Math.min(3840,Math.round(Math.min(innerWidth,innerHeight*v.videoWidth/v.videoHeight)*devicePixelRatio))
 const height=Math.round(width*v.videoHeight/v.videoWidth)
 if(width<1||height<1||height>4096)return
 const url=URL.createObjectURL(new Blob([assWorkerSource],{type:'text/javascript'}))
 let worker
 try{worker=new Worker(url)}catch(e){URL.revokeObjectURL(url);throw e}
 const canvas=document.createElement('canvas')
 canvas.className='raster'
 canvas.width=width;canvas.height=height
 const ctx=canvas.getContext('2d')
 const state=assWorker={centered:new Set(),worker,url,canvas,rows:subs,count:subs.length,fonts:movieFonts.length,ready:false,sent:-1,ctx}
 state.timer=setTimeout(()=>rasterFail(state,'timeout'),7000)
 worker.onerror=e=>rasterFail(state,e.message)
 worker.onmessage=({data})=>{
  if(assWorker!==state)return
  if(data.target==='canvas'&&data.op==='renderCanvas'){
   if(!state.ready){
    clearTimeout(state.timer);state.ready=true
    clearEffects();$('effects').append(canvas)
   }
   // Clear only the previous glyph tiles, including signs that ended this frame.
   for(const tile of state.dirty||[])ctx.clearRect(tile.x,tile.y,tile.w,tile.h)
   state.dirty=data.canvases.map(({x,y,w,h})=>({x,y,w,h}))
   for(const im of data.canvases)if(im.w&&im.h)
    ctx.putImageData(new ImageData(new Uint8ClampedArray(im.buffer),im.w,im.h),im.x,im.y)
   const backdrop=$('dialogBackdrop')
   const images=data.canvases.filter(im=>im.w&&im.h)
   state.hasImage=images.length>0
   const dialogue=state.renderDialog&&state.hasImage
   backdrop.hidden=!dialogue
   if(state.hasImage){
    const left=Math.min(...images.map(im=>im.x)),right=Math.max(...images.map(im=>im.x+im.w))
    const top=Math.min(...images.map(im=>im.y)),bottom=Math.max(...images.map(im=>im.y+im.h))
    canvas.style.setProperty('--tail',((height-bottom)/height*100)+'%')
    const scale=Math.min(innerWidth/width,innerHeight/height)
    canvas.style.setProperty('--inkHalf',((bottom-top)/height*50)+'%')
    backdrop.style.width=(right-left)*scale+8+'px'
    backdrop.style.height=(bottom-top)*scale+2+'px'
    backdrop.style.left=(innerWidth/2+((left+right-width)/2)*scale)+'px'
   }
   canvas.classList.toggle('dialog',dialogue)
  }
  if(data.target==='painted'){
   state.pending=false
   if(state.next!==undefined){
    const next=state.next;state.next=undefined
    sendFrame(state,next.ms,next.dialog)
   }
  }
  if(data.target==='failed')rasterFail(state,data.reason)
 }
 worker.postMessage({target:'worker-init',preMain:true,width,height,renderMode:'wasm-blend',
  subContent:assSource(subs.header,subs,state.centered),fonts:movieFonts.map((_,i)=>String(i)),fallbackFont:'0',
  initialTime:t,fontData:movieFonts,libassMemoryLimit:32,libassGlyphLimit:2048,targetFps:60})
}
function sendFrame(s,ms,dialog){
 if(s.pending){s.next={ms,dialog};return}
 s.renderDialog=dialog
 s.pending=true
 s.worker.postMessage({target:'video',currentTime:ms/1000})
}
function paintRaster(t){
 if(assBroken||!movieFonts.length||!subs.header||!opt.styled||!v.videoWidth||inspecting||!subs.length){
  releaseRaster();return false
 }
 if(assWorker&&(assWorker.rows!==subs||assWorker.count!==subs.length||assWorker.fonts!==movieFonts.length))releaseRaster()
 if(!assWorker){
  try{startRaster(t)}catch(e){assBroken=true;console.error('ASS start '+e)}
 }
 const s=assWorker
 if(!s)return false
 const ms=Math.round(t*1000)
 const band=stage.classList.contains('lowerCaption')
 if(s.ready&&band===s.band&&ms>=s.sent&&ms<s.until)return true
 if(s.sent!==ms||s.band!==band){
  s.band=band
  // Keep static cues until the next start/end. Backward seeks invalidate the interval.
  const now=ms/1000,next=lower(subs,now+.000001,'a')
  s.until=next<subs.length?Math.round(subs[next].a*1000):Infinity
  for(let i=next-1;i>=0&&subs[i].max>now;i--){
   const cue=subs[i]
   if(cue.b<=now)continue
   s.until=Math.min(s.until,Math.round(cue.b*1000))
   if(/\\(?:t\s*\(|move|fad|k)|,\s*(?:scroll|banner)/i.test(cue.event)){
    s.until=Math.min(s.until,ms+(v.paused?1:Math.max(1,Math.floor(15*v.playbackRate))))
   }
  }
  s.sent=ms
  let dialog=false
  for(let i=next-1;i>=0&&subs[i].max>now;i--){
   const r=subs[i]
   if(r.b<=now)continue
   const style=r.event?.split(',',4)[3]||''
   const ordinary=/^(default|text|dialog|正文|对白|普通)(?:$|\b|[-_ ])/i.test(style)
   const alternate=stage.classList.contains('lowerCaption')&&!partName(style)&&!/(?:lyric|kara|sign|歌词|特效|标题|注释)/i.test(style)
   if(s.centered.has(style.trim())||!(ordinary||alternate)||/UP|TOP|上方/i.test(style)||/\\(?:pos|move|an[13456789]|p[1-9]|clip|org)\b/.test(r.event)){dialog=false;break}
   dialog=true
  }
  // Apply the placement only when the matching bitmap arrives.
  sendFrame(s,ms,dialog)
 }
 return s.ready
}
addEventListener('resize',()=>{if(assWorker){releaseRaster();tick()}})

