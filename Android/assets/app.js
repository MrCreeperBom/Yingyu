'use strict'
const $=id=>document.getElementById(id),v=$('film'),native=window.ReaderFiles,stage=$('stage'),sheet=$('sheet')
const el=(p,tag,s)=>{let a=document.createElement(tag);p.append(a);if(s!=null)a.textContent=s;return a}
const load=(k,d)=>{try{return JSON.parse(localStorage.getItem(k)||'null')??d}catch{return d}}
const sliderDefaults={zoomEnabled:true,panEnabled:true,frameX:50,frameY:50,cueSide:"bottom",cueY:50,danSide:"auto",theme:'dark',language:'both',blurRadius:30,softRadius:9,blurOpacity:68,softOpacity:78,captions:true,clarity:88,shade:0,styled:true,onPicture:false,look:'plain',cols:0,list:false,az:true,tablet:true,pin:false,rate:1,hold:2,skip:10,loop:false,show:true,size:22,area:60,opacity:85,duration:7,limit:40,offset:0,top:true,bottom:true,scroll:true,colors:true,words:'',fuzzy:true,delay:0,font:22}
const opt=Object.assign({},sliderDefaults,load('settings',{}))
opt.scanStart??=true
opt.blackBand??=!opt.onPicture
opt.centered??=!opt.tablet&&!opt.align
if(!opt.positionSliders){
 opt.frameX=50;opt.frameY=50
 opt.positionSliders=true
}
opt.tablet=false

if(!['off','solid','blur','soft','glass'].includes(opt.dockBackground))opt.dockBackground='off'
if(!['off','solid','blur','soft','glass'].includes(opt.cueBackground))opt.cueBackground='off'
// Version 2.4 persisted the old defaults even without an explicit choice.
if(!opt.adaptiveDefaults){
 if(opt.cols===3)opt.cols=0
 if(opt.pin===true)opt.pin=false
 opt.adaptiveDefaults=true
}
if(!Array.isArray(opt.words))opt.words=[...new Set((opt.words||'').split(/[\n,，]/).map(w=>w.trim()).filter(Boolean))]
let folded=new Set(load('folded',[]))
let library=load('library',[]),roots=load('roots',[]),tab=0,path='',current,url,visible=[],sources=[],token=0,busy=false,noticeTimer
function save(){
 try{localStorage.setItem('settings',JSON.stringify(opt))}catch{notice('设置保存失败')}
 try{localStorage.setItem('library',JSON.stringify(library));localStorage.setItem('roots',JSON.stringify(roots))}catch{notice('媒体库空间不足，请移除部分目录')}
}
function notice(s){clearTimeout(noticeTimer);$('toast').hidden=false;$('toast').textContent=s;noticeTimer=setTimeout(()=>$('toast').hidden=true,2200)}
// Keep the surface mounted during dismissal, and cancel a stale close on reopen.
const dismissals=new WeakMap()
function showSurface(root){
 const exit=dismissals.get(root)
 if(exit){dismissals.delete(root);exit.cancel()}
 root.hidden=false
}
function dismiss(root,target,frames,duration=210){
 if(root.hidden||dismissals.has(root))return
 if(!target.animate||matchMedia('(prefers-reduced-motion: reduce)').matches){root.hidden=true;return}
 const a=target.animate(frames,{duration,easing:'cubic-bezier(.32,0,.67,.35)',fill:'forwards'})
 dismissals.set(root,a)
 a.onfinish=()=>{
  if(dismissals.get(root)!==a)return
  dismissals.delete(root);root.hidden=true;a.cancel()
 }
}
function closeSheet(){
 endCuePreview()
 const motion=sheet.classList.contains('clipMenu')?'scale(.92)':phonePlayer()&&sheet.classList.contains('fullSettings')?'translateY(5%)':innerWidth<700?'translateY(100%)':'translateY(14px) scale(.955)'
 dismiss($('shade'),sheet,[{}, {opacity:0,transform:motion}],190)
 wake()
}
function splitPreferences(marker){
 if(!phonePlayer()||!marker)return
 const children=[...sheet.children].slice(1)
 const split=children.indexOf(marker)
 if(split<=0)return
 const columns=el(sheet,'div');columns.className='preferences'
 for(const list of [children.slice(0,split),children.slice(split)]){
  const pane=el(columns,'section')
  pane.append(...list)
 }
}
function panel(s,back){
 endCuePreview()
 sheet.classList.remove('clipMenu');sheet.removeAttribute('aria-label')
 sheet.classList.toggle('fullSettings',/^(局域网同步|主控设置|字幕设置|视频架设置|弹幕|屏蔽词|动态范围)/.test(s))
 showSurface($('shade'));sheet.replaceChildren()
 const r=el(sheet,'div');r.className='line';el(r,'h3',s);const btn=el(r,'button','×');btn.setAttribute('aria-label','关闭');btn.className='close';btn.onclick=closeSheet
 if(back){
  const prev=el(r,'button','‹');prev.className='sheetBack';prev.setAttribute('aria-label','返回')
  prev.onclick=back;r.prepend(prev)
 }
 sheet.scrollTop=0
}
$('shade').onclick=e=>{if(e.target===$('shade')&&!stage.classList.contains('cuePreview'))closeSheet()}
function action(s,fn){const b=el(sheet,'button',s);b.onclick=()=>{closeSheet();fn()};return b}
function guardSlider(input){
 const label=input.parentElement
 label.classList.add('sliderRow')
 label.addEventListener('click',e=>{if(!e.target.closest('button'))e.preventDefault()})
 let drag
 const update=x=>{
  if(input.disabled)return
  const {left,width}=input.getBoundingClientRect()
  const before=input.value
  input.value=Number(input.min)+(input.max-input.min)*Math.min(1,Math.max(0,(x-left)/width))
  if(before!==input.value)input.dispatchEvent(new Event('input',{bubbles:true}))
 }
 label.addEventListener('pointerdown',e=>{
  if(input.disabled||!e.isPrimary||e.button!==0||e.target.closest('button'))return
  const r=input.getBoundingClientRect()
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)return
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,initial:input.value}
  label.setPointerCapture(e.pointerId)
 })
 function decide(e){
  if(drag.axis)return
  const dx=Math.abs(e.clientX-drag.x),dy=Math.abs(e.clientY-drag.y)
  if(Math.max(dx,dy)>=7)drag.axis=dx>dy*1.3?'x':'y'
 }
 label.addEventListener('pointermove',e=>{
  if(drag?.id!==e.pointerId)return
  decide(e)
  if(drag.axis==='x')update(e.clientX)
 })
 function finishSlider(e){
  if(drag?.id!==e.pointerId)return
  if(e.type==='pointerup'){
   decide(e)
   if(drag.axis!=='y')update(e.clientX)
  }
  const changed=input.value!==drag.initial
  drag=null
  if(changed)input.dispatchEvent(new Event('change',{bubbles:true}))
 }
 for(const event of ['pointerup','pointercancel','lostpointercapture'])label.addEventListener(event,finishSlider)
}
function resetSlider(input,value,name,after,key=name){
 guardSlider(input)
 const b=el(input.parentElement,'button','↺')
 b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10a8.3 8.3 0 1 1 .8 6M4 4v6h6"/></svg>'
 b.className='resetOne';b.type='button';b.title='重置'+name;b.setAttribute('aria-label',b.title)
 const row=input.parentElement
 if(row.firstChild.nodeType===3){
  const nameNode=document.createElement('span')
  nameNode.textContent=row.firstChild.textContent
  row.firstChild.replaceWith(nameNode)
 }
 input.setAttribute('aria-label',name)
 input.before(b)
 const lock=el(input.parentElement,'button')
 lock.type='button';lock.className='resetOne sliderLock'
 const id='sliderLocked:'+key
 function paint(on){
  b.disabled=input.disabled=on
  lock.title=(on?'解锁':'锁定')+name
  lock.setAttribute('aria-label',lock.title)
  lock.setAttribute('aria-pressed',String(on))
  lock.innerHTML='<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M12 15v2M8 10V7a4 4 0 0 1 8 0'+(on?'v3':'')+'"/></svg>'
 }
 paint(localStorage.getItem(id)==='1')
 lock.onclick=e=>{
  e.preventDefault();paint(!input.disabled)
  localStorage.setItem(id,input.disabled?'1':'0')
 }
 b.onclick=e=>{
  if(input.disabled)return
  e.preventDefault();input.value=value
  for(const type of ['input','change'])input.dispatchEvent(new Event(type,{bubbles:true}))
  after?.()
 }
}
function setting(k,s,min,max,step=1){
 const l=el(sheet,'label'),txt=el(l,'span',s),i=el(l,'input')
 if(min==null){i.type='checkbox';i.checked=opt[k]}
 let out
 const encode=n=>k==='skip'?Math.max(0,skips.indexOf(n)):n
 const display=()=>String(opt[k]??0)+({hold:'×',skip:'秒',duration:'秒',offset:'秒',delay:'秒',area:'%',opacity:'%',frameX:'%',frameY:'%',cueY:'%',lift:'%'}[k]||'')
 if(min!=null){
  txt.textContent=s.replace(/ %$|（秒）$/,'')
  Object.assign(i,{type:'range',min,max,step,value:encode(opt[k]??0)})
  out=el(l,'output',display())
 }
 i.oninput=()=>{
  opt[k]=min==null?i.checked:k==='skip'?skips[+i.value]:+i.value
  if(out)out.textContent=display()
  if(k==='lift')return
  if(k==='frameX'||k==='frameY'||k==='cueY'||k==='font'||k==='delay'){
   if(k==='font')$('caption').style.fontSize=opt.font+'px'
   if(k==='delay')tick()
   else if(k==='frameX'||k==='frameY')queuePlacement()
   else if(v.videoWidth)updateBandOnly()
   return
  }
  if(min==null)save()
  apply()
 }
 if(min!=null){
  resetSlider(i,encode(sliderDefaults[k])??0,s,null,k)
  if(['frameX','frameY','cueY','font','delay','lift'].includes(k))previewSlider(i,k)
  i.addEventListener('change',()=>{try{localStorage.setItem('settings',JSON.stringify(opt))}catch{notice('设置保存失败')}})
 }
 return i
}
const clock=n=>{n=Math.max(0,Math.floor(n||0));return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].slice(n>=3600?0:1).map(x=>String(x).padStart(2,'0')).join(':')}
const videoRE=/\.(mp4|m4v|mov|webm|mkv|avi|3gp|ts|mpeg|mpg|flv|ogv|m2ts)$/i
const local=new Map()
function merge(items){
 queueMicrotask(()=>window.lanMatch?.())
 const map=new Map(library.map(x=>[x.uri,x]))
 for(const item of items)map.set(item.uri,Object.assign(map.get(item.uri)||{},item))
 library=[...map.values()];save();render()
}
function choose(id){if(id==='onlineFile')return pickTrack('online');const i=$(id);i.value='';i.click()}
$('files').onchange=e=>{
 const items=[]
 Array.from(e.target.files).forEach((f,i)=>{
  if(!videoRE.test(f.name)&&!f.type.startsWith('video/'))return
  const uri=native?native.sourceAt(i):f.name+f.size
  local.set(uri,f);items.push({uri,name:f.name,size:f.size,path:''})
 })
 if(!items.length)return notice('没有选中视频')
 goHome();merge(items)
}
let job=0
async function read(uri,pos,len,mode=-1){
 const id='job'+ ++job
 native.enqueue(id,uri,String(pos),len,mode)
 for(let i=0;i<(mode===-1?5000:1500);i++){
  await new Promise(r=>setTimeout(r,mode===-8?2:mode===-9||mode===-12?16:2))
  const value=native.take(id)
  if(value!=null)return value
 }
 throw Error('读取超时')
}
async function scan(root){
 if(busy)return notice('正在扫描')
 busy=true
 try{
  const folders=new Map(),excluded=new Set(opt.scanExcluded||[])
  const items=[],seen=new Set(),id=decodeURIComponent(root.split('/tree/').pop())
  async function walk(key,dir,depth){
   if(seen.has(key)||depth>40)return
   seen.add(key)
   const a=JSON.parse(await read(root,key,0,-9))
   folders.set(dir,[])
   for(let i=0;i<a.length;i+=4){
    const [uri,name,size,mime]=a.slice(i,i+4)
    if(mime==='vnd.android.document/directory')await walk(decodeURIComponent(uri.split('/document/').pop()),dir+name+'/',depth+1)
    else if(videoRE.test(name)||mime?.startsWith('video/')){if(!excluded.has(uri))items.push({name,size,uri,root,path:dir})}
    else if(sideKind(name))folders.get(dir).push({name,size,uri})
   }
  }
  const before=new Set(library.map(x=>x.uri))
  await walk(id,(id.split(/[:/]/).pop()||'本地视频')+'/',0)
  if(!roots.includes(root))roots.push(root)
  const found=new Set(items.map(x=>x.uri))
  library=library.filter(x=>x.root!==root||found.has(x.uri))
  merge(items)
  const groups=new Map()
  for(const x of library.filter(v=>v.root===root&&!v.sideRoot)){
   if(!groups.has(x.path))groups.set(x.path,[])
   groups.get(x.path).push(x)
  }
  for(const [dir,videos] of groups){
   const files=[...folders].filter(([key])=>key.startsWith(dir)&&![...groups.keys()].some(k=>k!==dir&&k.startsWith(dir)&&key.startsWith(k))).flatMap(r=>r[1])
   if(files.length)applySides(videos,await candidates(files))
  }
  save()
  const added=items.filter(x=>!before.has(x.uri)).length
  if(added)notice('新增 '+added+' 个视频')
 }catch{notice('扫描失败，请重新授权文件夹')}finally{busy=false}
}
let sideTarget
window.readerTreeReady=()=>{
 const root=native.pickedTree(),target=sideTarget;sideTarget=null
 if(target)return matchSideTree(target,root)
 goHome();scan(root)
}
function goHome(){path='';tab=0;$('search').value='';render()}
function imports(){
 sideTarget=null
 panel('导入视频')
 if(native?.videoAccess)action('全机扫描视频',requestScan)
 action('选择视频 · 可多选',()=>choose('files'))
 action('导入文件夹 · 包含子目录',()=>native?choose('folder'):notice('请在安卓应用中授权文件夹'))
 if(roots.length)action('刷新所有文件夹',async()=>{for(const r of roots)await scan(r)})
}
$('prefs').onclick=shelfSettings

