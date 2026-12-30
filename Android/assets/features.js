'use strict'
// Container time values are in nanoseconds. Prefer chapter boundaries to lyric timings.
function readChapters(data){
 const result=[]
 function atoms(d,depth){
  if(depth>8)return
  for(const a of fields(d,0xb6)){
   if(field(a,0x98)[0]!==0&&field(a,0x91).length){
    const name=fields(a,0x80).map(t=>decode(field(t,0x85))).join(' ')
    result.push({a:integer(field(a,0x91))/1e9,b:integer(field(a,0x92))/1e9,name})
    atoms(a,depth+1)
   }
  }
 }
 const editions=fields(data,0x45b9)
 atoms(editions.find(e=>integer(field(e,0x45db)))||editions[0]||data,0)
 return result.sort((a,b)=>a.a-b.a)
}
function partName(s){
 return /(?:^|[^a-z])(?:op(?:ening)?|intro)\d*(?![a-z])|片头|片頭|オープニング/i.test(s)?'OP':
 /(?:^|[^a-z])(?:ed|end(?:ing)?|outro)\d*(?![a-z])|片尾|エンディング/i.test(s)?'ED':''
}
function parts(chapters,rows){
 const result=[]
 for(const [i,c] of chapters.entries()){
  const kind=partName(c.name),b=c.b||chapters[i+1]?.a
  if(kind&&b>c.a&&b-c.a<=360)result.push({kind,a:c.a,b})
 }
 for(const kind of ['OP','ED']){
  if(result.some(r=>r.kind===kind))continue
  const groups=[]
  for(const row of rows){
   if(!row.event||partName(row.event.split(',',4)[3])!==kind)continue
   const last=groups.at(-1)
   if(!last||row.a-last.b>22)groups.push({kind,a:row.a,b:row.b})
   else last.b=Math.max(last.b,row.b)
  }
  result.push(...groups.filter(g=>g.b-g.a>=20&&g.b-g.a<=240))
 }
 return result
}
function ebmlFloat(d){
 if(d.length!==4&&d.length!==8)return 0
 const v=new DataView(d.buffer,d.byteOffset,d.length)
 return d.length===4?v.getFloat32(0):v.getFloat64(0)
}
function mkvVideoInfo(track){
 const video=field(track,0xe0),color=field(video,0x55b0),get=k=>integer(field(color,k))
 const privateData=field(track,0x63a2),codec=decode(field(track,0x86))
 const dv=fields(track,0x41e4).find(d=>[0x64766343,0x64767643].includes(integer(field(d,0x41e7))))
 const config=dv&&field(dv,0x41ed)
 const info={codec,transfer:get(0x55ba),primary:get(0x55bb),bits:get(0x55b2),cll:get(0x55bc),fall:get(0x55bd),dolby:!!dv,profile:config?.[2]>>1,compat:config?.[4]>>4}
 // Matroska CodecPrivate carries hvcC even when Colour omits the transfer function.
 if(codec==='V_MPEGH/ISO/HEVC'&&privateData[0]===1){
  const stream={}
  hevcConfig(privateData,stream)
  for(const key of ['bits','transfer','primary','cll','fall','peak','minimum','plus']){
   if(stream[key]&&(!info[key]||(['transfer','primary'].includes(key)&&info[key]===2)))info[key]=stream[key]
  }
 }
 const minimum=field(field(color,0x55d0),0x55da)
 if(minimum.length)info.minimum=ebmlFloat(minimum)
 const peak=field(field(color,0x55d0),0x55d9)
 if(peak.length===4||peak.length===8){
  const data=new DataView(peak.buffer,peak.byteOffset,peak.length)
  const n=peak.length===4?data.getFloat32(0):data.getFloat64(0)
  if(n>0&&n<=10000)info.peak=Math.round(n)
 }
 return info
}
// HEVC configuration records can contain placeholder bit depths and no colr box.
// Read the SPS VUI and SEI metadata without decoding the picture.
function hevcNal(nal,info){
 const type=nal[0]>>1&63
 if(![33,39,40].includes(type)||nal.length>262144)return
 const b=[]
 for(let i=2;i<nal.length;i++){
  if(nal[i]===3&&!nal[i-1]&&!nal[i-2])continue
  b.push(nal[i])
 }
 if(type!==33){
  for(let p=0;p+2<=b.length;){
   let code=0,size=0
   while(b[p]===255){code+=255;p++}
   code+=b[p++]
   while(b[p]===255){size+=255;p++}
   size+=b[p++]
   if(!Number.isFinite(size)||p+size>b.length)break
   if(code===144&&size>=4){info.cll=num(b,p,2);info.fall=num(b,p+2,2)}
   if(code===137&&size>=24){info.peak=num(b,p+16,4)/10000;info.minimum=num(b,p+20,4)/10000}
   if(code===4&&size>=7&&num(b,p,3)===0xb5003c&&num(b,p+3,2)===1&&b[p+5]===4)info.plus=true
   p+=size
  }
  return
 }
 let pos=0
 function read(n=1){
  if(pos+n>b.length*8||n>32)throw Error('SPS')
  let x=0
  while(n--){x=x*2+((b[pos>>3]>>(7-(pos&7)))&1);pos++}
  return x
 }
 function ue(){let n=0;while(!read())if(++n>31)throw Error('ue');return 2**n-1+read(n)}
 try{
  read(4);const layers=read(3);pos+=97
  const flags=[]
  for(let i=0;i<layers;i++)flags.push([read(),read()])
  if(layers)pos+=2*(8-layers)
  for(const [profile,level] of flags)pos+=88*profile+8*level
  ue();if(ue()===3)read()
  ue();ue();if(read())for(let i=0;i<4;i++)ue()
  const bits=8+ue();if(bits<=16)info.bits=bits
  ue();const poc=4+ue()
  for(let i=read()?0:layers;i<=layers;i++){ue();ue();ue()}
  for(let i=0;i<6;i++)ue()
  if(read()&&read())for(let s=0;s<4;s++)for(let j=0;j<6;j+=s===3?3:1){
   if(!read())ue()
   else{if(s>1)ue();for(let k=0;k<(s?64:16);k++)ue()}
  }
  pos+=2
  if(read()){pos+=8;ue();ue();read()}
  const sets=ue(),counts=[]
  if(sets>64)return
  for(let i=0;i<sets;i++){
   let count=0
   if(i&&read()){
    read();ue()
    for(let j=0;j<=counts[i-1];j++)if(read()||read())count++
   }else{
    count=ue()+ue();if(count>64)return
    for(let j=0;j<count;j++){ue();read()}
   }
   counts.push(count)
  }
  if(read()){const n=ue();if(n>32)return;pos+=n*(poc+1)}
  pos+=2
  if(!read())return
  if(read()&&read(8)===255)pos+=32
  if(read())read()
  if(read()){
   pos+=4
   if(read()){
    const primary=read(8),transfer=read(8)
    if(primary!==2)info.primary=primary
    if(transfer!==2)info.transfer=transfer
   }
  }
 }catch{}
}
function hevcConfig(d,info){
 if(d.length<23)return
 info.nalSize=1+(d[21]&3)
 info.bits=8+(d[17]&7)
 let p=23
 for(let i=0;i<d[22]&&p+3<=d.length;i++){
  const count=num(d,p+1,2);p+=3
  for(let j=0;j<count&&p+2<=d.length;j++){
   const n=num(d,p,2);p+=2
   if(n&&p+n<=d.length)hevcNal(d.subarray(p,p+n),info)
   p+=n
  }
 }
}
async function firstNal(bytes,size,table,info){
 if(!info.nalSize)return
 const co=box(table,'stco')||box(table,'co64')
 if(!co||!num(co,4))return
 const at=num(co,8,box(table,'stco')?4:8)
 return inspectNal(bytes,size,at,info)
}
async function inspectNal(bytes,size,at,info){
 if(!(at>0&&at<size))return
 const data=await bytes(at,Math.min(16384,size-at))
 for(let p=0;p+info.nalSize<data.length;){
  const n=num(data,p,info.nalSize);p+=info.nalSize
  if(!n||p+n>data.length||((data[p]>>1)&63)<32)break
  hevcNal(data.subarray(p,p+n),info);p+=n
 }
}

