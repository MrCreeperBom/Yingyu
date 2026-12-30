'use strict'
const parentOf=uri=>uri.slice(0,uri.lastIndexOf('/'))
const sideOrder=new Intl.Collator('zh',{numeric:true})
const byName=(a,b)=>sideOrder.compare(a.name,b.name)||a.name.localeCompare(b.name)
const baseName=f=>f.name.normalize('NFKC').toLowerCase().replace(/\.[^.]+$/,'').trim()
function sideKind(name){
 if(/\.(xml|json)$/i.test(name))return 'dan'
 if(/\.(ass|ssa)$/i.test(name)&&/弹幕|彈幕|danmaku|danmu|bilibili/i.test(name))return 'dan'
 return /\.(srt|vtt|ass|ssa)$/i.test(name)?'sub':''
}
function seriesKey(x){
 const name=baseName(x)
 // Strip episode numbers but retain resolution, season and release group.
 const episode=name.match(/^(.*?)(?:s(\d{1,2})e\d{1,3}|\bep\s*\d{1,3}|第\s*\d{1,3}\s*[集话話]|\[\d{1,3}(?:v\d)?\])/i)
 if(episode)return episode[1].trim()+'#'+(episode[2]||'')
 const reduced=name.replace(/(?:^|[ ._-])\d{1,3}(?=$|[ ._-])/g,'#')
 return reduced===name?'':reduced
}
function seriesOf(x){
 const group=siblings(parentOf(x.uri)),key=seriesKey(x)
 return key?group.filter(v=>seriesKey(v)===key):[x]
}
// Reserve exact names before considering episode order.
function pairSides(videos,files,anchor,explicit=false){
 const sorted=[...videos].sort(byName), pairs=new Map(sorted.map(x=>[x,[]]))
 const names=new Map(sorted.map(x=>[baseName(x),x]))
 for(const kind of ['sub','dan']){
  const waiting=[],used=new Set()
  function add(x,f){
   pairs.get(x).push({...f,kind,auto:true})
   used.add(x)
  }
  const pinned=kind==='dan'&&anchor&&sorted.find(x=>x.uri===anchor.video)
  if(pinned)used.add(pinned)
  for(const f of files.filter(f=>(f.detected||sideKind(f.name))===kind).sort(byName)){
   if(pinned&&f.uri===anchor.file){add(pinned,f);continue}
   const x=names.get(baseName(f))
   if(x)add(x,f)
   else waiting.push(f)
  }
  const rest=[]
  for(const f of waiting){
   const key=baseName(f).replace(/(?:[ ._-]+(?:chs|cht|zh|cn|tw|hans|hant|ja|jp|jpn|en|eng|sc|tc|简体|繁体|中文|双语|弹幕|danmaku|danmu|forced|sdh))+$/i,'')
   const x=names.get(key)
   if(x)add(x,f)
   else rest.push(f)
  }
  const free=sorted.filter(x=>!used.has(x))
  const key=sorted.length&&seriesKey(sorted[0])
  const series=key&&sorted.length>1&&sorted.every(v=>seriesKey(v)===key)
  if(kind==='dan'&&!explicit&&!anchor&&!series){
   // Mixed folders can contain both films and an entire season.
   const groups=new Map()
   for(const x of sorted){
    const id=seriesKey(x)
    if(!id)continue
    if(!groups.has(id))groups.set(id,[])
    groups.get(id).push(x)
   }
   const seasons=[...groups.values()].filter(g=>g.length>1)
   if(seasons.length===1){
    const unpaired=seasons[0].filter(x=>!used.has(x))
    if(unpaired.length===rest.length)unpaired.forEach((x,i)=>add(x,rest[i]))
   }
   continue
  }
  free.forEach((x,i)=>{if(rest[i])add(x,rest[i])})
 }
 return pairs
}
function applySides(videos,files,danOnly=false,anchor,explicit=false){
 let count=0,refresh=false
 for(const [x,matches] of pairSides(videos,files,anchor,explicit)){
  const handles=kind=>danOnly?kind==='dan':kind!=='dan'||!x.danRoot
  const tracks=(x.tracks||[]).filter(f=>!f.auto||!handles(f.kind))
  for(const f of matches){
   if(!handles(f.kind))continue
   if(x.ignoredSides?.includes(f.uri)||tracks.some(t=>t.uri===f.uri||t.kind==='sub'&&f.kind==='sub'))continue
   tracks.push(f);count++
  }
  if(JSON.stringify(tracks)!==JSON.stringify(x.tracks||[])){
   x.tracks=tracks
   if(x===current)refresh=true
  }
 }
 if(refresh)loadTracks()
 return count
}
function sideRows(rows){
 const files=[]
 for(let i=0;i<rows.length;i+=4){
  const [uri,name,size,type]=rows.slice(i,i+4)
  if(type!=='dir'&&sideKind(name))files.push({uri,name,size:+size})
 }
 return files
}
// A nested video directory owns its own companions. Reuse the scan listing when available.
async function directorySides(root,folders){
 const unique=new Map(),seen=new Set()
 async function visit(dir,depth){
  if(depth>40||seen.has(dir))return
  seen.add(dir)
  const rows=folders?folders.get(dir):JSON.parse(await read(dir,0,0,-9))
  if(!rows)return
  const children=[]
  for(let i=0;i<rows.length;i+=4){
   if(rows[i+3]==='dir'){
    if(!rows[i+1].startsWith('.'))children.push(rows[i])
   }else if(depth&&videoRE.test(rows[i+1]))return
  }
  const priority=depth===0?0:/简体|簡體|简中|简转|(?:^|\/)(?:chs|zh-cn|zh-hans)(?:\/|$)/i.test(dir.slice(root.length))?1:2
  for(const f of sideRows(rows)){
   const key=f.name.normalize('NFKC').toLowerCase()
   if(!unique.has(key)||priority<unique.get(key).priority)unique.set(key,{priority,f})
  }
  for(const child of children){
   try{await visit(child,depth+1)}catch{/* An unreadable subfolder should not block the others. */}
  }
 }
 await visit(root,0)
 return candidates(Array.from(unique.values(),entry=>entry.f))
}
function siblings(dir){return library.filter(x=>parentOf(x.uri)===dir)}
async function matchFolder(x,root,explicit=false){
 const dir=parentOf(x.uri)
 try{
  const files=await directorySides(root)
  if(!library.includes(x)||!explicit&&(x.sideRoot||dir)!==root)return
  if(explicit&&!files.length)return notice('未找到字幕或弹幕文件')
  const group=siblings(dir)
  if(explicit)for(const item of group){
   item.sideRoot=root;delete item.ignoredSides
   if(files.some(f=>f.detected==='dan')){delete item.danRoot;delete item.danAnchor}
  }
  const n=applySides(group.filter(item=>(item.sideRoot||dir)===root),files,false,null,explicit||!!x.sideRoot)
  save()
  if(explicit)notice('已匹配 '+n+' 个外挂文件')
 }catch{if(explicit)notice('无法读取，请重新选择文件夹')}
}
let sideTarget
function chooseSides(){sideTarget=current;choose('companions')}
function cleanDanLinks(x){
 const group=seriesOf(x)
 if(x.danAnchor&&!group.some(v=>v.uri===x.danAnchor.video)){
  delete x.danRoot;delete x.danAnchor
  x.tracks=x.tracks.filter(t=>t.kind!=='dan'||!t.auto)
 }
}
function discoverSides(x){
 const dir=parentOf(x.uri)
 const bound=x.danRoot?x:seriesOf(x).find(item=>item.danRoot)
 if(bound&&(!bound.danAnchor||seriesOf(x).some(v=>v.uri===bound.danAnchor.video)))bindDan(x,bound.danRoot,bound.danAnchor,false)
 if(x.sideRoot||roots.some(root=>dir===root||dir.startsWith(root+'/')))matchFolder(x,x.sideRoot||dir)
}