$('search').oninput=render
let selection=null,dragPick=null,scrollPick=0,removing=false
const batchBar=el($('home'),'div')
batchBar.id='batchBar';batchBar.hidden=true
$('home').prepend(batchBar)
const batchTitle=el(batchBar,'strong')
function batchButton(label,fn){
 const b=el(batchBar,'button',label)
 b.onclick=fn
 return b
}
const allButton=batchButton('全选',()=>{
 const shown=visibleCards()
 const clear=shown.every(c=>selection.has(c.item.uri))
 for(const c of shown)setPicked(c,!clear)
 updateBatch()
})
batchButton('取消',()=>selectMode(null))
for(const [key,label] of [['star','收藏'],['done','已阅'],['hidden','隐藏'],['remove','目录中移除'],['delete','删除文件']]){
 const b=batchButton(label,()=>{
  const items=library.filter(x=>selection.has(x.uri))
  if(!items.length)return notice('请先选择视频')
  if(key==='delete')return confirmFiles(items)
  if(key==='remove')return removeItems(items,false)
  for(const x of items){x[key]=true;if(key==='done'){x.pos=0;x.manualDone=true;window.lanMark?.(x)}}
  selectMode(null);save();render();notice('已处理 '+items.length+' 个视频')
 })
 b.className=key
}
function visibleCards(){return [...$('grid').querySelectorAll('article')].filter(c=>c.item&&!c.closest('details:not([open]),.folded')&&c.getClientRects().length)}
function setPicked(c,on){
 if(on)selection.add(c.item.uri);else selection.delete(c.item.uri)
 c.classList.toggle('picked',on)
 c.setAttribute('aria-checked',String(on))
}
function updateBatch(){
 if(!selection)return
 batchTitle.textContent='已选 '+selection.size
 const cards=visibleCards()
 allButton.textContent=cards.length&&cards.every(c=>selection.has(c.item.uri))?'取消全选':'全选'
}
function finishPick(){dragPick=null;cancelAnimationFrame(scrollPick)}
function selectMode(x){
 finishPick()
 const home=$('home'),grid=$('grid')
 const cards=[...grid.querySelectorAll('article')]
 const top=grid.getBoundingClientRect().top
 const anchor=x?cards.find(c=>c.item===x):selection&&cards.find(c=>
  !c.closest('details:not([open]),.folded')&&c.getBoundingClientRect().bottom>top)
 const before=anchor?.getBoundingClientRect().top
 selection=x?new Set([x.uri]):null
 batchBar.hidden=!selection
 $('home').classList.toggle('selecting',!!selection)
 for(const c of $('grid').querySelectorAll('article')){
  if(!c.item)continue
  if(selection)setPicked(c,selection.has(c.item.uri))
  else{c.classList.remove('picked');c.removeAttribute('aria-checked')}
 }
 updateBatch()
 if(anchor){
  const scroller=x||phonePlayer()?grid:home
  if(x)home.scrollTop=0
  const box=scroller.getBoundingClientRect(),rect=anchor.getBoundingClientRect()
  const y=Math.max(box.top,Math.min(before,box.bottom-Math.min(rect.height,box.height)))
  scroller.scrollTop+=rect.top-y
 }
}
const pickGrid=$('grid')
function paintPick(x,y){
 const c=document.elementFromPoint(x,y)?.closest('article')
 if(!c?.item||!pickGrid.contains(c)||selection.has(c.item.uri)===dragPick.on)return
 setPicked(c,dragPick.on)
 batchTitle.textContent='已选 '+selection.size
}
function edgeScroll(){
 if(!dragPick)return
 const {x,y}=dragPick,b=pickGrid.getBoundingClientRect()
 const delta=y<b.top+26?-9:y>b.bottom-26?9:0
 if(delta&&dragPick.moved){pickGrid.scrollTop+=delta;paintPick(x,Math.min(b.bottom-5,Math.max(b.top+5,y)))}
 scrollPick=requestAnimationFrame(edgeScroll)
}
pickGrid.addEventListener('pointerdown',e=>{
 if(!selection)return
 const c=e.target.closest('article')
 if(!c?.item)return
 e.stopPropagation()
 if(!e.isPrimary)return
 e.preventDefault();finishPick()
 pickGrid.setPointerCapture(e.pointerId)
 dragPick={id:e.pointerId,on:!selection.has(c.item.uri),x:e.clientX,y:e.clientY}
 setPicked(c,dragPick.on);updateBatch();edgeScroll()
},true)
pickGrid.addEventListener('pointermove',e=>{
 if(!dragPick||dragPick.id!==e.pointerId)return
 const p=dragPick,dx=e.clientX-p.x,dy=e.clientY-p.y
 const steps=Math.ceil(Math.hypot(dx,dy)/10)
 for(let i=1;i<=steps;i++)paintPick(p.x+dx*i/steps,p.y+dy*i/steps)
 p.x=e.clientX;p.y=e.clientY;p.moved=true
})
for(const type of ['pointerup','pointercancel','lostpointercapture'])pickGrid.addEventListener(type,e=>{
 if(dragPick?.id===e.pointerId){if(type==='pointerup')paintPick(e.clientX,e.clientY);finishPick();updateBatch()}
})
pickGrid.addEventListener('click',e=>{
 if(!selection)return
 const c=e.target.closest('article')
 if(c?.item){e.stopImmediatePropagation();e.preventDefault();if(!e.detail){setPicked(c,!selection.has(c.item.uri));updateBatch()}}
 else requestAnimationFrame(updateBatch)
},true)
async function videoInfo(x){
 panel('视频信息',()=>bookMenu(x))
 const name=el(sheet,'p',x.name);name.style.overflowWrap='anywhere'
 const host=el(sheet,'div','正在读取片源信息…')
 const spec=await inspectCard(x)
 if(!host.isConnected)return
 const m=x===current?{...info,...spec}:spec
 host.textContent='';host.className='specGrid'
 function item(k,val){
  if(!val)return
  const cell=el(host,'div');el(cell,'small',k);el(cell,'strong',val)
 }
 const duration=m.duration||x.duration,w=m.width||(x===current&&v.videoWidth),h=m.height||(x===current&&v.videoHeight)
 item('动态范围',rangeName(m))
 item('封装',x.name.split('.').pop().toUpperCase())
 item('视频编码',/HEVC|hev1|hvc1|dvhe|dvh1/i.test(m.codec)?'HEVC':/AVC/i.test(m.codec)?'H.264':m.codec)
 item('分辨率',w&&h&&w+' × '+h)
 item('帧率',m.fps>0&&m.fps<500&&+m.fps.toFixed(3)+' fps')
 item('位深',m.bits&&m.bits+' bit')
 item('时长',duration&&clock(duration))
 item('文件大小',x.size&&(x.size>=1073741824?(x.size/1073741824).toFixed(2)+' GiB':(x.size/1048576).toFixed(1)+' MiB'))
 item('总平均码率',duration>0&&x.size&&(x.size*8/duration/1e6).toFixed(2)+' Mbps')
 item('色域',({1:'BT.709',9:'BT.2020',12:'P3-D65'})[m.primary])
 item('传递函数',({1:'BT.709',16:'PQ',18:'HLG'})[m.transfer])
 item('杜比视界配置',m.profile&&'Profile '+m.profile+(m.compat?' · '+m.compat:''))
 item('母版最低亮度',m.minimum!=null&&+m.minimum.toFixed(5)+' nit')
 item('母版最高亮度',m.peak&&m.peak+' nit')
 item('MaxCLL',m.cll&&m.cll+' nit')
 item('MaxFALL',m.fall&&m.fall+' nit')
 if(m.transfer===16||m.dolby||m.transfer===18)el(sheet,'p',m.peak?'亮度来自片源元数据，非屏幕实测值。':'片源未提供可读取的母版亮度。')
}
let retryFiles=null
function confirmFiles(items,folder=false){
 panel('删除本地视频？')

 el(sheet,'p','将永久删除以下 '+items.length+' 个视频原文件，无法撤销。字幕和弹幕文件会保留。')
 const list=el(sheet,'div');list.className='deleteList'
 for(const x of items)el(list,'p',x.name)
 action('取消',()=>{})
 action('永久删除 '+items.length+' 个文件',()=>removeItems(items,true,folder)).style.color='#ff525b'
}
let stopShelfFollow=()=>{}
$('home').addEventListener('pointerdown',()=>stopShelfFollow(),true)
$('home').addEventListener('wheel',()=>stopShelfFollow(),true)
function shelfAnchor(items){
 const home=$('home'),grid=$('grid'),scroller=selection||phonePlayer()?grid:home
 const exclude=new Set(items.map(x=>x.uri))
 const box=scroller.getBoundingClientRect()
 const offset=scroller.scrollTop,tabs=$('tabs').scrollLeft
 let best=null,distance=Infinity,y=0
 for(const card of visibleCards()){
  if(exclude.has(card.item.uri))continue
  const r=card.getBoundingClientRect()
  const score=r.top>=box.top&&r.top<box.bottom?r.top-box.top:box.height+Math.abs(r.top-box.top)
  if(score<distance){best=card.item.uri;distance=score;y=r.top}
 }
 return ()=>{
  const target=selection||phonePlayer()?grid:home
  $('tabs').scrollLeft=tabs
  const card=best&&visibleCards().find(c=>c.item.uri===best)
  if(!card){target.scrollTop=offset;return}
  stopShelfFollow()
  const limit=performance.now()+500
  let raf
  stopShelfFollow=()=>cancelAnimationFrame(raf)
  function align(){
   if(!card.isConnected||home.hidden||(!!selection||phonePlayer())!==(target===grid))return
   const rect=card.getBoundingClientRect(),b=target.getBoundingClientRect()
   const place=Math.max(b.top,Math.min(y,b.bottom-Math.min(rect.height,b.height)))
   const delta=rect.top-place
   if(Math.abs(delta)>.6)target.scrollTop+=delta
   if(performance.now()<limit)raf=requestAnimationFrame(align)
  }
  align()
 }
}