function mpInfo(d){
 const info={}
 // VisualSampleEntry fixed fields precede the child boxes.
 if(d.length<94)return info
 info.codec=decode(d.slice(12,16))
 info.dolby=/^(dvh1|dvhe|dva1|dvav)$/.test(info.codec)
 for(let i=94;i+8<=d.length;){
  const n=num(d,i),tag=decode(d.slice(i+4,i+8)),j=i+8
  if(n<8||i+n>d.length)break
  if(tag==='colr'&&n>=18&&/^ncl[xc]$/.test(decode(d.slice(j,j+4)))){
   info.primary=num(d,j+4,2);info.transfer=num(d,j+6,2)
  }
  if(tag==='mdcv'&&n>=32){info.peak=num(d,j+16)/10000;info.minimum=num(d,j+20)/10000}
  if(tag==='clli'&&n>=12){info.cll=num(d,j,2);info.fall=num(d,j+2,2)}
  if(tag==='hvcC')hevcConfig(d.subarray(j,i+n),info)
  if(tag==='av1C'&&n>=12)info.bits=d[j+2]&64?(d[j+2]&32?12:10):8
  if(['dvcC','dvvC'].includes(tag)){info.dolby=true;info.profile=d[j+2]>>1;info.compat=n>=13?d[j+4]>>4:0}
  i+=n
 }
 return info
}
let segments=[],info={},lastPaint='',skipped=null,formats=null
function metadata(data,rows=[]){
 segments=parts(data.chapters||[],rows);info={...(data.video||{}),...(current?.spec||{})}
 lastPaint='';drawParts();showRange()
}
function drawParts(){
 const duration=v.duration||current?.duration
 if(!duration||duration===lastPaint)return
 lastPaint=duration
 const host=$('marks');host.replaceChildren()
 for(const r of segments){
  for(const t of [r.a,r.b]){
   if(t<0||t>duration)continue
   const dot=el(host,'i');dot.title=r.kind+' '+clock(t);dot.style.left=t*100/duration+'%'
  }
 }
}
function skipParts(){
 drawParts()
 if(scrub||standby||v.seeking||v.paused||!v.duration)return
 const t=v.currentTime,r=segments.find(r=>t>=r.a&&t<r.b&&opt['skip'+r.kind])
 if(!r){skipped=null;return}
 if(skipped===r)return
 skipped=r;v.currentTime=Math.min(v.duration,r.b);hud('已跳过 '+r.kind)
}
function showRange(){
 const hdr=info.dolby||info.plus||[16,18].includes(info.transfer)
 const capable=formats===null?matchMedia('(dynamic-range: high)').matches:!!(formats&(info.transfer===18?1:2))
 const sdr=!capable||!!opt.sdr
 const button=$('rangeInfo');button.hidden=!hdr;button.textContent=window.Harmony&&sdr?'SDR':info.dolby?'DV':info.plus?'HDR10+':info.transfer===18?'HLG':'HDR'
 const lift=hdr?(opt.lift||0):0
 if(window.Harmony){
  native.command('hdr',hdr&&sdr?0:1)
  native.command('lift',lift/100)
 }else v.style.setProperty('--lift',1+lift/100)
 button.onclick=()=>{
  panel('动态范围')
  const name=info.dolby?'Dolby Vision'+(info.profile?' · Profile '+info.profile:''):rangeName(info)
  el(sheet,'h4',name)
  const fields=[info.codec,v.videoWidth+' × '+v.videoHeight,info.primary===9?'BT.2020':info.primary?'色域编号 '+info.primary:'',info.bits?info.bits+' bit':'',info.transfer===16?'PQ':info.transfer===18?'HLG':'',info.cll?'MaxCLL '+info.cll+' nit':'',info.fall?'MaxFALL '+info.fall+' nit':'']
  el(sheet,'p',fields.filter(Boolean).join(' · '))
  el(sheet,'p',capable?'检测到 HDR 显示能力，实际输出由系统决定':'已识别 HDR 片源，当前未确认 HDR 输出')
  if(window.Harmony&&capable)setting('sdr','使用 SDR 亮度').addEventListener('input',showRange)
  opt.lift??=0;setting('lift','画面亮度 %',-100,100).addEventListener('input',showRange)
 }
}
window.screenFormats=n=>{formats=n;showRange()}
let zoom=1,dx=0,dy=0
function frameBounds(){
 const ratio=v.videoWidth/v.videoHeight||16/9
 const h=Math.min(innerHeight,innerWidth/ratio),w=h*ratio
 const gapX=innerWidth-w*zoom,gapY=innerHeight-h*zoom
 const clamp=(x,gap)=>Math.max(-Math.abs(gap)/2,Math.min(Math.abs(gap)/2,x))
 const x=gapX>0?gapX*(opt.frameX/100-.5):clamp(dx,gapX)
 const y=gapY>0?gapY*(opt.frameY/100-.5):clamp(dy,gapY)
 return {h,x,y,gapX,gapY}
}
function updateBandOnly(){
 const {h,y}=frameBounds()
 updateLowerBand(h,y)
}
function transformFrame(){
 const {h,x,y}=frameBounds()
 updateLowerBand(h,y)
 const css='translate3d('+x+'px,'+y+'px,0) scale('+zoom+')'
 for(const target of [v,$('still'),$('effects')])if(target)target.style.transform=css
 if(window.Harmony){
  native.command('magnify',zoom);native.command('horizontal',x/innerWidth);native.command('vertical',y/innerHeight)
 }
}
function resetFrame(){zoom=1;dx=dy=0;transformFrame()}
function gestures(){
 const points=new Map()
 let multi=false,mode=0,base,job=0,changed=false
 function sample(){
  const [a,b,c]=points.values()
  return mode===2?{distance:Math.hypot(a.x-b.x,a.y-b.y)}:
   {x:(a.x+b.x+c.x)/3,y:(a.y+b.y+c.y)/3}
 }
 function begin(n){
  cancelAnimationFrame(job);job=0
  mode=n
  if(!n)return
  const {x,y}=frameBounds()
  base={...sample(),zoom,cx:x,cy:y}
 }
 function render(){
  job=0
  if(!mode||points.size!==mode)return
  const p=sample()
  if(mode===2){
   if(base.distance<12){begin(2);return}
   const raw=base.zoom*p.distance/base.distance
   const next=raw>=.9-1e-10&&raw<=1.1+1e-10?1:Math.max(.25,Math.min(5,raw))
   if(Math.abs(next-zoom)<.002)return
   zoom=next
  }else{
   const {gapX,gapY}=frameBounds()
   const bound=(value,gap)=>Math.max(-Math.abs(gap)/2,Math.min(Math.abs(gap)/2,value))
   dx=bound(base.cx+p.x-base.x,gapX)
   dy=bound(base.cy+p.y-base.y,gapY)
   if(gapX>0)opt.frameX=Math.round(50+100*dx/gapX)
   if(gapY>0)opt.frameY=Math.round(50+100*dy/gapY)
  }
  changed=true
  transformFrame()
 }
 touch.addEventListener('pointerdown',e=>{
  points.set(e.pointerId,e);touch.setPointerCapture(e.pointerId)
  if(points.size<2)return
  if(!multi){cancelGesture();multi=true}
  e.stopImmediatePropagation()
  begin(points.size===3&&opt.panEnabled?3:points.size===2&&opt.zoomEnabled?2:0)
 },true)
 touch.addEventListener('pointermove',e=>{
  if(!points.has(e.pointerId))return
  points.set(e.pointerId,e)
  if(!multi)return
  e.stopImmediatePropagation()
  if(mode&&!job)job=requestAnimationFrame(render)
 },true)
 for(const name of ['pointerup','pointercancel','lostpointercapture'])touch.addEventListener(name,e=>{
  if(!points.has(e.pointerId))return
  if(!multi){points.delete(e.pointerId);return}
  e.stopImmediatePropagation()
  if(job&&name==='pointerup'){cancelAnimationFrame(job);render()}
  begin(0)
  points.delete(e.pointerId)
  if(!points.size){
   multi=false
   if(changed){changed=false;try{localStorage.setItem('settings',JSON.stringify(opt))}catch{notice('设置保存失败')};hud(Math.round(zoom*100)+'%')}
  }
 },true)
}


