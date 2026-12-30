'use strict'
let editing=false,showHidden=false
const expanded=new Set(),covers=new Map(),requests=new Map(),queue=[]
let generating=false
function paint(node,img){
 node.style.backgroundImage='url('+img+')'
 node.classList.add('pictured')
}
const specQueue=[]
let loadingSpec=false
async function coverRange(node,x){
 specQueue.push({node,x})
 if(loadingSpec)return
 loadingSpec=true
 while(specQueue.length){
  const {node,x}=specQueue.shift()
  if(!node.isConnected)continue
  const m=await inspectCard(x)
  const label=rangeName(m)
  if(node.isConnected&&label!=='SDR'&&label!=='未识别')el(node,'span',m.dolby?'DV':label).className='hdrMark'
 }
 loadingSpec=false
}
function cover(node,x){
 coverRange(node,x)
 node.className='poster';node.style.setProperty('--a','#393e56')
 const key=x.uri
 if(covers.has(key))return paint(node,covers.get(key))
 if(!requests.has(key)){requests.set(key,new Set());queue.push(x)}
 requests.get(key).add(node)
 pump()
}
async function pump(){
 if(generating)return
 generating=true
 while(queue.length){
  if(typeof scrub!=='undefined'&&(scrub||current&&(v.seeking||v.readyState<2)&&!standby&&$('home').hidden)){await new Promise(r=>setTimeout(r,250));continue}
  const x=queue.shift(),k=x.uri
  if(![...requests.get(k)].some(node=>node.isConnected)){requests.delete(k);continue}
  try{
   const cached=await getRecord('coverDV1:'+k)
   let img=cached?.size===x.size?cached?.data:null
   if(!img){
    {
     const raw=await read(k,current===x?framePosition(32):32000000,0,-11).catch(()=>null)||await read(k,0,0,-11)
     if(raw)img='data:image/jpeg;base64,'+raw
    }
    if(img&&library.includes(x))posterStore('put','coverDV1:'+k,{size:x.size,data:img})
   }
   if(img&&library.includes(x)){
    if(covers.size>300)covers.delete(covers.keys().next().value)
    covers.set(k,img)
    for(const node of requests.get(k))if(node.isConnected)paint(node,img)
   }
  }catch{}
  const nodes=requests.get(k)
  requests.delete(k)
  if(!library.includes(x)){
   const fresh=library.find(y=>y.uri===k)
   if(fresh)for(const node of nodes)if(node.isConnected)cover(node,fresh)
  }
 }
 generating=false
}
function width(){
 $('home').style.setProperty('--sidebar',(opt.width||50)+'vw')
}
function shelfSettings(){
 panel('视频架设置')
 setting('scanStart','启动时自动检索已授权目录')
 const group=(name,k,items)=>{
  el(sheet,'h4',name)
  const bar=el(sheet,'div');bar.className='themeSwitch'
  for(const [val,text] of items){
   const b=el(bar,'button',text);b.classList.toggle('active',opt[k]===val)
   b.onclick=()=>{opt[k]=val;save();render();shelfSettings()}
  }
 }
 const slider=(name,k,min,max,val,unit)=>{
  const l=el(sheet,'label',name),i=el(l,'input'),o=el(l,'output',val+unit)
  Object.assign(i,{type:'range',min,max,value:val})
  resetSlider(i,k==='width'?50:defaults[k],name,k==='width'?()=>{delete opt.width;width();save()}:null)
  i.oninput=()=>{opt[k]=+i.value;o.textContent=opt[k]+unit;save();if(k==='width')width();else render()}
 }
 group('排序方式','az',[[true,'按片名'],[false,'最近观看']])
 const manage=action(editing?'完成隐藏管理':'管理隐藏内容',()=>{editing=!editing;render()})
 manage.id='manage'
 for(const root of roots){
  el(sheet,'button','停止同步 · '+root.split('/').pop()).onclick=()=>{
   panel('停止同步？',shelfSettings)
   el(sheet,'p',root+' · 视频将从目录中移除，本地文件保留。')
   action('停止同步',()=>{
    if(current?.root===root)leave()
    roots=roots.filter(a=>a!==root);library=library.filter(x=>x.root!==root);save();render()
   })
  }
 }
 const divider=sheet.lastChild
 group('显示方式','list',[[false,'缩略图'],[true,'列表']])
 if(!opt.list)group('每行视频数','cols',[[0,'自动'],...[1,2,3,4,5,6].map(n=>[n,String(n)])])
 if(!phonePlayer()&&innerWidth>=480)slider('侧栏宽度','width',Math.ceil(32000/innerWidth),90,Math.round($('home').offsetWidth*100/innerWidth),'%')

 el(sheet,'p','系列预览使用按片名排序的第一部视频。已阅分组默认收起，仅在视频架内分类，不移动原文件。')
 splitPreferences(divider.nextSibling)
}
let drawnCurrent
function refreshShelf(){
 if(drawnCurrent!==current||!$('grid').childElementCount||!opt.az){render();return}
 const card=$('grid').querySelector('article.current')
 if(!card||!current)return
 if(current.done!==card.classList.contains('finished')){render();return}
 updateCard(card,current)
}
function updateCard(card,x){
 card.classList.toggle('finished',!!x.done)
 const poster=card.firstElementChild
 const bar=poster.querySelector('i')||el(poster,'i')
 bar.style.width=(x.done?100:x.duration?100*(x.pos||0)/x.duration:0)+'%'
 const meta=card.querySelector('small')
 meta.textContent=(x.done?'已阅':x.pos&&x.duration?'已看 '+Math.floor(x.pos*100/x.duration)+'%':'未看')+(opt.list?'　'+(x.size/1048576).toFixed(1)+' MB':'')
}
const folderKey=x=>JSON.stringify([x.root||'',x.path])
const folderHidden=x=>(opt.hiddenFolders||[]).includes(folderKey(x))
function hiddenMark(p){
 const badge=el(p,'div','已隐藏');badge.className='hiddenMark'
}
function folderHold(node,x){
 let timer,start,held=false
 const stop=()=>{clearTimeout(timer);start=null}
 node.addEventListener('pointerdown',e=>{
  stop();held=false
  if(!e.isPrimary||selection)return
  start=e
  timer=setTimeout(()=>{held=true;folderMenu(x)},460)
 })
 node.addEventListener('pointermove',e=>{if(start&&Math.hypot(e.clientX-start.clientX,e.clientY-start.clientY)>9)stop()})
 for(const type of ['pointerup','pointercancel','pointerleave'])node.addEventListener(type,stop)
 node.addEventListener('contextmenu',e=>e.preventDefault())
 node.addEventListener('click',e=>{if(held){held=false;e.preventDefault();e.stopImmediatePropagation()}},true)
}
function folderMenu(x){
 const id=folderKey(x),alias=opt.folderNames?.[id]
 panel('管理合集')
 const row=el(sheet,'div');row.className='wordEntry'
 const input=el(row,'input');input.type='text';input.placeholder='合集显示名称'
 input.value=alias||x.path?.split('/').filter(Boolean).pop()||'单独导入'
 el(row,'button','改名').onclick=()=>{
  const name=input.value.trim()
  if(!name)return notice('请填写名称')
  opt.folderNames??={};opt.folderNames[id]=name;save();render();closeSheet()
 }
 el(sheet,'p','改名仅修改显示名称。目录中移除会保留本地文件。')
 if(x.root)el(sheet,'button','删除本地文件夹').onclick=()=>confirmFiles(library.filter(v=>folderKey(v)===id),true)
 el(sheet,'button','目录中移除').onclick=()=>{
  panel('从资料库删除合集？')
  el(sheet,'p',input.value+' · '+library.filter(v=>folderKey(v)===id).length+' 个视频，本地文件将保留。')
  action('确认删除',()=>{
   const restoreShelf=shelfAnchor(library.filter(v=>folderKey(v)===id))
   if(current&&folderKey(current)===id)leave()
   if(library.some(v=>folderKey(v)===id&&v.uri===localStorage.getItem('lastVideo'))){
    localStorage.removeItem('lastVideo');localStorage.removeItem('playhead')
   }
   library=library.filter(v=>folderKey(v)!==id)
   if(x.root){
    if(!library.some(v=>v.root===x.root))roots=roots.filter(r=>r!==x.root)
    opt.removedFolders=[...new Set([...(opt.removedFolders||[]),id])]
   }
   delete opt.folderNames?.[id]
   opt.hiddenFolders=opt.hiddenFolders?.filter(k=>k!==id)
   folded.delete(id);path='';save();render();restoreShelf()
  })
  action('取消',()=>{})
 }
}
function toggleFolder(id){
 const ids=new Set(opt.hiddenFolders||[])
 if(ids.has(id))ids.delete(id);else ids.add(id)
 opt.hiddenFolders=[...ids];save();render()
}
let folded
function render(){
 if(selection){finishPick();requestAnimationFrame(updateBatch)}
 drawnCurrent=current
 folded??=new Set(load('folded',[]))
 width();document.body.dataset.look=opt.look
 const q=$('search').value.trim().toLowerCase(),grid=$('grid'),tabs=$('tabs'),sources=$('sources')
 tabs.replaceChildren();grid.replaceChildren();sources.replaceChildren()
 const hidden=$('hiddenToggle')
 hidden.setAttribute('aria-pressed',String(showHidden))
 hidden.title=showHidden?'收起隐藏':'显示隐藏'
 hidden.setAttribute('aria-label',hidden.title)
 hidden.onclick=()=>{showHidden=!showHidden;render()}
 if(editing){
  el(sources,'small','轻点视频或合集切换隐藏状态')
  el(sources,'button','完成').onclick=()=>{editing=false;render()}
 }
 const az=(a,b)=>a.name.localeCompare(b.name,'zh',{numeric:true})
 const all=library.filter(x=>editing||showHidden||(!x.hidden&&!folderHidden(x))).sort(az)
 const groups=new Map(),key=folderKey
 for(const x of all)if(!groups.has(key(x)))groups.set(key(x),x)
 if(!groups.has(path)&&path!=='star')path=''
 function category(id,name,x){
  const b=el(tabs,'button')
  if(x){
   const poster=el(b,'div');cover(poster,x);b.title=opt.folderNames?.[id]||x.path;folderHold(b,x)
   if(folderHidden(x)||x.hidden)hiddenMark(poster)
   if(editing)b.classList.add('managing')
  }
  el(b,'span',opt.folderNames?.[id]||name);b.classList.toggle('chosen',path===id)
  b.onclick=()=>{if(editing&&x)return toggleFolder(id);path=id;render();tabs.scrollLeft=0}
 }
 category('','全部')
 if(all.some(x=>x.star))category('star','收藏')
 for(const [id,x] of [...groups].sort(([a],[b])=>Number(b===path)-Number(a===path)))category(id,x.path?.split('/').filter(Boolean).pop()||'单独导入',x)
 visible=all.filter(x=>(!path||key(x)===path||path==='star'&&x.star)&&((opt.folderNames?.[key(x)]||'')+x.path+x.name).toLowerCase().includes(q))
 if(!opt.az)visible.sort((a,b)=>(b.last||0)-(a.last||0)||az(a,b))
 $('count').textContent=visible.length+' 部视频'
 const sections=new Map()
 for(const x of visible){if(!sections.has(key(x)))sections.set(key(x),[]);sections.get(key(x)).push(x)}
 function tiles(host,items){
  const list=el(host,'div');list.className=opt.list?'rows list':'tiles'
  list.classList.toggle('autoCols',!opt.cols)
  list.style.setProperty('--cols',opt.cols||3)
  for(const x of items){
   const card=el(list,'article'),p=el(card,'div'),d=el(card,'div')
   cover(p,x);card.classList.toggle('current',x===current)
   if(x===current){
    card.setAttribute('aria-current','true')
    const badge=el(p,'div');badge.className='watching'
    const icon=el(badge,'div');icon.className='meter'
    for(let j=0;j<4;j++)el(icon,'em')
    el(badge,'strong','正在看')
   }
   if(x.hidden||folderHidden(x))hiddenMark(p)
   el(d,'b',x.name.replace(/\.[^.]+$/,''))
   el(d,'small');updateCard(card,x)
   card.item=x
   if(selection)setPicked(card,selection.has(x.uri))
   let timer,long=false,sx,sy
   const stop=()=>clearTimeout(timer)
   card.onpointerdown=e=>{long=false;sx=e.clientX;sy=e.clientY;timer=setTimeout(()=>{long=true;bookMenu(x,card)},430)}
   card.onpointermove=e=>{if(Math.hypot(e.clientX-sx,e.clientY-sy)>9)stop()}
   card.onpointercancel=card.onpointerup=card.onpointerleave=stop
   card.onclick=()=>{if(long)return;if(editing){x.hidden=!x.hidden;save();render()}else openMovie(x)}
  }
 }
 for(const [id,items] of sections){
  const section=el(grid,'section')
  const heading=el(section,'h4',opt.folderNames?.[id]||(items[0].path||'').replace(/\/$/,'')||'单独导入')
  folderHold(heading,items[0]);const title=heading.textContent
  if(editing){const btn=el(section,'button',folderHidden(items[0])?'恢复合集':'隐藏合集');btn.className='manageFolder';btn.onclick=()=>toggleFolder(id)}
  if(current&&items.includes(current))heading.classList.add('activeFolder')
  function fold(){
   const closed=!q&&folded.has(id)
   heading.setAttribute('aria-expanded',String(!closed))
   section.classList.toggle('folded',closed)
   heading.textContent=(closed?'▸  ':'▾  ')+title+'  ·  '+items.length
   if(!closed&&!section.querySelector('.tiles,.rows'))fill()
  }
  heading.onclick=()=>{
   if(folded.has(id))folded.delete(id);else folded.add(id)
   localStorage.setItem('folded',JSON.stringify([...folded]));fold()
  }
  fold()
  function fill(){
  tiles(section,items.filter(x=>!x.done))
  const done=items.filter(x=>x.done),sub=el(section,'details')
  el(sub,'summary','已阅　'+done.length)
  sub.open=expanded.has(id)||!!(q&&done.length)||done.includes(current)
  sub.ontoggle=()=>{if(sub.isConnected)sub.open?expanded.add(id):expanded.delete(id)}
  tiles(sub,done)
  }
 }
 if(!visible.length){
  const d=el(grid,'div',library.length?'没有匹配的视频':'把喜欢的视频放进视频架');d.className='empty'
  if(!library.length)el(d,'button','添加文件夹').onclick=()=>choose('folder')
 }
}