let deleteReply
window.videoDeleteResult=ids=>{const done=deleteReply;deleteReply=null;done?.(ids)}
async function removeItems(items,disk){
 if(removing||!items.length)return
 removing=true
 try{
  const n=items.length
  if(disk){
   if(!window.VideoLan?.removeVideos)return notice('当前环境不支持删除本地视频')
   const ids=await new Promise(resolve=>{
    deleteReply=resolve
    VideoLan.removeVideos(JSON.stringify(items.map(x=>x.uri)))
   })
   items=items.filter((x,i)=>ids.includes(i))
   if(!items.length){
    panel('文件未删除')
    el(sheet,'p','如果已取消系统确认，原文件会保留。缺少写入权限时，请重新授权视频所在文件夹。')
    action('重新授权文件夹',()=>{sideTarget=null;choose('folder')})
    action('取消',()=>{})
    return
   }
  }
  const restore=shelfAnchor(items),gone=new Set(items.map(x=>x.uri))
  if(current&&gone.has(current.uri))leave()
  if(gone.has(localStorage.getItem('lastVideo'))){localStorage.removeItem('lastVideo');localStorage.removeItem('playhead')}
  if(!disk)opt.scanExcluded=[...new Set([...(opt.scanExcluded||[]),...gone])]
  for(const x of items){
   local.delete(x.uri);covers.delete(x.uri)
   for(const k of ['', 'sub16:','sub18:','strip16:','online1:bili:','online1:baha:'])posterStore('delete',k+x.uri)
  }
  library=library.filter(x=>!gone.has(x.uri))
  if(selection)selectMode(null)
  save();render();restore()
  notice((disk?'已删除 ':'已移除 ')+items.length+' 个视频'+(n>items.length?'，其余未获授权或取消':''))
 }finally{removing=false}
}
let clipTarget
function positionClipMenu(){
 if(!sheet.classList.contains('clipMenu')||$('shade').hidden||!clipTarget)return
 const card=clipTarget.isConnected?clipTarget:visibleCards().find(c=>c.item===clipTarget.item)
 if(!card)return closeSheet()
 const rect=card.getBoundingClientRect(),cover=card.firstElementChild.getBoundingClientRect()
 const w=sheet.offsetWidth,h=sheet.offsetHeight,pad=10,gap=7
 const cx=(cover.left+cover.right)/2,cy=(cover.top+cover.bottom)/2
 const limit=(n,max)=>Math.max(pad,Math.min(max-pad,n))
 let x,y,origin
 const right=innerWidth-rect.right,left=rect.left
 if(Math.max(right,left)>=w+pad+gap){
  const after=right>=w+pad+gap
  x=after?rect.right+gap:left-w-gap
  y=limit(cy-h/2,innerHeight-h)
  origin=(after?'left ':'right ')+Math.max(0,Math.min(h,cy-y))+'px'
 }else{
  const below=innerHeight-rect.bottom>=h+pad+gap||innerHeight-rect.bottom>=rect.top
  x=limit(cx-w/2,innerWidth-w)
  y=below?rect.bottom+gap:rect.top-gap-h
  if(y<pad||y+h>innerHeight-pad)y=below?cover.bottom+gap:cover.top-gap-h
  y=limit(y,innerHeight-h)
  origin=Math.max(0,Math.min(w,cx-x))+'px '+(below?'top':'bottom')
 }
 sheet.style.setProperty('--clip-left',limit(x,innerWidth-w)+'px')
 sheet.style.setProperty('--clip-top',y+'px')
 sheet.style.setProperty('--clip-origin',origin)
 window.syncFrost?.()
}
addEventListener('resize',()=>requestAnimationFrame(positionClipMenu))
function bookMenu(x,card){
 clipTarget=card||visibleCards().find(c=>c.item===x)
 panel('视频操作')
 sheet.classList.add('clipMenu')
 sheet.replaceChildren()
 sheet.setAttribute('aria-label','视频操作')
 function option(name,path,fn,nested=false){
  const b=el(sheet,'button')
  b.type='button'
  b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>'
  el(b,'span',name)
  b.onclick=()=>{if(!nested)closeSheet();fn()}
  return b
 }
 option('多选','M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6',()=>selectMode(x))
 option('分享视频','M12 15V2m-4 4 4-4 4 4M7 10H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2h-2',()=>window.VideoLan.share(x.uri))
 option('视频信息','M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 16v-5m0-3v-.3',()=>videoInfo(x),true)
 option(x.star?'取消收藏':'加入收藏','M12 20S2 14 2 8a5.5 5.5 0 0 1 10-3 5.5 5.5 0 0 1 10 3c0 6-10 12-10 12Z',()=>{x.star=!x.star;save();render()})
 option(x.done?'标为未看':'标为已阅',x.done?'M3 11a9 9 0 1 1 2 7M3 5v6h6':'M4 12l5 5L20 6',()=>{x.done=!x.done;x.manualDone=x.done;x.pos=0;window.lanMark?.(x);save();render()})
 option('目录中移除','M3 7V5a2 2 0 0 1 2-2h5l3 4h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z M8 14h8',()=>removeItems([x],false))
 option(x.hidden?'取消隐藏':'隐藏视频','M2 12Q12-3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0'+(x.hidden?'':'M3 3l18 18'),()=>{x.hidden=!x.hidden;save();render()})
 option('删除文件','M3 6h18M9 6V3h6v3M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7',()=>confirmFiles([x]),true).className='destructive'
 positionClipMenu()
}
let pending,hideTimer,hudTimer,savedAt=0
function openMovie(x,auto=false){
 if(x===current&&v.readyState>=2&&!restoring&&!standby&&!auto){drawer(false);return play()}
 if(local.has(x.uri))return startMovie(x,local.get(x.uri),false,auto)
 if(!native)return notice('请重新选择视频')
 pending={x,id:session,at:performance.now()};native.resumeFile(x.uri);choose('reopen')
}
$('reopen').onchange=e=>{
 const f=e.target.files[0],request=pending;pending=null
 if(!request||request.id!==session)return
 if(!f)return notice('请重新授权文件')
 local.set(request.x.uri,f)
 startMovie(request.x,f)
}
let db
let dbReadyResolve
const dbReady=new Promise(r=>dbReadyResolve=r)
async function getRecord(key){
 if(!db)await Promise.race([dbReady,new Promise(r=>setTimeout(r,1200))])
 if(!db)return null
 return new Promise(resolve=>{
  try{
   const req=db.transaction('posters').objectStore('posters').get(key)
   req.onsuccess=()=>resolve(req.result);req.onerror=()=>resolve(null)
  }catch{resolve(null)}
 })
}
function posterStore(op,key,cb){
 if(!db)return
 try{
  const store=db.transaction('posters',op==='get'?'readonly':'readwrite').objectStore('posters')
  if(op==='get')store.get(key).onsuccess=e=>cb(e.target.result)
  else if(op==='put')store.put(cb,key)
  else store.delete(key)
 }catch{}
}
try{
 const request=indexedDB.open('islet',1)
 request.onupgradeneeded=()=>request.result.createObjectStore('posters')
 request.onsuccess=()=>{db=request.result;dbReadyResolve();if(!current&&!$('home').hidden)render()}
}catch{}
function snapshot(){
 if(!current||v.readyState<2||!v.videoWidth)return
 try{
  const c=document.createElement('canvas')
  c.width=320;c.height=Math.min(520,Math.round(320*v.videoHeight/v.videoWidth))
  c.getContext('2d').drawImage(v,0,0,c.width,c.height)
  posterStore('put',current.uri,c.toDataURL('image/jpeg',.74))
 }catch{}
}
let restoring=false,seekReveal=null,priming=false,oldMute=false
function finishPrime(){
 if(!priming)return
 priming=false;v.pause();v.muted=oldMute
}
function startMovie(x,f,restore=false,auto=false){
 if(current)leave(true)
 temporaryLight=false
 stopStill()
 const activeId=++session,stream=typeof f==='string'
 strip=[];stripDuration=0
 if(native)inspectCard(x).then(m=>{
  if(activeId===session&&current===x&&m.codec){Object.assign(info,m);showRange()}
 })
 current=x;x.tracks??=[];token++;metadata({});resetFrame()
 const resumeAt=auto?0:Number(x.pos)||0
 native?.brightness?.('-1')
 drawer(false);stage.hidden=false
 restoring=stream
 const alive=()=>activeId===session&&current===x
 let shown=false
 const reveal=()=>{
  if(!alive()||shown||standby||v.readyState<2||v.seeking)return
  finishPrime()
  window.VideoLan?.restoreStatus?.('ready '+v.readyState+' paused '+v.paused+' pos '+v.currentTime+' size '+v.videoWidth+'x'+v.videoHeight)
  shown=true;seekReveal=null;restoring=false;stopStill()
  prepareStrip(x,v.duration,activeId)
 }
 v.onloadeddata=v.oncanplay=reveal
 seekReveal=reveal
 v.onresize=()=>{if(alive()&&v.readyState>=1)alignVideo()}
 v.onloadedmetadata=()=>{
  if(!alive())return
  if(!restore||auto){x.last=Date.now();localStorage.setItem('lastVideo',x.uri)}
  alignVideo()
  x.duration=v.duration
  if(auto){x.pos=0;x.done=false;localStorage.setItem('playhead',JSON.stringify([x.uri,0]))}
  if(resumeAt>0&&resumeAt<v.duration)v.currentTime=resumeAt
  apply();progress();save()
 }
 v.onerror=()=>{
  if(!alive())return
  if(stream){
   window.VideoLan?.restoreStatus?.('error '+v.error?.code+' '+v.networkState)
   finishPrime();restoring=false;v.onerror=null;v.pause()
   if(restore&&!auto){leave();notice('无法恢复视频，请重新选择文件');return}
   standby=true
   pausedImage(x)
   if(auto)notice('请点播放打开下一部')
   return
  }
  local.delete(x.uri);leave();notice('此设备无法打开该视频，请从资料库选择')
 }
 url=stream?f:URL.createObjectURL(f)
 v.preload='auto'
 // Set src only once. Calling load() again cancels the initial range request.
 v.src=url
 if(!restore||auto)requestPlay()
 else if(stream){
  oldMute=v.muted;v.muted=true;priming=true
  v.play().catch(()=>{if(alive())finishPrime()})
  setTimeout(()=>{if(alive()&&priming){
   window.VideoLan?.restoreStatus?.('waiting '+v.readyState+' '+v.networkState+' '+v.currentTime+' '+v.seeking)
   finishPrime()
  }},5000)
 }
 syncPlayButton()
 if(stream){
  paintStandby(x)

 }
 sources=[];embedded=[];loadTracks();inspectMovie(f,x);apply();wake()
}
function requestPlay(){
 const id=session
 v.play().catch(e=>{if(id===session&&current&&e.name==='NotAllowedError')notice('请点击播放')})
}
function play(){
 if((standby||restoring)&&current){
  if(pending?.id===session&&pending.x===current&&performance.now()-pending.at<350)return
  return openMovie(current)
 }
 requestPlay()
}
function toggle(){if(priming)finishPrime();if(v.paused)play();else v.pause()}
function checkpoint(){
 if(scrub||standby||restoring||!current||!v.readyState||v.seeking||v.readyState<2)return
 const priorPos=current.pos,priorDone=current.done
 current.pos=v.ended?0:v.currentTime;current.done=v.ended||!!current.manualDone
 if(priorPos!==current.pos||!!priorDone!==current.done)window.lanMark?.(current)
 localStorage.setItem('lastVideo',current.uri)
 localStorage.setItem('playhead',JSON.stringify([current.uri,current.pos]))
 save()
}
function leave(switching=false){
 if(!current)return
 finishPrime();session++;strip=[]
 if(!switching&&!standby)snapshot()
 checkpoint();stopStill();restoring=false;seekReveal=null
 resetFaces();clearPreview();current=null;token++;inspection++;cancelGesture();v.pause()
 v.onresize=v.onloadeddata=v.oncanplay=v.onloadedmetadata=v.onerror=null
 if(!switching){alignVideo();followSystemLight()}
 for(const m of switching?[thumb]:[v,thumb]){
  if(m.hasAttribute('src')){m.removeAttribute('src');m.load()}
 }
 if(url?.startsWith('blob:'))URL.revokeObjectURL(url)
 url=null
 sources=[];subs=[];bullets=[];resetDan();$('caption').textContent=''
 if(!switching){stage.hidden=true;drawer(true)}
}
function updateDeviceStatus(){
 if(stage.hidden||document.hidden)return
 const now=new Date()
 $('wallTime').textContent=String(now.getHours()).padStart(2,'0')+':'+String(now.getMinutes()).padStart(2,'0')
 const n=native?.battery?.()
 $('charge').textContent=n>=0&&n<=100?n+'%':''
}
setInterval(updateDeviceStatus,15000)
document.addEventListener('visibilitychange',updateDeviceStatus)
function wake(){
 updateDeviceStatus()
 stage.classList.remove('away');clearTimeout(hideTimer)
 if(!opt.pin&&!v.paused)hideTimer=setTimeout(()=>{if($('shade').hidden&&!gesture&&!scrub&&!document.querySelector('.ratePicker:not([hidden])'))stage.classList.add('away')},3200)
}
function hud(s){clearTimeout(hudTimer);$('hud').hidden=false;$('hud').textContent=s;hudTimer=setTimeout(()=>$('hud').hidden=true,1000)}
function progress(){
 if(current)skipParts()
 if(standby||restoring&&!v.readyState)return paintStandby(current)
 $('thin').style.transform='scaleX('+(v.currentTime/v.duration||0)+')'
 if(!scrub)$('seek').value=1000*v.currentTime/v.duration||0
 $('seek').style.setProperty('--played',$('seek').value/10+'%');$('now').textContent=clock(v.currentTime);$('end').textContent=clock(v.duration)
 if(Date.now()-savedAt>1000){savedAt=Date.now();checkpoint()}
}
v.ontimeupdate=progress
function syncPlayButton(){
 $('play').innerHTML='<svg width="24" height="24" viewBox="0 0 24 24"><path fill="currentColor" d="'+(priming||v.paused?'M6 3L21 12L6 21Z':'M5 4H10V20H5ZM14 4H19V20H14Z')+'"/></svg>'
}
v.onplay=v.onpause=()=>{
 syncPlayButton();wake();tick();if(v.paused)checkpoint()
}
v.onratechange=()=>{if(engine)engine.delay=opt.delay}
v.onseeked=()=>{
 seekReveal?.()
 if(scrub&&scrub.prepared!=null&&Math.abs(scrub.time-v.currentTime)<.12){
  try{
   const c=document.createElement('canvas');c.width=320;c.height=Math.round(320*v.videoHeight/v.videoWidth)
   c.getContext('2d').drawImage(v,0,0,c.width,c.height)
   scrub.key='decoded';framePending=null;showPreview(c.toDataURL('image/jpeg',.78))
  }catch{}
 }
 if(!scrub){resetDan();tick();checkpoint()}
}
function nextInFolder(x,delta=1){
 const items=library.filter(a=>!a.hidden&&a.root===x.root&&a.path===x.path)
 items.sort((a,b)=>a.name.localeCompare(b.name,'zh',{numeric:true}))
 const index=items.indexOf(x)
 return index<0?null:items[index+delta]
}
v.onended=async()=>{
 if(!current||!v.ended||opt.loop)return
 checkpoint();wake()
 const next=nextInFolder(current)
 if(!next)return hud('播放完毕')
 if(local.has(next.uri))return openMovie(next,true)
 if(!native)return hud('播放完毕')
 try{
  startMovie(next,restoredSource(next),true,true)
 }catch{notice('无法打开下一部视频')}
}
window.suspendVideo=()=>{if(current){cancelGesture();v.pause();checkpoint();if(!restoring&&!standby)snapshot()}}
let resumeTimer
document.onvisibilitychange=()=>{
 clearTimeout(resumeTimer)
 if(document.hidden){window.suspendVideo();return}
 if(!native||opt.scanStart===false||(!roots.length&&!opt.deviceScan))return
 async function refresh(){
  if(document.hidden)return
  if(selection||removing||busy)return void(resumeTimer=setTimeout(refresh,1200))
  const restore=$('home').hidden?null:shelfAnchor([])
  await scanRoots()
  if(opt.deviceScan&&native.videoAccess)await scanDevice(true)
  if(restore&&!$('home').hidden)restore()
 }
 resumeTimer=setTimeout(refresh,1200)
}
window.addEventListener('pagehide',window.suspendVideo)
$('play').onclick=toggle;$('exit').onclick=()=>drawer(true)
$('pin').onclick=()=>{
 opt.pin=!opt.pin;save();syncPin();wake();hud(opt.pin?'控件常驻':'自动隐藏')
}
function syncPin(){
 $('pin').classList.toggle('active',opt.pin)
 $('pin').setAttribute('aria-pressed',String(opt.pin))
}
function apply(){
 layoutVideo()
 syncPin()
 v.playbackRate=opt.rate;v.loop=opt.loop
 $('speed').textContent=opt.rate+'×';$('skip').textContent='±'+opt.skip+'s'
 $('cc').classList.toggle('active',opt.captions)
 $('dm').classList.toggle('active',opt.show)
 stage.classList.toggle('normal',!opt.tablet)
 stage.style.setProperty('--sub',subs.length?Math.ceil(opt.font*2.5+6)+'px':'0px')
 $('caption').style.fontSize=opt.font+'px'
 $('dan').style.fontSize=opt.size+'px';$('dan').style.opacity=opt.opacity/100
 resetDan();tick();wake()
}
function jump(n){if(standby)return seekStill((current.pos||0)+n);if(v.duration){v.currentTime=Math.max(0,Math.min(v.duration,v.currentTime+n));hud((n>0?'+':'')+n+' 秒');wake()}}
function adjust(id,k,rates,onTap){
 const count=rates.length
 const locked=()=>k==='skip'&&localStorage.getItem('sliderLocked:skip')==='1'
 function set(i){if(locked())return;opt[k]=rates[i];apply();save()}
 if(!rates.includes(opt[k]))opt[k]=k==='rate'?1:10
let speedTouch=null,swallowSpeed=false;
const speedKey=$(id), reduced=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;
const ratePicker=el(document.body,'div');ratePicker.className='ratePicker';
ratePicker.hidden=true;ratePicker.id=id+'Options'
function placePicker(){
 const b=speedKey.getBoundingClientRect(),step=Math.min(38,Math.floor((b.top-24)/count))
 ratePicker.style.setProperty('--step',step+'px')
 ratePicker.style.left=Math.max(8,Math.min(innerWidth-90,b.left+b.width/2-41))+'px'
 ratePicker.style.top=(b.top-step*count-18)+'px'
 ratePicker.hidden=false
 window.refreshLens?.(ratePicker)
 return step
}
const rateItems=rates.map(n=>el(ratePicker,'div',k==='show'?(n?'开启':'关闭'):n+(k==='rate'?'×':'s')));
rateItems.forEach((item,i)=>item.onclick=()=>{set(i);cancelRate();wake()})
speedKey.ontouchstart=e=>{
 if(locked()){cancelRate();return}
 ratePicker.classList.remove('interactive')
 wake();swallowSpeed=false;ratePicker.hidden=true;
 speedTouch=current&&e.touches.length===1?{y:e.touches[0].clientY,index:rates.indexOf(opt[k]),drag:false}:null
};
function speedMove(t){
 const g=speedTouch;if(!g)return;
 if(!g.drag){
  if(Math.abs(g.y-t.clientY)<8)return;
  g.drag=true;g.startIndex=g.index;
  g.step=placePicker()
 }
 const dy=g.y-t.clientY;
 // Keep the starting rate under control even when the screen clips the list.
 const spacing=dy<0?Math.min(g.step,Math.max(12,(innerHeight-g.y-8)/Math.max(1,g.startIndex))):g.step;
 const relative=k==='show'?(dy>=9?1:dy<=-9?0:g.startIndex):g.startIndex+Math.round(dy/spacing);
 g.index=Math.max(0,Math.min(count-1,relative));
 if(g.drawn!==g.index){
  ratePicker.style.setProperty('--shift',((count-1-g.index)*g.step)+'px');
  rateItems.forEach((item,i)=>item.classList.toggle('chosen',i===g.index));
  if(g.drawn!==undefined&&speedKey.animate&&!reduced())speedKey.animate([{transform:'scale(.94)'},{transform:'scale(1)'}],{duration:155});
  g.drawn=g.index
 }
}
function cancelRate(){speedTouch=null;ratePicker.hidden=true}
speedKey.addEventListener('touchmove',e=>{
 if(!speedTouch||e.touches.length!==1){cancelRate();return}
 e.preventDefault();speedMove(e.touches[0])
},{passive:false});
speedKey.ontouchend=e=>{
 if(speedTouch&&e.changedTouches.length)speedMove(e.changedTouches[0]);
 if(speedTouch&&speedTouch.drag){
  swallowSpeed=true;if(e.cancelable)e.preventDefault();
  if(current&&speedTouch.index!==rates.indexOf(opt[k]))set(speedTouch.index)
  if(k==='show')hud(opt.show?'弹幕已开启':'弹幕已关闭')
 }
 cancelRate()
};
speedKey.ontouchcancel=cancelRate;

 speedKey.onclick=e=>{
  if(locked()){cancelRate();hud('快进快退已锁定');return}
  if(swallowSpeed&&e.detail){swallowSpeed=false;return}
  wake()
  if(onTap)return onTap()
  const index=rates.indexOf(opt[k])
  ratePicker.classList.add('interactive')
  ratePicker.style.setProperty('--shift',(count-1-index)*placePicker()+'px')
  rateItems.forEach((item,i)=>item.classList.toggle('chosen',i===index))
 }
}
const skips=[1,2,3,5,8,10]
adjust('speed','rate',[1,1.25,1.5,1.75,2,3])
adjust('skip','skip',skips)
$('more').onclick=mainControls
function expandSection(title,build){
 const section=el(sheet,'details');section.className='inlineSection'
 const key='section:'+title
 section.open=load(key,true)
 const remember=open=>{try{localStorage.setItem(key,JSON.stringify(open))}catch{}}
 el(section,'summary',title)
 section.ontoggle=()=>remember(section.open)
 const body=el(section,'div')
 build(body)
 return section
}
function switchGrid(...inputs){
 const group=el(sheet,'div')
 group.className='switchGrid'
 for(const i of inputs)group.append(i.parentElement)
}
function backgroundOptions(host,id,key,symbol,update){
 const options=el(host,'div');options.id=id;options.className='backgroundOptions'
 for(const [mode,label] of [['off','关闭'],['solid','纯色'],['blur','高斯模糊'],['soft','柔和模糊'],['glass','液态玻璃']]){
  const b=el(options,'button');b.dataset.mode=mode
  el(b,'span',symbol).setAttribute('aria-hidden','true');b.append(label)
  b.setAttribute('aria-pressed',String(opt[key]===mode))
  b.onclick=()=>{
   opt[key]=mode;if(key==='dockBackground')syncDockFrame();save();update(mode)
   for(const item of options.children)item.setAttribute('aria-pressed',String(item===b))
  }
 }
}
function mainControls(){
 panel('主控设置');deviceModeControl();extraControls()
 const pin=setting('pin','悬浮控件常驻')
 pin.addEventListener('change',()=>{syncPin();wake()})
 switchGrid(pin,setting('loop','单片循环'))
 const subtitlesSection= expandSection('主控背景',host=>backgroundOptions(host,'dockStyles','dockBackground','▶︎',()=>{layoutVideo();window.refreshDock()}))
 expandSection('界面设置',appearancePanel)

 setting('hold','长按倍速',1.25,4,.25)
 setting('skip','快进快退',0,skips.length-1)
 if(window.VideoLan&&!VideoLan.canWriteLight())action('授权同步设备亮度',()=>VideoLan.allowLight())
 splitPreferences(subtitlesSection)

}
let gesture,scrub,tap,holdTimer,previewTimer,stripResume=0
const thumb=$('thumb')
const frame=$('frame')
let frameBusy=false,framePending=null,frameCache=new Map(),releaseTimer
function clearPreview(){
 clearTimeout(releaseTimer);clearTimeout(previewTimer)
 frameCache.clear();framePending=null
 if(native&&current&&!frameBusy)read(current.uri,0,-1,-8).catch(()=>{})
}
function showPreview(src){
 frame.src=src;frame.hidden=false;thumb.hidden=true
}
function requestFrameAt(time,fine){
 if(!scrub)return
 const key=(fine?'f':'k')+Math.round(time*(fine?10:3))
 scrub.key=key
 if(frameCache.has(key)){framePending=null;showPreview(frameCache.get(key));return}
 framePending={time,key,fine}
 nextFrame()
}
function webPreview(time){
 if(!scrub)return
 if(!thumb.src){thumb.muted=true;thumb.src=url}
 if(thumb.readyState>=1&&!thumb.seeking)thumb.currentTime=time
}
function drawThumb(){
 if(!scrub||thumb.readyState<2)return
 if(frame.hidden)thumb.hidden=false
 if(Math.abs(thumb.currentTime-scrub.time)>.12&&!thumb.seeking)thumb.currentTime=scrub.time
}
thumb.onloadedmetadata=()=>{if(scrub)thumb.currentTime=scrub.time}
thumb.onseeked=thumb.onloadeddata=drawThumb
async function nextFrame(){
 if(frameBusy||!scrub||framePending==null)return
 const request=scrub,{time,key,fine}=framePending
 framePending=null
 if(!native||request.fallback)return webPreview(time)
 frameBusy=true
 const fallback=setTimeout(()=>{if(scrub===request&&frame.hidden&&!standby)webPreview(scrub.time)},240)
 try{
  const data=await read(current.uri,Math.round(time*1000000),fine?1:0,-8)
  if(scrub!==request)return
  if(!data)throw Error('no frame')
  const image=new Image()
  image.src='data:image/jpeg;base64,'+data
  await image.decode()
  if(scrub===request){
   if(frameCache.size>=48)frameCache.delete(frameCache.keys().next().value)
   frameCache.set(key,image.src)
   if(request.key===key||!fine&&request.key!=='decoded'&&framePending&&(frame.hidden||Math.abs(time-request.time)<1))showPreview(image.src)
  }
 }catch{
  if(scrub===request){request.fallback=true;frame.hidden=true;webPreview(scrub.time)}
 }finally{
  clearTimeout(fallback);frameBusy=false
  if(framePending!=null)nextFrame()
 }
}
function preview(time){
 const d=standby?current?.duration:v.duration
 if(!Number.isFinite(d)||!current)return
 if(!scrub){
  scrub={resume:!v.paused,origin:v.currentTime};v.pause()
  thumb.hidden=frame.hidden=true
 }
 scrub.time=Math.max(0,Math.min(d,time))
 $('preview').hidden=false;$('target').textContent=clock(scrub.time)+' / '+clock(d)
 $('seek').value=1000*scrub.time/d;$('seek').style.setProperty('--played',$('seek').value/10+'%')
 clearTimeout(releaseTimer);clearTimeout(previewTimer)
 const at=Math.min(scrub.time,Math.max(0,d-.05))
 nearestPreview(at)
 requestFrameAt(at,false)
 const prepare=()=>{
  if(!scrub||standby||Math.abs(v.currentTime-at)<=.03)return
  scrub.requested=performance.now()
  scrub.prepared=at
  v.currentTime=at
 }
 if(!v.seeking&&(!scrub.requested||performance.now()-scrub.requested>=125))prepare()
 previewTimer=setTimeout(()=>{
  if(!scrub)return
  if(standby)return requestFrameAt(at,true)
  // Let the primary decoder seek before release, instead of waiting for a second decode.
  prepare()
 },45)
}
function finish(commit){
 if(!scrub)return
 clearTimeout(previewTimer);previewTimer=null;framePending=null
 if(native)releaseTimer=setTimeout(()=>{if(!scrub&&current&&!frameBusy)read(current.uri,0,-1,-8).catch(()=>{})},12000)
 const s=scrub;scrub=null;$('preview').hidden=true
 if(commit){
  if(standby)seekStill(s.time)
  else if(s.prepared==null||Math.abs(s.prepared-s.time)>.055)v.currentTime=s.time
 }else if(s.prepared!=null&&current)v.currentTime=s.origin
 stripResume=performance.now()+700
 if(s.resume&&current)play()
 if(!v.seeking&&!standby&&current){resetDan();tick();checkpoint()}
 wake()
}
const meter=$('levelMeter'),meterValue=meter.querySelector('strong'),meterFill=meter.querySelector('i')
let meterTimer
function showLevel(axis,value){
 clearTimeout(meterTimer)
 $('hud').hidden=true
 meter.style.color=value>.17?'#414148':'white'
 meterValue.style.color='white'
 meter.className=axis+' visible'
 meterValue.textContent=Math.round(value*100)+'%'
 meterFill.style.transform='scaleY('+value+')'
}
function hideLevel(delay=0){
 clearTimeout(meterTimer)
 meterTimer=setTimeout(()=>meter.classList.remove('visible'),delay)
}
function cancelGesture(){
 hideLevel()
 clearTimeout(holdTimer);clearTimeout(tap?.timer);tap=gesture=null
 finish(false);v.playbackRate=opt.rate;$('hud').hidden=true
}
const seek=$('seek')
function seekAt(e){const r=seek.getBoundingClientRect();preview((standby?current.duration:v.duration)*(e.clientX-r.left)/r.width)}
seek.onpointerdown=e=>{e.preventDefault();seek.setPointerCapture(e.pointerId);seekAt(e)}
seek.onpointermove=e=>{if(seek.hasPointerCapture(e.pointerId))seekAt(e)}
seek.onpointerup=()=>finish(true);seek.onpointercancel=()=>finish(false)
const touch=$('touch')
let temporaryLight=false
function followSystemLight(){
 temporaryLight=false
 native?.brightness?.('-1')
}
document.addEventListener('visibilitychange',followSystemLight)
function commitLight(){
 if(!window.VideoLan)return
 if(VideoLan.commitLight(Math.round(opt.light*255))){followSystemLight();return}
 temporaryLight=true
 if(!VideoLan.canWriteLight()&&!opt.lightAsked){
  opt.lightAsked=true;save()
  panel('同步设备亮度')
  el(sheet,'p','允许黑边可调播放器修改系统设置后，滑动亮度会同步到设备。暂不授权时只调节播放窗口。')
  action('前往授权',()=>VideoLan.allowLight())
  action('暂不授权',()=>{})
 }else notice('仅调节当前窗口亮度')
}
function setLight(value){
 opt.light=Math.max(.02,Math.min(1,value))
 if(native?.brightness)native.brightness(String(opt.light))
 else v.style.setProperty('--light',opt.light)
}
touch.onpointerdown=e=>{
 if(!e.isPrimary)return
 touch.setPointerCapture(e.pointerId)
 gesture={x:e.clientX,y:e.clientY,pos:standby?current.pos:v.currentTime}
 holdTimer=setTimeout(()=>{if(!gesture||gesture.axis)return;gesture.held=true;gesture.paused=v.paused;v.playbackRate=opt.hold;play();hud(opt.hold+'× 快进')},400)
}
touch.onpointermove=e=>{
 if(!gesture||gesture.held||!e.isPrimary)return
 const g=gesture,dx=e.clientX-g.x,dy=g.y-e.clientY
 if(!g.axis){
  if(Math.max(Math.abs(dx),Math.abs(dy))<10)return
  clearTimeout(holdTimer);clearTimeout(tap?.timer);tap=null
  g.axis=Math.abs(dx)>=Math.abs(dy)?'seek':g.x<innerWidth/2?'light':'sound'
  if(g.axis==='light'){
   const level=temporaryLight?-1:window.VideoLan?.brightness?.()
   g.base=level>=0?level/255:opt.light??.55
  }
  if(g.axis==='sound'){
   g.max=native?.volume?.(-2)||-1
   g.last=g.max>0?native.volume(-1):-1
   if(g.last<0)g.max=-1
   g.base=g.max>0?g.last/g.max:v.volume
  }
 }
 if(g.axis==='seek')return preview(g.pos+dx/innerWidth*Math.min(240,standby?current.duration:v.duration))
 let n=Math.max(0,Math.min(1,g.base+dy/(innerHeight*.65)))
 if(g.axis==='light'){setLight(n);n=opt.light}
 else if(g.max>0){
  const level=Math.round(n*g.max)
  if(level!==g.last){g.last=level;native.volume(level)}
 }else v.volume=n
 showLevel(g.axis,n)
}
touch.onpointercancel=()=>{if(gesture?.axis==='light')followSystemLight();cancelGesture()}
touch.onpointerup=e=>{
 if(!gesture||!e.isPrimary)return
 clearTimeout(holdTimer);const g=gesture;gesture=null
 if(g.held){v.playbackRate=opt.rate;if(g.paused)v.pause();$('hud').hidden=true;return}
 if(scrub)return finish(true)
 if(g.axis){hideLevel(650);if(g.axis==='light')commitLight();return}
 const edge=Math.min(130,innerWidth*.135),zone=g.x<edge?0:g.x>innerWidth-edge?2:1
 if(tap&&tap.zone===zone){
  clearTimeout(tap.timer);tap=null
  if(zone===1)toggle();else jump(zone===0?-opt.skip:opt.skip)
 }else{
  clearTimeout(tap?.timer)
  tap={zone,timer:setTimeout(()=>{tap=null;if(opt.pin||stage.classList.contains('away'))wake();else stage.classList.add('away')},275)}
 }
}