function extraControls(){
 expandSection('画面设置',host=>{
  const section=host.parentElement
 const row=el(sheet,'div');row.className='placement'
 el(row,'h4','画面位置')
 const reset=el(row,'button','↺  重置缩放');reset.onclick=()=>{resetFrame();hud('原始比例')}
 setting('frameX','左右位置',0,100).id='frameX'
 setting('frameY','上下位置',0,100).id='frameY'
 el(sheet,'p','双指捏合或张开可缩放画面，三指拖动可调整黑边，缩小后也能移动。').className='frameHint'
 switchGrid(setting('zoomEnabled','双指缩放'),setting('panEnabled','三指拖动'))
 rotationControl()
 while(section.nextElementSibling)host.append(section.nextElementSibling)
 })
 layoutVideo()
 switchGrid(setting('skipOP','自动跳过片头'),setting('skipED','自动跳过片尾'))
}
async function scanRoots(){
 for(const root of [...roots])await scan(root)
}
function installExtras(){
 function track(input){
  if(input.type!=='range')return
  const amount=(input.value-input.min)/(input.max-input.min)
  input.style.setProperty('--amount',amount*100+'%')
  input.style.setProperty('--tip',(amount-.5)*18+'px')
 }
 sheet.addEventListener('input',e=>track(e.target))
 new MutationObserver(()=>sheet.querySelectorAll('input[type=range]').forEach(track)).observe(sheet,{childList:true,subtree:true})

 gestures()
 addEventListener('resize',transformFrame)
 for(const [name,delta] of [['previous',-1],['next',1]])$(name).onclick=()=>{
  const x=nextInFolder(current,delta)
  if(!x)return hud(delta===1?'已是最后一部':'已是第一部')
  if(window.Harmony||local.has(x.uri))openMovie(x,true)
  else if(native)startMovie(x,restoredSource(x),true,true)
 }
 document.addEventListener('pointerdown',e=>{
  for(const picker of document.querySelectorAll('.ratePicker:not([hidden])'))if(!picker.contains(e.target))picker.hidden=true
 },true)
 if(window.Harmony)native.command('formats',0)

}