// Only sample ambiguous formats. A metadata JSON must not shift episode order.
const sideHints=new Map()
async function candidates(files){
 const out=[]
 for(const f of files){
  if(!sideKind(f.name)||!f.size||f.size>64*1024*1024)continue
  if(!/\.(xml|json|ass|ssa)$/i.test(f.name)){out.push(f);continue}
  const key=f.uri+'\n'+f.size
  if(!sideHints.has(key)){
   try{
    const data=await read(f.uri,0,Math.min(8192,f.size))
    const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0))
    const head=new TextDecoder(bytes[0]===255&&bytes[1]===254?'utf-16le':'utf-8').decode(bytes)
    let kind=sideKind(f.name)
    if(/\.xml$/i.test(f.name)&&!/<(?:d\s+p\s*=|chat\b|comment\b|chatserver\b)/i.test(head))kind=''
    if(/\.json$/i.test(f.name)&&!(/"(?:progress|vpos|time|t|c|p)"\s*:/.test(head)&&/"(?:m|content|text|message)"\s*:/.test(head)))kind=''
    if(/\.(ass|ssa)$/i.test(f.name)&&/danmaku|danmu2ass|bilibili comment|弹幕|彈幕/i.test(head))kind='dan'
    sideHints.set(key,kind)
   }catch{continue}
  }
  const detected=sideHints.get(key)
  if(detected)out.push({...f,detected})
 }
 return out
}

let danTarget,danAnchor
async function bindDan(x,root,anchor,explicit=true){
 const group=seriesOf(x)
 if(!group.includes(x))return
 try{
  const sides=await directorySides(root)
  const files=sides.filter(f=>f.detected==='dan'||(/\.(ass|ssa)$/i.test(f.name)&&anchor?.file.match(/\.(ass|ssa)$/i))).map(f=>({...f,detected:'dan'}))
  if(!files.length){if(explicit)notice('未找到可匹配的弹幕');return}
  if(!explicit&&x.danRoot&&x.danRoot!==root)return
  if(!files.some(f=>f.uri===anchor?.file))anchor=null
  for(const item of group){item.danRoot=root;item.danAnchor=anchor}
  applySides(group,files,true,anchor,true)
  save()
  if(explicit)notice('已为同目录视频匹配弹幕')
 }catch{
  if(!explicit||current!==x||group.length<2)return
  danTarget=x;danAnchor=anchor
  panel('为同目录视频匹配弹幕')
  el(sheet,'p','当前仅能读取选中的文件。选择一次弹幕所在文件夹，即可自动匹配其他集。')
  action('选择弹幕文件夹',()=>choose('danFolder'))
  action('仅添加到当前视频',()=>{})
 }
}