let kind
function pickTrack(k){kind=k;choose('side')}
$('side').onchange=e=>{
 const x=current
 if(!x)return
 if(kind==='online'){
  const f=e.target.files[0];if(!f)return
  const uri=native?native.sourceAt(0):f.name+f.size
  local.set(uri,f);return importOnline([{uri,name:f.name,size:f.size}])
 }
 if(kind==='sub'){x.subChoice='external';opt.captions=true}
 const list=Array.from(e.target.files,(f,i)=>{
  const uri=native?native.sourceAt(i):f.name+f.size
  local.set(uri,f);return {uri,name:f.name,size:f.size,kind}
 })
 if(list.length){
  if(kind==='sub')x.tracks=x.tracks.filter(t=>t.kind!=='sub')
  for(const f of kind==='sub'?list.slice(0,1):list)if(!x.tracks.some(t=>t.uri===f.uri&&t.kind===kind))x.tracks.push(f)
  save();loadTracks(true)
 }
}
async function textOf(f){
 let bytes
 if(f.size>64*1024*1024)throw Error('文件超过 64 MB')
 if(local.has(f.uri))bytes=new Uint8Array(await local.get(f.uri).arrayBuffer())
 else{
  bytes=new Uint8Array(f.size)
  for(let i=0;i<f.size;){
   const data=await read(f.uri,i,Math.min(262144,f.size-i))
   if(!data)throw Error('无法读取文件')
   const chunk=Uint8Array.from(atob(data),c=>c.charCodeAt(0))
   bytes.set(chunk,i);i+=chunk.length
  }
 }
 if(bytes[0]===255&&bytes[1]===254)return new TextDecoder('utf-16le').decode(bytes)
 try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{return new TextDecoder('gb18030').decode(bytes)}
}
async function loadTracks(report=false){
 const id=++token,x=current
 onlineRows={};restoreOnline(x,id)
 sources=[];external=[];subs=[];$('caption').textContent='';filterDan()
 let failed=0
 for(const f of x.tracks){
  try{
   const text=await textOf(f)
   if(id!==token)return
   if(f.kind==='sub'){
    external=cues(text);subs=external;let max=0
    for(const c of subs)c.max=max=Math.max(max,c.b)
    if(!subs.length)failed++
   }else{
    const rows=parseDan(text)
    if(!rows.length)failed++
    sources.push(rows)
   }
  }catch{failed++}
 }
 if(id!==token)return
 selectSub();filterDan()
 if(failed)notice(failed+' 个文件无法解析或需要重新授权')
 else if(report)notice('已载入 '+subs.length+' 条字幕、'+bullets.length+' 条弹幕')
}
function filterDan(){
 const words=opt.words.concat(current?.episodeWords||[]).map(w=>simplify(w.trim())).filter(Boolean)
 bullets=mergedDan(current,sources.flat(),onlineRows).filter(b=>!blocked(b.s,words,opt.fuzzy)).sort((a,b)=>a.t-b.t);apply()
}
function trackList(k){
 for(const f of (current.tracks||[]).filter(f=>f.kind===k))action('移除 · '+f.name,()=>{if(f.auto)(current.ignoredSides??=[]).push(f.uri);current.tracks=current.tracks.filter(a=>a!==f);save();loadTracks()})
}
function updateSubCounts(){
 for(const btn of sheet.querySelectorAll('[data-sub]')){
  const i=+btn.dataset.sub,t=embedded[i]
  if(t)btn.textContent='内嵌 · '+t.name+(inspecting?'（读取中）':'')+(selected===i?'  ✓':'')
 }
}
let previewPointer=null,previewRow=null,placementFrame=0
function queuePlacement(){
 if(!placementFrame)placementFrame=requestAnimationFrame(()=>{placementFrame=0;layoutVideo()})
}
function endCuePreview(){
 if(!previewRow)return
 previewRow.classList.remove('liveSlider')
 previewRow=null;previewPointer=null
 stage.classList.remove('cuePreview','framePreview')
 $('shade').classList.remove('cuePreview')

}
function previewSlider(input,key){
 const row=input.parentElement
 row.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||input.disabled||e.target.closest('button'))return
  const box=input.getBoundingClientRect()
  if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)return
  previewPointer=e.pointerId;previewRow=row
  row.classList.add('liveSlider')
  stage.classList.toggle('framePreview',key==='frameX'||key==='frameY'||key==='lift')
  stage.classList.add('cuePreview')
  $('shade').classList.add('cuePreview')
 
 })
 for(const name of ['pointerup','pointercancel','lostpointercapture'])
  row.addEventListener(name,e=>{if(e.pointerId===previewPointer)endCuePreview()})
}
window.addEventListener('blur',endCuePreview)
function sidePicker(key,title,choices){
 const section=el(sheet,'div');section.id=key
 el(section,'h4',title)
 const bar=el(section,'div');bar.className='themeSwitch'
 for(const [value,name] of choices){
  const b=el(bar,'button',name);b.dataset.side=value
  b.onclick=()=>{opt[key]=value;save();apply()}
 }
}
$('cc').onclick=subtitlePanel
function subtitlePanel(){
 if(!current)return
 panel('字幕设置')
 const captions=setting('captions','显示字幕')
 captions.oninput=()=>{
  opt.captions=captions.checked
  if(current.subChoice==='off')delete current.subChoice
  save();selectSub();apply()
 }
 switchGrid(captions,setting('styled','ASS 字体与特效'))
 el(sheet,'h4','双语显示')
 const languages=el(sheet,'div');languages.className='themeSwitch';languages.id='languages'
 for(const [key,title] of [['both','双语'],['zh','仅中文'],['other','仅外语']]){
  const b=el(languages,'button',title)
  b.classList.toggle('active',key===opt.language)
  b.onclick=()=>{
   opt.language=key;save();selectSub()
   for(const item of languages.children)item.classList.toggle('active',item===b)
  }
 }

 const band=setting('blackBand','黑边字幕')
 band.id='blackBand'
 sidePicker('cueSide','字幕位置',[['top','顶部黑边'],['bottom','底部黑边']])
 const position=setting('cueY','上下位置',0,100)
 position.id='cueY'


 layoutVideo()
 const backgroundTitle=el(sheet,'h4','字幕背景')
 backgroundOptions(sheet,'cueStyles','cueBackground','字',mode=>stage.dataset.cue=mode)
 const select=(key,name)=>action(name+(selected===key?'  ✓':''),()=>{current.subChoice=key;opt.captions=true;save();selectSub()})

 embedded.forEach((t,i)=>select(i,t.name).dataset.sub=i)
 updateSubCounts()
 if(subIssue)el(sheet,'p',subIssue)
 if(external.length)select('external','外挂字幕')
 if(!embedded.length)el(sheet,'p',inspecting?'正在识别内嵌字幕…':'未检测到可用的内嵌文本字幕')
 action('重新读取内嵌字幕',()=>{posterStore('delete','sub18:'+current.uri);inspectMovie(local.get(current.uri)||url,current)})
 action('导入字幕 · SRT / VTT / ASS / SSA',()=>pickTrack('sub'))
 el(sheet,'button','匹配字幕和弹幕文件夹').onclick=()=>{sideTarget=current;choose('folder')}
 setting('font','普通字幕字号',14,42)
 setting('delay','延迟（秒）',-15,15,.1)
 trackList('sub');splitPreferences(backgroundTitle)
}
adjust('dm','show',[false,true],danMenu)
function danMenu(){
 panel('弹幕 · '+bullets.length+' 条')
 el(sheet,'button','在线弹幕与来源管理  ›').onclick=onlinePanel
 el(sheet,'button','匹配字幕和弹幕文件夹').onclick=()=>{sideTarget=current;choose('folder')}
 action('追加文件 · XML / JSON / ASS',()=>pickTrack('dan'))
 const show=setting('show','显示弹幕'),below=setting('danBelow','仅黑边显示弹幕')
 below.id='danBelow';switchGrid(show,below)
 sidePicker('danSide','弹幕位置',[['auto','自动'],['top','顶部黑边'],['bottom','底部黑边']])
 layoutVideo()
 setting('opacity','不透明度 %',10,100);setting('size','字号',12,48)
 setting('duration','横穿屏幕（秒）',2,16);setting('area','显示区域 %',10,100);setting('limit','同屏上限',1,150)
 const timing=setting('offset','延迟（秒）',-30,30,.1)
 switchGrid(setting('scroll','滚动'),setting('top','顶部类弹幕'),setting('bottom','底部类弹幕'),setting('colors','彩色'))
 el(sheet,'button','屏蔽词设置  ›').onclick=wordMenu
 trackList('dan')
 splitPreferences(timing.closest('label'))
}

