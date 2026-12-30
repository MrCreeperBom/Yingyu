'use strict'
let engine=null,renderRows=null,renderStart=0,renderEnd=0,renderCount=-1,assFailed=null
const loadedFaces=[],faceWeights=new Map()
let faceRevision=0
function clearEffects(){
 engine?.destroy();engine=null;renderRows=null;renderCount=-1
 $('effects').replaceChildren()
}
function resetFaces(){
 releaseRaster();movieFonts.length=0;assBroken=false
 faceWeights.clear();faceRevision++
 clearEffects()
 while(loadedFaces.length)document.fonts.delete(loadedFaces.pop())
}
function syncDockFrame(){
 stage.dataset.dock=opt.dockBackground
 stage.classList.toggle('dockFrame',opt.dockBackground!=='off')
}
function positionRow(id,visible){
 const input=$(id)
 if(input)input.parentElement.hidden=!visible
}
function sideOptions(id,visible,top,bottom,choice){
 const group=$(id)
 if(!group)return
 group.hidden=!visible
 for(const b of group.querySelectorAll('button')){
  const side=b.dataset.side
  b.hidden=side==='top'?!top:side==='bottom'?!bottom:false
  b.classList.toggle('active',side===choice)
 }
}
function updateLowerBand(h,y){
 const H=innerHeight,base=(H-h)/2
 const top=Math.max(0,Math.floor((H-h*zoom)/2+y))
 const bottom=Math.max(0,Math.floor((H-h*zoom)/2-y))
 const bar=($('dock').offsetHeight||104)+(parseFloat(getComputedStyle($('dock')).bottom)||0)+6
 const line=Math.ceil(opt.font*1.26)+6
 const canTop=top>=line,canBottom=bottom>=line
 const side=canTop&&(!canBottom||opt.cueSide==='top')?'top':canBottom?'bottom':null
 const inBand=!!(opt.blackBand&&side)
 const onTop=side==='top'
 const room=onTop?top:bottom
 const center=(onTop?0:H-bottom)+line/2+(room-line)*opt.cueY/100
 const floor=inBand?H-center:bottom+8
 const shown=inBand&&!onTop?Math.max(floor,bar+line/2):inBand?floor:Math.max(bar,floor)
 stage.classList.toggle('lowerCaption',inBand)
 stage.dataset.cue=opt.cueBackground
 const fitsTop=top>=opt.size+8,fitsBottom=bottom>=opt.size+8
 const available=fitsTop||fitsBottom
 const avoid=inBand&&opt.captions&&subs.length
 const autoTop=fitsTop&&(!fitsBottom||(avoid?!onTop:top>=bottom))
 const manual=opt.danSide==='top'&&fitsTop||opt.danSide==='bottom'&&fitsBottom
 const danTop=manual?opt.danSide==='top':autoTop
 const enabled=!!(available&&opt.danBelow&&opt.show)
 stage.classList.toggle('danBelow',enabled)
 let start=danTop?0:H-bottom,end=danTop?top:H
 // Prefer an unoccupied lane. Keep a full line if only one lane fits.
 if(enabled&&avoid&&danTop===onTop){
  const above=center-line/2,below=center+line/2
  if(above-start>=end-below&&above-start>=opt.size+8)end=above
  else if(end-below>=opt.size+8)start=below
 }
 const px=(key,n)=>stage.style.setProperty('--'+key,n+'px')
 px('band-start',start);px('band-height',Math.max(0,end-start-2))
 px('viewport-top',top);px('viewport-height',Math.max(0,H-top-bottom))
 px('sample-size',opt.font)
 px('gap',base);px('top',base);px('picture',h)
 px('shown',shown);px('hidden',floor)
 syncDockFrame()
 positionRow('frameX',innerWidth-h*zoom*v.videoWidth/v.videoHeight>1)
 positionRow('frameY',H-h*zoom>1)
 positionRow('blackBand',!!side)
 positionRow('cueY',inBand)
 sideOptions('cueSide',inBand,canTop,canBottom,side)
 positionRow('danBelow',available)
 sideOptions('danSide',available&&opt.danBelow,fitsTop,fitsBottom,manual?opt.danSide:'auto')
}
function layoutVideo(){
 if(v.videoWidth&&v.videoHeight)transformFrame()
}
// Match paired ASS vector rectangles and lyric layers by cue time and style.
const lyricBounds=new Map()
function assSource(header,rows,centered=new Set()){
 lyricBounds.clear()
 for(const r of rows){
  const style=r.event?.split(',',4)[3]
  if(!style||!partName(style)||! /\\p1\b/.test(r.event))continue
  const coords=r.s.match(/-?\d+(?:\.\d+)?/g)?.map(Number)
  if(coords?.length!==8)continue
  const xs=coords.filter((_,i)=>i%2===0),ys=coords.filter((_,i)=>i%2)
  if(new Set(xs).size===2&&new Set(ys).size===2)
   lyricBounds.set(style+':'+Math.round(r.a*100),Math.max(...xs)-Math.min(...xs))
 }
 let h=header.split(/^\[Events\]/im)[0].trim()
 let alignment=-1
 for(const line of h.split(/\r?\n/)){
  if(/^Format:/i.test(line))alignment=line.slice(7).split(',').findIndex(k=>k.trim().toLowerCase()==='alignment')
  if(alignment<0||!/^Style:/i.test(line))continue
  const fields=line.slice(6).split(',')
  if(+fields[alignment]===5&&/\[V4\+ Styles\]/i.test(h))centered.add(fields[0].trim())
 }
 return h+'\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n'+rows.map(r=>{
  const e=r.event
  if(!e||/\\(?:pos|move|org|clip|p[1-9]|t\()/.test(e))return e
  if(centered.has(e.split(',',4)[3]?.trim())&&!/\\(?:an\d|a\d)/.test(e))
   return e.replace(/^((?:[^,]*,){9})/,'$1{\\an8}')
  return e.replace(/\\an5\b/g,'\\an8')
 }).filter(Boolean).join('\n')
}
function effectTick(t){
 if(paintRaster(t))return true
 const head=subs.header
 if(!head||!opt.styled||!v.videoWidth||assFailed===subs){
  if(engine)clearEffects()
  return false
 }
 if(renderRows!==subs||t<renderStart||t>renderEnd||renderCount!==subs.length){
  const active=subs.filter(r=>r.event&&r.a<t+45&&r.b>=t-6)
  const signature=active.map(r=>r.event).join('\n')
  if(renderRows!==subs||engine?.signature!==signature){
   clearEffects()
   try{
    engine=new ASS(assSource(head,active),v,{container:$('effects')})
    engine.signature=signature
    engine.delay=opt.delay
   }catch{
    assFailed=subs;clearEffects();notice('样式读取失败，已切换到普通字幕');return false
   }
  }
  renderRows=subs;renderCount=subs.length;renderStart=t-4;renderEnd=t+35
 }
 if(engine.delay!==opt.delay)engine.delay=opt.delay
 return true
}
// Read family names from OpenType name records. Register only in this document.
async function installFace(buf,id){
 if(id!==inspection)return
 movieFonts.push(buf)
 try{
  const view=new DataView(buf.buffer,buf.byteOffset,buf.byteLength)
  let base=num(buf,0)===0x74746366?num(buf,12):0
  const names=new Set()
  let weight=400
  for(let j=0;j<view.getUint16(base+4);j++){
   const table=base+12+16*j
   if(num(buf,table)===0x4f532f32){
     const w=view.getUint16(num(buf,table+8)+4)
     if(w>=100&&w<=1000)weight=w
    }
    if(num(buf,table)!==0x6e616d65)continue
   const pos=num(buf,table+8),strings=pos+view.getUint16(pos+4)
   for(let n=0;n<view.getUint16(pos+2);n++){
    const r=pos+6+n*12,kind=view.getUint16(r+6)
    if(![1,4,6,16].includes(kind)||view.getUint16(r)===1)continue
    const off=strings+view.getUint16(r+10)
    const name=new TextDecoder('utf-16be').decode(buf.subarray(off,off+view.getUint16(r+8))).trim()
    if(name&&name.length<120)names.add(name)
   }
  }
  for(const name of [...names].slice(0,6)){
   if(id!==inspection)return
   faceWeights.set(name,weight);faceRevision++
   const face=await new FontFace(JSON.stringify(name),buf.slice().buffer,{weight:String(weight)}).load()
   if(id!==inspection)return
   document.fonts.add(face);loadedFaces.push(face)
  }
  if(id===inspection&&!inspecting){clearEffects();tick()}
 }catch{}
}
