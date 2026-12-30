'use strict'
let editing=false,showHidden=false
const expanded=new Set(),covers=new Map(),requests=new Map(),queue=[]
let generating=false
function paint(node,img){
 node.style.backgroundImage='url('+img+')'
 node.classList.add('pictured')
}
function badge(node,spec){
 if(!spec||!node||node.querySelector('.hdrFlag'))return
 if(spec.dolby||spec.plus||[16,18].includes(spec.transfer))
  el(node,'span',spec.dolby?'DV':spec.plus?'HDR10+':spec.transfer===18?'HLG':'HDR').className='hdrFlag'
}
function cover(node,x){
 badge(node,x.spec)
 node.className='poster';node.style.setProperty('--a','#36675d')
 const key=x.uri
 if(covers.has(key))return paint(node,covers.get(key))
 if(!requests.has(key)){requests.set(key,new Set());queue.push(x)}
 requests.get(key).add(node)
 pump()
}
async function browserPoster(x){
 const f=local.get(x.uri);if(!f)return
 const video=document.createElement('video'),src=URL.createObjectURL(f)
 video.muted=true;video.playsInline=true
 try{return await new Promise(resolve=>{
  const timer=setTimeout(()=>resolve(null),5000)
  video.onloadedmetadata=()=>video.currentTime=Math.min(4,video.duration*.2)
  video.onerror=()=>resolve(null)
  video.onseeked=()=>{
   clearTimeout(timer)
   const c=document.createElement('canvas');c.width=256;c.height=144
   c.getContext('2d').drawImage(video,0,0,256,144)
   resolve(c.toDataURL('image/jpeg',.7))
  }
  video.src=src
 })}finally{video.removeAttribute('src');video.load();URL.revokeObjectURL(src)}
}
async function pump(){
 if(generating)return
 generating=true
 while(queue.length){
  if(typeof scrub!=='undefined'&&(scrub||current&&v.readyState<2&&!standby&&$('home').hidden)){await new Promise(r=>setTimeout(r,250));continue}
  const x=queue.shift(),k=x.uri
  try{
   if(native){
    const spec=await inspectCard(x)
    for(const node of requests.get(k))if(node.isConnected)badge(node,spec)
   }
   let img=await getRecord(k)
   if(!img){
    if(native){
     const raw=await read(k,4000000,0,-11)||await read(k,0,0,-11)
     if(raw)img='data:image/jpeg;base64,'+raw
    }else img=await browserPoster(x)
    if(img)posterStore('put',k,img)
   }
   if(img){
    if(covers.size>300)covers.delete(covers.keys().next().value)
    covers.set(k,img)
    for(const node of requests.get(k))if(node.isConnected)paint(node,img)
   }
  }catch{}
  requests.delete(k)
 }
 generating=false
}
function width(){
 $('home').style.setProperty('--sidebar',(opt.width||50)+'vw')
}
function shelfSettings(){
 panel('视频架设置')
 const layout=el(sheet,'div'),libraryPane=el(sheet,'div')
 layout.className=libraryPane.className='shelfPane'
 function section(host,title){
  el(host,'h4',title)
  const box=el(host,'div');box.className='shelfBox';return box
 }
 function group(host,name,k,items){
  const bar=el(host,'div');bar.className='shelfChoice '+k
  bar.setAttribute('role','group');bar.setAttribute('aria-label',name)
  for(const [val,text] of items){
   const b=el(bar,'button',text)
   b.setAttribute('aria-pressed',String(opt[k]===val))
   if(k==='cols'&&val)b.setAttribute('aria-label','每行 '+val+' 部')
   b.onclick=()=>{
    opt[k]=val;save();render()
    for(const item of bar.children)item.setAttribute('aria-pressed',String(item===b))
    preview()
   }
  }
  return bar
 }
 const box=section(layout,'显示方式')
 group(box,'显示方式','list',[[false,'缩略图'],[true,'列表']])
 const demo=el(box,'div');demo.className='shelfDemo';demo.setAttribute('aria-hidden','true')
 const line=el(box,'div');line.className='shelfCaption'
 el(line,'span','每行视频数')
 const hint=el(line,'small')
 const cols=group(box,'每行视频数','cols',[[0,'自动'],...[1,2,3,4,5,6].map(n=>[n,String(n)])])
 function preview(){
  line.hidden=cols.hidden=opt.list
  const probe=el($('grid'),'div');probe.className='tiles autoCols'
  const count=getComputedStyle(probe).gridTemplateColumns.split(' ').length
  probe.remove()
  const n=opt.list?1:opt.cols||count
  hint.textContent=opt.cols?'每行 '+n+' 部':'自动 · 当前 '+n+' 部'
  demo.replaceChildren();demo.classList.toggle('demoList',opt.list)
  demo.style.setProperty('--n',n)
  const posters=[...$('grid').querySelectorAll('article .poster.pictured')].filter(node=>node.offsetWidth>0).slice(0,12)
  for(let i=0;i<(opt.list?3:n*2);i++){
   const tile=el(demo,'i')
   if(posters.length){
    tile.style.backgroundImage=posters[i%posters.length].style.backgroundImage
    tile.style.backgroundSize='cover';tile.style.backgroundPosition='center'
   }
  }
 }
 const observer=new ResizeObserver(()=>{
  if(!demo.isConnected||$('shade').hidden){observer.disconnect();return}
  preview()
 })
 observer.observe(demo);preview()
 group(section(libraryPane,'视频排序'),'视频排序','az',[[false,'最近观看'],[true,'按片名']])
 const tools=section(libraryPane,'资料库')
 tools.append(setting('scanStart','启动时同步已授权视频').parentElement)
 const manage=action(editing?'完成管理':'管理视频与目录',()=>{editing=!editing;render()})
 manage.className='shelfManage';tools.append(manage)
 if(!phonePlayer()&&innerWidth>=480){
  const l=el(tools,'label','侧栏宽度'),i=el(l,'input'),o=el(l,'output')
  Object.assign(i,{type:'range',min:Math.ceil(32000/innerWidth),max:90,value:Math.round($('home').offsetWidth*100/innerWidth)})
  resetSlider(i,50,'侧栏宽度',()=>{delete opt.width;width();save();preview()})
  o.textContent=i.value+'%'
  i.oninput=()=>{opt.width=+i.value;o.textContent=i.value+'%';save();width();preview()}
 }
 el(libraryPane,'p','已阅视频默认收起，分类不会移动本地文件。')
 splitPreferences(libraryPane)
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
 el(sheet,'button',folderHidden(x)?'取消隐藏合集':'隐藏合集').onclick=()=>{toggleFolder(id);closeSheet()}
 const group=library.filter(v=>folderKey(v)===id)
 el(sheet,'button','目录中移除').onclick=()=>{
  panel('从目录中移除合集？');action('取消',()=>{});action('移除合集，保留原文件',()=>removeItems(group,false))
 }
 el(sheet,'button','删除合集视频文件').onclick=()=>confirmFiles(group,true)
}
function toggleFolder(id){
 const ids=new Set(opt.hiddenFolders||[])
 if(ids.has(id))ids.delete(id);else ids.add(id)
 opt.hiddenFolders=[...ids];save();render()
}
function render(){
 width();document.body.dataset.look=opt.look
 const q=$('search').value.trim().toLowerCase(),grid=$('grid'),tabs=$('tabs'),sources=$('sources')
 tabs.replaceChildren();grid.replaceChildren();sources.replaceChildren()
 $('hiddenToggle').setAttribute('aria-pressed',String(showHidden))
 $('hiddenToggle').title=showHidden?'收起隐藏':'显示隐藏'
 $('hiddenToggle').setAttribute('aria-label',$('hiddenToggle').title)
 $('hiddenToggle').onclick=()=>{showHidden=!showHidden;render()}
 if(editing){
  el(sources,'button','完成管理').onclick=()=>{editing=false;render()}
  for(const r of roots){
   const line=el(sources,'div');line.className='srow'
   el(line,'small',decodeURIComponent(r.split('/').pop()))
   el(line,'button','停止同步').onclick=()=>{roots=roots.filter(a=>a!==r);library=library.filter(x=>x.root!==r);save();render()}
  }
 }
 const az=(a,b)=>a.name.localeCompare(b.name,'zh',{numeric:true})
 const all=library.filter(x=>editing||showHidden||(!x.hidden&&!folderHidden(x))).sort(az)
 const groups=new Map(),key=x=>JSON.stringify([x.root||'',x.path])
 for(const x of all)if(!groups.has(key(x)))groups.set(key(x),x)
 if(!groups.has(path)&&path!=='star')path=''
 function category(id,name,x){
  const b=el(tabs,'button')
  if(x){cover(el(b,'div'),x);b.title=x.path;folderHold(b,x);name=opt.folderNames?.[id]||name}
  el(b,'span',name);b.classList.toggle('chosen',path===id)
  b.onclick=()=>{path=id;render();tabs.scrollLeft=0;grid.scrollTop=0}
 }
 category('','全部')
 if(all.some(x=>x.star))category('star','收藏')
 for(const [id,x] of [...groups].sort(([a],[b])=>Number(b===path)-Number(a===path)))category(id,x.path?.split('/').filter(Boolean).pop()||'单独导入',x)
 visible=all.filter(x=>(!path||key(x)===path||path==='star'&&x.star)&&(x.path+x.name).toLowerCase().includes(q))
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
   card.item=x;if(selection)setPicked(card,selection.has(x.uri));cover(p,x);card.classList.toggle('current',x===current)
   if(x.duration)el(p,'i').style.width=(x.done?100:100*x.pos/x.duration)+'%'
   if(x.hidden||folderHidden(x))el(p,'span','隐藏').className='hiddenFlag'
   el(d,'b',x.name.replace(/\.[^.]+$/,''))
   el(d,'small',(x===current?'在看 · ':'')+(x.done?'已阅':x.pos?'已看 '+Math.floor(x.pos*100/x.duration)+'%':'未看')+(opt.list?'　'+(x.size/1048576).toFixed(1)+' MB':''))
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
  const heading=el(section,'h4',(items[0].path||'').replace(/\/$/,'')||'单独导入')
  folderHold(heading,items[0]);const title=opt.folderNames?.[id]||heading.textContent
  function fold(){
   const closed=!q&&folded.has(id)
   section.classList.toggle('folded',closed)
   heading.textContent=(closed?'▸  ':'▾  ')+title+'  ·  '+items.length
   if(!closed&&section.children.length===1)fill()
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
  sub.open=expanded.has(id)||!!(q&&done.length)
  sub.ontoggle=()=>{if(sub.isConnected)sub.open?expanded.add(id):expanded.delete(id)}
  tiles(sub,done)
  }
 }
 if(selection)updateBatch()
 if(!visible.length){
  const d=el(grid,'div',library.length?'没有匹配的视频':'把喜欢的视频放进视频架');d.className='empty'
  if(!library.length)el(d,'button','导入视频').onclick=imports
 }
}