function wordMenu(){
 panel('屏蔽词')
 const back=el(sheet.firstChild,'button','‹ 弹幕')
 back.onclick=()=>$('dm').click()
 sheet.firstChild.prepend(back)
 back.style.cssText='width:auto;padding:4px 10px;min-height:32px;border-radius:16px'
 const fuzzy=setting('fuzzy','模糊匹配')
 fuzzy.onchange=()=>{window.lanFuzzy();save();filterDan()}
 const episode=current
 let words=opt.words
 const scope=el(sheet,'div');scope.className='themeSwitch'
 const globalTab=el(scope,'button','全局'),localTab=el(scope,'button','仅本集')
 globalTab.classList.add('active')
 localTab.disabled=!episode
 function choose(local){
  words=local?(episode.episodeWords??=[]):opt.words
  globalTab.classList.toggle('active',!local)
  localTab.classList.toggle('active',local)
  refresh()
 }
 globalTab.onclick=()=>choose(false)
 localTab.onclick=()=>choose(true)
 const row=el(sheet,'div');row.className='wordEntry'
 const input=el(row,'input');input.type='text';input.placeholder='输入要屏蔽的词'
 const add=el(row,'button','添加'),list=el(sheet,'div')
 list.className='wordList'
 function commit(word,enabled){
  window.lanWord(localTab.classList.contains('active')?episode:null,word,enabled)
  save();filterDan();choose(localTab.classList.contains('active'))
 }
 function refresh(){
  list.replaceChildren()
  words.forEach((word,i)=>{
   const chip=el(list,'button',word+'  ×')
   chip.setAttribute('aria-label','移除 '+word)
   chip.onclick=()=>{commit(word,false)}
  })
 }
 add.onclick=()=>{
  const word=input.value.trim()
  if(!word)return
  if(!words.includes(word)){commit(word,true)}
  input.value='';input.focus()
 }
 input.maxLength=128
 list.addEventListener('filtersChanged',()=>{fuzzy.checked=opt.fuzzy;choose(localTab.classList.contains('active'))})
 input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)add.click()}
 refresh()
}
function isPhoneWidth(dp){return dp>0&&dp<600}
function phonePlayer(){
 if(opt.deviceMode==='phone'||opt.deviceMode==='tablet')return opt.deviceMode==='phone'
 const dp=native?.deviceWidthDp?.()
 return isPhoneWidth(dp||Math.min(innerWidth,innerHeight))
}
function deviceModeControl(){
 const title=el(sheet,'h4')
 const row=el(sheet,'div');row.className='themeSwitch'
 function updateMode(){
  title.textContent='设备模式 · 当前为'+(phonePlayer()?'手机':'平板')
  for(const b of row.children){
   const selected=b.dataset.mode===(opt.deviceMode||'auto')
   b.classList.toggle('active',selected);b.setAttribute('aria-pressed',String(selected))
  }
 }
 for(const [mode,name] of [['tablet','平板'],['phone','手机'],['auto','自动']]){
  const b=el(row,'button',name);b.dataset.mode=mode
  b.onclick=()=>{
   opt.deviceMode=mode;save()
   document.body.classList.toggle('phone',phonePlayer())
   updateMode();width();alignVideo()
   mainControls()
   if(current)layoutVideo()
  }
 }
 updateMode()
}
function rotationControl(){
 el(sheet,'h4','屏幕旋转')
 const group=el(sheet,'div');group.className='themeSwitch';group.id='rotationMode'
 group.setAttribute('role','group');group.setAttribute('aria-label','屏幕旋转')
 const note=el(sheet,'p');note.className='rotationHelp'
 for(const [mode,title] of [['auto','自动'],['manual','手动']]){
  const b=el(group,'button',title);b.dataset.rotation=mode
  b.onclick=()=>{
   if((opt.rotationMode||'auto')===mode)return
   if(mode==='manual')opt.manualWide=innerWidth>innerHeight
   opt.rotationMode=mode;opt.rotationLocked=false
   syncRotation();save()
  }
 }
 function syncRotation(){
  const manual=opt.rotationMode==='manual'
  for(const b of group.children){
   const active=b.dataset.rotation===(manual?'manual':'auto')
   b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active))
  }
  note.textContent=manual?'点播放栏的旋转键切换横竖屏，横屏时可左右翻转。':'跟随设备方向，点播放栏的旋转锁可固定当前方向。'
  alignVideo()
 }
 syncRotation()
}
let requestedDirection=-1
function alignVideo(force=false){
 const manual=opt.rotationMode==='manual'
 const locked=!manual&&!!opt.rotationLocked
 const mode=!$('shade').hidden?1:manual?(opt.manualWide?2:3):locked?1:0
 if(!force&&requestedDirection===mode)return
 requestedDirection=mode
 const b=$('lock')
 b.classList.toggle('manualAxis',manual)
 b.classList.toggle('active',locked)
 b.setAttribute('aria-label',manual?(opt.manualWide?'切换到竖屏':'切换到横屏'):locked?'解除旋转锁定':'锁定屏幕旋转')
 b.title=b.getAttribute('aria-label')
 if(manual)b.removeAttribute('aria-pressed')
 else b.setAttribute('aria-pressed',String(locked))
 b.querySelector('.shackle').setAttribute('d',locked?'M9.4 11V9a2.6 2.6 0 0 1 5.2 0v2':'M9.4 11V9a2.6 2.6 0 0 1 5.2 0')
 native?.rotate?.([4,14,6,1][mode])
}
$('lock').onclick=()=>{
 if(opt.rotationMode==='manual'){
  opt.manualWide=!opt.manualWide
  hud(opt.manualWide?'横屏 · 可左右翻转':'竖屏')
 }else{
  opt.rotationLocked=!opt.rotationLocked
  hud(opt.rotationLocked?'已锁定当前方向':'自动旋转')
 }
 alignVideo();save()
}
// Follow the actual sheet lifetime, including dismissal and nested sheets.
new MutationObserver(()=>alignVideo()).observe($('shade'),{attributes:true,attributeFilter:['hidden']})
function installRotationSwipe(){
 const button=$('lock'),picker=el(document.body,'div')
 picker.className='ratePicker';picker.id='lockOptions';picker.hidden=true
 const items=[el(picker,'div'),el(picker,'div')]
 const title=m=>m==='manual'?'手动':'自动'
 let drag=null
 function cancel(){drag=null;picker.hidden=true}
 button.addEventListener('touchstart',e=>{
  cancel()
  if(e.touches.length!==1)return
  const mode=opt.rotationMode||'auto'
  drag={y:e.touches[0].clientY,mode,next:mode==='auto'?'manual':'auto',select:false}
  items[0].textContent=title(mode);items[1].textContent=title(drag.next)
  wake()
 })
 button.addEventListener('touchmove',e=>{
  if(!drag||e.touches.length!==1)return cancel()
  const dy=drag.y-e.touches[0].clientY
  if(picker.hidden&&dy<9)return
  e.preventDefault()
  if(picker.hidden){
   const b=button.getBoundingClientRect()
   picker.style.setProperty('--step','38px')
   picker.style.left=Math.max(8,Math.min(innerWidth-90,b.left+b.width/2-41))+'px'
   picker.style.top=Math.max(6,b.top-94)+'px'
   picker.hidden=false;window.refreshLens?.(picker)
  }
  drag.select=dy>=9
  picker.style.setProperty('--shift',drag.select?'0px':'38px')
  items.forEach((item,i)=>item.classList.toggle('chosen',i===Number(drag.select)))
 },{passive:false})
 button.addEventListener('touchend',e=>{
  if(!drag||picker.hidden)return cancel()
  if(e.cancelable)e.preventDefault()
  const mode=drag.select?drag.next:null
  cancel()
  if(!mode)return
  if(mode==='manual')opt.manualWide=innerWidth>innerHeight
  opt.rotationMode=mode;opt.rotationLocked=false
  alignVideo();save();wake();hud(title(mode)+'旋转')
 },{passive:false})
 button.addEventListener('touchcancel',cancel)
}
installRotationSwipe()
alignVideo()
window.readerBack=()=>{if(!$('shade').hidden){const back=sheet.querySelector('.cancelClear')||sheet.querySelector('.sheetBack');if(back)back.click();else closeSheet()}else if(selection)selectMode(null);else if($('home').hidden)drawer(true);else if(path)goHome();else if(current)drawer(false);else goHome()}
function updateDrawerSpace(){
 const inset=current?$('dock').offsetHeight+parseFloat(getComputedStyle($('dock')).bottom)+6:0
 document.documentElement.style.setProperty('--drawer-inset',inset+'px')
}
new ResizeObserver(updateDrawerSpace).observe($('dock'))
function drawer(show){
 if(!show&&selection)selectMode(null)
 updateDrawerSpace()
 if(show&&current){v.pause();checkpoint();if(temporaryLight)followSystemLight()}
 const veil=$('veil'),home=$('home')
 if(show){
  home.classList.add('moving');clearTimeout(home.motion)
  home.motion=setTimeout(()=>home.classList.remove('moving'),325)
  showSurface(veil);showSurface(home)
  $('done').hidden=!current;render()
 }else{
  home.classList.add('moving')
  dismiss(home,home,[{},{transform:'translateX(-103%)',opacity:.25}],230)
  dismiss(veil,veil,[{},{opacity:0}],230)
 }
}
$('done').onclick=$('veil').onclick=()=>{if(current)drawer(false)}
$('importMedia').onclick=imports
$('refresh').onclick=async()=>{
 if(!roots.length&&!opt.deviceScan)return imports()
 await scanRoots()
 if(opt.deviceScan)await scanDevice(false)
}
let resizeFrame
window.onresize=()=>{
 cancelAnimationFrame(resizeFrame)
 resizeFrame=requestAnimationFrame(()=>{
  const phone=phonePlayer()
  if(document.body.classList.contains('phone')!==phone){
   document.body.classList.toggle('phone',phone)
   width();alignVideo()
   if(!$('shade').hidden&&!dismissals.has($('shade'))){
    const title=sheet.querySelector('h3')?.textContent
    if(title==='主控设置')mainControls()
    else if(title==='字幕设置')subtitlePanel()
    else if(title==='视频架设置')shelfSettings()
    else if(title?.startsWith('弹幕 · '))$('dm').click()
   }
  }
  if(current)apply()
 })
}
document.oncontextmenu=e=>e.preventDefault()
let scanPending=false
function requestScan(){
 if(scanPending||busy)return notice('正在等待扫描')
 if(native.videoAccess()===2)return scanDevice(false)
 scanPending=true
 try{native.requestVideos()}catch{scanPending=false;notice('无法申请权限，可手动导入')}
}
window.videoPermissionResult=()=>{
 scanPending=false
 if(!native.videoAccess()){
  opt.deviceScan=false;save()
  return notice('未获得视频权限，仍可从 ＋ 手动导入')
 }
 scanDevice(false)
}
function mediaRows(rows){
 if(!Array.isArray(rows)||rows.length%4)throw Error('invalid media')
 const items=[],seen=new Set(opt.scanExcluded||[])
 const known=new Set(library.filter(x=>!x.device).map(x=>{
  let uri=x.uri
  try{uri=decodeURIComponent(uri)}catch{}
  const id=uri.match(/(?:video:|video\/media\/)(\d+)$/)
  return id?'id:'+id[1]:uri.split('/document/').pop().replace(/^primary:/,'')
 }))
 for(let i=0;i<rows.length;i+=4){
  const [id,name,size,folder]=rows.slice(i,i+4)
  const uri='content://media/external/video/media/'+id
  const path=(folder||'本地视频').replace(/\/+$/,'')+'/'
  if(!name||!Number(size)||seen.has(uri)||known.has('id:'+id)||known.has(path+name))continue
  seen.add(uri);items.push({uri,name,size:Number(size),device:true,path})
 }
 return items
}
async function scanDevice(quiet){
 if(busy)return
 const access=native.videoAccess()
 if(!access){if(!quiet)requestScan();return}
 busy=true
 try{
  if(!quiet)notice('正在扫描本机视频…')
  const items=mediaRows(JSON.parse(await read('',0,0,-12)))
  if(native.videoAccess()!==access)throw Error('changed')
  const found=new Set(items.map(x=>x.uri)),old=new Set(library.map(x=>x.uri))
  const added=items.filter(x=>!old.has(x.uri)).length
  opt.deviceScan=true
  if(access===2)library=library.filter(x=>!x.device||found.has(x.uri))
  merge(items)
  if(!quiet||added)notice((access===1?'仅限已授权视频 · ':'')+(quiet?'新增 '+added:'找到 '+items.length)+' 部视频')
 }catch{if(!quiet)notice('扫描失败，请检查视频权限或使用手动导入')}
 finally{busy=false}
}
document.body.classList.toggle('phone',phonePlayer())
initAppearance()
installExtras()
observeDanSize()
boot()
if(native?.videoAccess&&!load('scanIntro',false)){
 try{localStorage.setItem('scanIntro','true')}catch{}
 panel('扫描本机视频')
 el(sheet,'p','按文件夹整理系统媒体库中的视频。请在下一步允许访问全部视频以完成全机扫描。也可仅授权部分视频，或稍后从 ＋ 手动导入。').className='scanIntro'
 action('允许扫描',requestScan).classList.add('scanPrimary')
 action('暂不扫描',()=>{})
}else if(opt.scanStart&&native)setTimeout(async()=>{
 await scanRoots()
 if(opt.deviceScan&&native.videoAccess)await scanDevice(true)
},1800)



