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
 const group=siblings(x),key=seriesKey(x)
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


function siblings(x){return library.filter(v=>folderKey(v)===folderKey(x))}
async function matchSideTree(x,root){
 const files=[],seen=new Set()
 async function walk(id,depth){
  if(depth>40||seen.has(id))return
  seen.add(id)
  const rows=JSON.parse(await read(root,id,0,-9))
  for(let i=0;i<rows.length;i+=4){
   const [uri,name,size,type]=rows.slice(i,i+4)
   if(type==='vnd.android.document/directory')await walk(decodeURIComponent(uri.split('/document/').pop()),depth+1)
   else if(sideKind(name))files.push({uri,name,size})
  }
 }
 try{
  await walk(decodeURIComponent(root.split('/tree/').pop()),0)
  const found=await candidates(files)
  if(!found.length)return notice('未找到字幕或弹幕文件')
  const group=seriesOf(x),videos=group.length>1?group:siblings(x)
  for(const item of videos){item.sideRoot=root;delete item.ignoredSides}
  const count=applySides(videos,found,false,null,true)
  save();notice('已匹配 '+count+' 个外挂文件')
 }catch{notice('无法读取，请重新授权文件夹')}
}
