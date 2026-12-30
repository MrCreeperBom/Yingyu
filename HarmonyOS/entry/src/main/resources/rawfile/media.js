'use strict'
let subIssue="",embedded=[],external=[],selected,inspecting=false,inspection=0
// Filter a view of the source track. Keep the cached events intact for mode changes.
function languageRows(rows,mode){
 if(!['zh','other'].includes(mode))return rows
 const out=[]
 out.header=rows.header
 function script(s){
  if(/[\u3040-\u30ff\uac00-\ud7af]/.test(s))return 'other'
  if(/[\u3400-\u9fff]/.test(s))return 'zh'
  return /[a-zA-Z\u0400-\u04ff]/.test(s)?'other':''
 }
 function styleLanguage(style){
  if(/(?:^|[^a-z])(?:cn|sc|tc|chs|cht|zh|chi|zho)(?:$|[^a-z])|中文|简体|繁体|簡體|繁體/i.test(style))return 'zh'
  if(/(?:^|[^a-z])(?:en|eng|jp|ja|jpn|kr|ko|kor|ru)(?:$|[^a-z])|日文|日语|英文|英语|韓文|韩文/i.test(style))return 'other'
  return ''
 }
 const kinds=new Map()
 for(const r of rows){
  const style=r.event?.split(',',4)[3]||''
  const lang=styleLanguage(style)
  kinds.set(r,lang)
 }
 // Also recognize separate simultaneous cues without language-specific styles.
 const pairs=new Map()
 for(const r of rows){
  if(kinds.get(r)||r.s.includes('\n')||/\\(?:pos|move|p1)\b/.test(r.event||''))continue
  const key=r.a+':'+r.b,lang=script(r.s)
  if(!lang)continue
  const pair=pairs.get(key)||[]
  pair.push([r,lang]);pairs.set(key,pair)
 }
 for(const pair of pairs.values())if(pair.some(x=>x[1]==='zh')&&pair.some(x=>x[1]==='other'))
  for(const [r,lang] of pair)kinds.set(r,lang)
 for(const r of rows){
  let {s,event}=r
  const lines=s.split('\n'),langs=lines.map(script)
  if(langs.includes('zh')&&langs.includes('other')){
   const keep=(_,i)=>!langs[i]||langs[i]===mode
   s=lines.filter(keep).join('\n')
   if(event){
    const head=event.match(/^(?:[^,]*,){9}/)?.[0]
    if(head){
     const raw=event.slice(head.length).split(/\\[Nn]/)
     event=head+(raw.length===lines.length?raw.filter(keep).join('\\N'):s.replace(/\n/g,'\\N'))
    }
   }
  }else if(kinds.get(r)&&kinds.get(r)!==mode)continue
  out.push({...r,s,event})
 }
 return out
}
// Convert only visible text. Keep style names, override tags and original cached cues intact.
const convertedCues=new WeakMap()
function simplifiedRows(rows,trackName=''){
 const out=[]
 out.header=rows.header
 const japanese=/(?:^|[^a-z])(?:ja|jp|jpn)(?:$|[^a-z])|日文|日语|日語|日本語/i
 const chinese=/(?:^|[^a-z])(?:zh|cht|chs|tc|sc|cn)(?:$|[^a-z])|中文|繁體|繁体|简体|簡體/i
 for(const row of rows){
  const style=row.event?.split(',',4)[3]||''
  if(japanese.test(style)||(!chinese.test(style)&&japanese.test(trackName)&&!chinese.test(trackName)&&!row.s.includes('\n'))){out.push(row);continue}
  if(convertedCues.has(row)){out.push(convertedCues.get(row));continue}
  const lines=row.s.split('\n')
  const convert=(text,i)=>/[\u3040-\u30ff\uac00-\ud7af]/.test(lines[i]||text)?text:
   text.replace(/\{[^}]*\}|<[^>]*>|[\u3400-\u9fff]+/g,m=>/^[{<]/.test(m)?m:simplify(m).replace(/後/g,'后'))
  const s=lines.map(convert).join('\n')
  if(s===row.s){convertedCues.set(row,row);out.push(row);continue}
  let event=row.event
  const head=event?.match(/^(?:[^,]*,){9}/)?.[0]
  if(head){
   let i=0
   event=head+event.slice(head.length).split(/(\\[Nn])/).map((part,j)=>j%2?part:convert(part,i++)).join('')
  }
  const rendered={...row,s,event}
  convertedCues.set(row,rendered);out.push(rendered)
 }
 return out
}
function selectSub(){
 if(!current)return
 let k=opt.captions===false?'off':current.subChoice==='off'?undefined:current.subChoice
 if(k!=='off'&&!(k==='external'&&external.length)&&!embedded[k]){
  k=external.length?'external':embedded.findIndex(t=>/chi|zho|中文|简体/i.test(t.name))
  if(k===-1)k=0
 }
 selected=k
 const source=k==='off'?[]:k==='external'?external:embedded[k]?.rows||[]
 const name=k==='external'?current.tracks?.find(f=>f.kind==='sub')?.name:embedded[k]?.name
 subs=simplifiedRows(languageRows(source,opt.language),name)
 let max=0
 for(const c of subs)c.max=max=Math.max(max,c.b)
 $('caption').textContent='';apply()
}
async function boot(){
 const last=localStorage.getItem('lastVideo')
 const x=library.find(a=>a.uri===last)||(!last&&library.filter(a=>a.last).sort((a,b)=>b.last-a.last)[0])
 if(!x||!native)return drawer(true)
 try{const [uri,pos]=JSON.parse(localStorage.getItem('playhead')||'[]');if(uri===x.uri&&Number.isFinite(pos))x.pos=pos}catch{}
 startMovie(x,true)
}
const utf=new TextDecoder(),decode=b=>utf.decode(b),num=(b,i,n=4)=>{let v=0;for(let j=0;j<n;j++)v=v*256+b[i+j];return v}
function clean(s){return s.replace(/\{[^}]*\}|<[^>]*>/g,'').replace(/\\[Nn]/g,'\n').trim()}
async function inspectMovie(file,x){
 const id=++inspection
 inspecting=true;subIssue=""
 const fontData=[],batch=new Map()
 resetFaces()
 let details={}
 const storeKey='sub17:'+x.uri
 let cache=new Uint8Array(),start=-1
 async function bytes(at,n,chunk){
  if(current!==x||id!==inspection)throw Error('cancelled')
  if(at<0||at>=x.size||n>32*1024*1024)throw Error('range')
  const item=batch.get(at)
  if(item&&item.length>=n){cache=item;start=at;return item.subarray(0,n)}
  if(at>=start&&at+n<=start+cache.length)return cache.subarray(at-start,at-start+n)
  const len=Math.min(x.size-at,Math.max(n,chunk||(typeof file==="string"?8192:262144)))
  let part
  if(typeof file!=='string'){
   try{part=new Uint8Array(await file.slice(at,at+len).arrayBuffer())}catch{}
  }
  if(part?.length===len)cache=part
  else{
   cache=new Uint8Array(len)
   for(let i=0;i<len;){
    if(current!==x||id!==inspection)throw Error('cancelled')
    const data=await read(x.uri,at+i,Math.min(len-i,262144))
    if(!data)throw Error('unreadable')
    const b=Uint8Array.from(atob(data),c=>c.charCodeAt(0))
    cache.set(b,i);i+=b.length
   }
  }
  start=at;return cache.subarray(0,n)
 }
 if(native&&typeof file==='string')bytes.prefetch=async(offsets,n)=>{
  if(!offsets.length)return
  if(current!==x||id!==inspection)throw Error('cancelled')
  const values=JSON.parse(await read(x.uri,JSON.stringify(offsets),n,-10))
  batch.clear()
  values.forEach((b,i)=>batch.set(offsets[i],Uint8Array.from(atob(b),c=>c.charCodeAt(0))))
 }
 function update(tracks){
  if(current!==x||id!==inspection)return
  const first=embedded!==tracks
  embedded=tracks
  if(first||details.chapters&&!segments.length)metadata(details,tracks[0]?.rows)
  updateSubCounts()
  if(first||typeof selected==='number'&&embedded[selected]?.rows.length!==subs.length||opt.language&&opt.language!=='both'||subs.length&&stage.style.getPropertyValue("--sub")==="0px"||!subs.length||subs[0].max==null||selected==null||selected!==current.subChoice&&current.subChoice!=null)selectSub()
  else if(typeof selected==='number'){
   const rows=embedded[selected]?.rows||[]
   for(let i=rows.length-1;i>=0&&rows[i].max==null;i--){
    if(i===0||rows[i-1].max!=null){
     for(let j=i;j<rows.length;j++)rows[j].max=Math.max(rows[j].b,rows[j-1]?.max||0)
     break
    }
   }
   tick()
  }
 }
 try{
  const cached=await getRecord(storeKey)
  if(current!==x||id!==inspection)return
  if(cached&&!(cached.details?.video?.profile===5&&!cached.details.video.scenes)&&cached.size==x.size&&cached.name===x.name&&
    (cached.rangeVersion===2||cached.details?.video?.transfer>2)){
   details=cached.details||{}
   if(x.spec?.size===x.size)details.video={...x.spec,...details.video}
   update(cached.tracks.map(t=>{t.rows.header=t.header;return t}))
   for(const font of cached.fonts)await installFace(font,id)
   if(id===inspection&&cached.fonts.length)clearEffects()
   return
  }
  const head=await bytes(0,16)
  if(num(head,0)===0x1a45dfa3)await matroska(bytes,Number(x.size),update,()=>v.currentTime||x.pos||0,buf=>{fontData.push(buf.slice());return installFace(buf,id)},details)
  else await mp4(bytes,x.size,update,details)
  if(id===inspection&&current===x){
   if(!details.video&&x.spec?.codec&&x.spec.size===x.size)details.video=x.spec
   metadata(details,embedded[0]?.rows)
  }
  if(current===x&&id===inspection&&!subIssue&&embedded.length&&embedded.every(t=>t.rows.length&&(!t.expected||t.expected===t.rows.length))){
   posterStore('put',storeKey,{size:x.size,name:x.name,rangeVersion:2,tracks:embedded.map(t=>({...t,header:t.rows.header})),details,fonts:fontData})
  }
  }catch(err){if(current===x&&id===inspection)subIssue='读取中断 · '+err.message}
 finally{if(id===inspection){inspecting=false;updateExpansion();if(current===x){if(fontData.length)clearEffects();updateSubCounts();tick()}}}
}
function boxes(data,key){
 const result=[]
 for(let i=0;i+8<=data.length;){
  let n=num(data,i),h=8
  if(n===1){n=num(data,i+8,8);h=16}
  if(!(n>=h&&n<=data.length-i))break
  if(decode(data.subarray(i+4,i+8))===key)result.push(data.subarray(i+h,i+n))
  i+=n
 }
 return result
}
const box=(d,k)=>boxes(d||[],k)[0]
async function mp4(bytes,size,update,details={}){
 let moov
 for(let i=0;i+8<=size;){
  const head=await bytes(i,16),type=decode(head.subarray(4,8))
  let n=num(head,0),h=8
  if(n===1){n=num(head,8,8);h=16}
  if(!(n>=h&&n<=size-i))return
  if(type==='moov'){
   // Large MP4 sample tables can be tens of MB. Walk track headers first.
   if(n>2097152){
    const tracks=[]
    async function atom(at,end){
     const b=await bytes(at,Math.min(16,end-at)),long=num(b,0)===1
     const len=long?num(b,8,8):num(b,0),start=at+(long?16:8)
     if(!(at+len>=start&&at+len<=end))throw Error('MP4 box')
     return {type:decode(b.slice(4,8)),start,end:at+len}
    }
    async function child(at,end,type){
     for(let count=0;at+8<=end&&count++<512;){
      const a=await atom(at,end)
      if(a.type===type)return a
      at=a.end
     }
    }
    for(let p=i+h,count=0;p+8<=i+n&&count++<512;){
     const tr=await atom(p,i+n)
     if(tr.type==='trak'){
      const md=await child(tr.start,tr.end,'mdia')
      const hd=md&&await child(md.start,md.end,'hdlr')
      const kind=hd&&decode(await bytes(hd.start+8,4))
      if(!['vide','soun','hint'].includes(kind))tracks.push(await bytes(p,tr.end-p))
     }
     p=tr.end
    }
    details.video=await probeVideo(size,bytes)
    if(!tracks.length)return
    moov=new Uint8Array(tracks.reduce((n,t)=>n+t.length,0))
    let offset=0
    for(const track of tracks){moov.set(track,offset);offset+=track.length}
   }else moov=await bytes(i+h,n-h)
   break
  }
  i+=n
 }
 if(!moov)return
 const tracks=[]
 for(const trak of boxes(moov,'trak')){
  const md=box(trak,'mdia'),hd=box(md,'mdhd'),table=box(box(md,'minf'),'stbl'),desc=box(table,'stsd')
  if(!desc||!hd)continue
  if(decode(box(md,'hdlr')?.slice(8,12))==='vide'){details.video=mpInfo(desc);try{await firstNal(bytes,size,table,details.video)}catch{};continue}
  const codec=decode(desc.subarray(12,16))
  if(!['tx3g','text','wvtt'].includes(codec))continue
  const scale=num(hd,hd[0]?20:12),lang=num(hd,hd[0]?32:20,2)
  const name=[10,5,0].map(k=>String.fromCharCode(96+((lang>>k)&31))).join('')
  const st=box(table,'stts'),sc=box(table,'stsc'),sz=box(table,'stsz'),co=box(table,'stco')||box(table,'co64')
  if(!st||!sc||!sz||!co||!scale)continue
  const width=box(table,'stco')?4:8,rows=[],count=Math.min(num(sz,8),200000)
  let time=0,j=0,group=0,entry=0,left=num(st,8),published=false
  for(let i=1;i<=Math.min(num(co,4),co.length/width)&&j<count;i++){
   if(group+1<num(sc,4)&&i>=num(sc,20+group*12))group++
   let pos=num(co,8+(i-1)*width,width)
   const n=num(sc,12+group*12)
   for(let z=0;z<n&&j<count;z++,j++){
    if(!left){entry++;left=num(st,8+entry*8)}
    const len=num(sz,4)||num(sz,12+j*4),a=time/scale
    time+=num(st,12+entry*8);left--
    if(len>2&&len<1048576){
     const data=await bytes(pos,len)
     const raw=codec==='wvtt'?box(box(data,'vttc'),'payl'):data.subarray(2,2+num(data,0,2))
     if(raw){
      const s=clean(raw[0]===254?new TextDecoder('utf-16be').decode(raw):raw[0]===255?new TextDecoder('utf-16le').decode(raw):decode(raw))
      if(s){
       rows.push({a,b:time/scale,s})
       if(!published){tracks.push({name:(name==='und'?'字幕':name)+' '+(tracks.length+1),rows});published=true;update([...tracks])}
       else if(rows.length%20===0)update(tracks)
      }
     }
    }
    pos+=len
   }
  }
  if(rows.length)update(tracks)
 }
}
function vint(d,i,keep=false){
 let mask=128,n=1
 while(n<=8&&!(d[i]&mask)){mask>>=1;n++}
 if(n>8||i+n>d.length)throw Error('EBML')
 let v=keep?d[i]:d[i]&(mask-1)
 for(let j=1;j<n;j++)v=v*256+d[i+j]
 return [v,n]
}
function element(d,i){
 const [key,k]=vint(d,i,true),[len,n]=vint(d,i+k)
 return {key,len,h:k+n}
}
function fields(d,key){
 const out=[]
 for(let i=0;i<d.length;){
  const e=element(d,i);i+=e.h
  if(e.key===key)out.push(d.subarray(i,i+e.len))
  i+=e.len
 }
 return out
}
const field=(d,k)=>fields(d,k)[0]||new Uint8Array(),integer=d=>num(d,0,d.length)
async function matroska(bytes,size,update,position=()=>0,loadFont=null,details={}){
 let chapterOffset=0
 const tracks=[],map=new Map()
 let scale=.001,segment=0,cueOffset=0,tagsOffset=0
 const clusters=[],seen=new Set(),fontOffsets=new Set(),indexed=[],foundBlocks=new Set()
 async function readFonts(at){
  if(!loadFont||fontOffsets.has(at))return
  fontOffsets.add(at)
  try{
   const all=await header(at)
   if(all.key!==0x1941a469)return
   let used=0
   for(let i=at+all.h;i<at+all.h+all.len;){
    const ent=await header(i);i+=ent.h
    if(ent.key===0x61a7){
     let name='',fontAt=0,fontLen=0
     for(let j=i;j<i+ent.len;){
      const f=await header(j);j+=f.h
      if(f.key===0x466e&&f.len<1024)name=decode(await bytes(j,f.len))
      if(f.key===0x465c){fontAt=j;fontLen=f.len}
      j+=f.len
     }
     if(fontLen&&fontLen<=24*1024*1024&&used+fontLen<=64*1024*1024&&/\.(ttf|ttc|otf)$/i.test(name)){
      used+=fontLen
      const font=await bytes(fontAt,fontLen)
      await loadFont(font)
     }
    }
    i+=ent.len
   }
  }catch{}
 }
 async function indexClusters(first){
  if(cueOffset)try{
   const head=await header(cueOffset)
   if(head.key===0x1c53bb6b&&head.len<16777216){
    for(const cue of fields(await bytes(cueOffset+head.h,head.len),0xbb)){
     const time=integer(field(cue,0xb3))*scale
     for(const point of fields(cue,0xb7)){
      const off=segment+integer(field(point,0xf1))
      const trackId=integer(field(point,0xf7)),rel=field(point,0xf0)
      if(map.has(trackId)&&rel.length&&off>=first&&off<size)indexed.push({time,off,relative:integer(rel),trackId})
      if(off>=first&&off<size&&!seen.has(off)){seen.add(off);clusters.push({off,time})}
     }
    }
   }
  }catch{}
  clusters.sort((a,b)=>a.time-b.time)
 }
 function nearest(){
  const t=position()
  let lo=0,hi=clusters.length
  while(lo<hi){const mid=(lo+hi)>>1;if(clusters[mid].time<=t)lo=mid+1;else hi=mid}
  return Math.max(0,lo-1)
 }
 async function header(i,chunk){return element(await bytes(i,16,chunk),0)}
 for(let i=0;i<size;){
  const {key,len,h}=await header(i);i+=h
  if(key===0x18538067){segment=i;continue}
  if(key===0x114d9b74&&len<1048576){
   for(const seek of fields(await bytes(i,len),0x4dbb)){
    if(integer(field(seek,0x53ab))===0x1043a770)chapterOffset=segment+integer(field(seek,0x53ac))
    if(integer(field(seek,0x53ab))===0x1941a469)fontOffsets.add(-(segment+integer(field(seek,0x53ac))))
    if(integer(field(seek,0x53ab))===0x1254c367)tagsOffset=segment+integer(field(seek,0x53ac))
    if(integer(field(seek,0x53ab))===0x1c53bb6b)cueOffset=segment+integer(field(seek,0x53ac))
   }
  }
  if(key===0x1043a770&&len<=2097152)try{details.chapters=readChapters(await bytes(i,len))}catch{}
  if(key===0x1941a469)fontOffsets.add(-(i-h))
  if(key===0x1549a966)scale=(integer(field(await bytes(i,len),0x2ad7b1))||1000000)/1e9
  if(key===0x1654ae6b){
   for(const t of fields(await bytes(i,len),0xae)){
    if(integer(field(t,0x83))===1&&!details.video)details.video=mkvVideoInfo(t)
    const codec=decode(field(t,0x86))
    if(!/^S_TEXT\/(UTF8|ASS|SSA|WEBVTT)/.test(codec))continue
    const track={name:decode(field(t,0x536e))||decode(field(t,0x22b59c))||'字幕 '+(tracks.length+1),rows:[],codec}
    if(/ASS|SSA/.test(codec))track.rows.header=decode(field(t,0x63a2))
    track.uid=Array.from(field(t,0x73c5)).join();const compression=field(field(field(t,0x6d80),0x6240),0x5034)
    if(compression.length){track.algorithm=integer(field(compression,0x4254));track.prefix=field(compression,0x4255)}
    tracks.push(track);map.set(integer(field(t,0xd7)),track)
   }
   if(tracks.length)update(tracks)
  }
  if(key===0x1f43b675&&segment){
   if(chapterOffset&&!details.chapters)try{
    const c=await header(chapterOffset)
    if(c.key===0x1043a770&&c.len<=2097152)details.chapters=readChapters(await bytes(chapterOffset+c.h,c.len))
   }catch{}
   if(!tracks.length&&details.video?.profile!==5)return
   const first=i-h
   await indexClusters(first)
   if(details.video?.profile===5){
    details.video.scenes=clusters
    update(tracks)
   }
   if(!tracks.length)return
   if(tagsOffset)try{
    const tg=await header(tagsOffset)
    if(tg.len<2097152)for(const tag of fields(await bytes(tagsOffset+tg.h,tg.len),0x7373)){
     const uid=Array.from(field(field(tag,0x63c0),0x63c5)).join()
     const tr=tracks.find(t=>t.uid&&t.uid===uid)
     if(tr)for(const pair of fields(tag,0x67c8)){
      if(decode(field(pair,0x45a3))==='NUMBER_OF_FRAMES')tr.expected=Number(decode(field(pair,0x4487)))
     }
    }
   }catch{}
   const pendingFonts=[...fontOffsets].filter(at=>at<0)
   async function ensureFonts(){
    while(pendingFonts.length)await readFonts(-pendingFonts.shift())
   }
   function flush(){
    for(const t of tracks){
     t.rows.sort((a,b)=>a.a-b.a)
     let max=0
     for(const row of t.rows)row.max=max=Math.max(max,row.b)
    }
    update(tracks)
   }
   async function blockAt(e,j,base,cue){
    if((e.key===0xa0||e.key===0xa3)&&e.len>0&&e.len<4194304){
     const head=await bytes(j,Math.min(18,e.len))
     const grouped=e.key===0xa0
     const blockFirst=grouped&&head[0]===0xa1
     const alt=grouped&&!blockFirst&&e.len<4194304?field(await bytes(j,e.len),0xa1):null
     if(alt&&!alt.length){return false}
     const offset=blockFirst?element(head,0).h:0
     if(offset>=head.length){return false}
     const [trackNo,n]=vint(alt||head,offset),track=map.get(trackNo)
     if(track&&(!cue||cue.trackId===trackNo)&&e.len<4194304){
      const group=await bytes(j,e.len),b=e.key===0xa0?field(group,0xa1):group
      const rel=num(b,n,2),a=cue?cue.time:(base+(rel>=32768?rel-65536:rel))*scale
      const duration=e.key===0xa0?integer(field(group,0x9b))*scale:0
      let payload=b.subarray(n+3)
      if(track.algorithm===0){
       try{payload=new Uint8Array(await new Response(new Blob([payload]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer())}catch{return false}
      }else if(track.algorithm===3)payload=new Uint8Array(await new Blob([track.prefix,payload]).arrayBuffer())
      let s=decode(payload),event
      const end=a+(duration||4)
      if(/ASS|SSA/.test(track.codec)){
       const parts=s.split(',')
       if(parts.length>=9){
        const body=parts.slice(2).join(',')
        event='Dialogue: '+(parts[1]||0)+','+assTime(a)+','+assTime(end)+','+body
        s=parts.slice(8).join(',')
       }
      }
      if(clean(s)||event){track.rows.push({a,b:end,s:clean(s),event});foundBlocks.add(j);return true}
     }
    }
   }
   // Jump straight to subtitle blocks when CueRelativePosition is present.
   // The subsequent cluster walk covers sparse/incomplete cue tables.
   if(indexed.length){
    const offsets=new Map()
    let dirty=false
    indexed.sort((a,b)=>Math.abs(a.time-position())-Math.abs(b.time-position()))
    for(let i=0;i<indexed.length;i++){
     if(bytes.prefetch&&i%64===0){
      const group=indexed.slice(i,i+64)
      try{
       const offsetsNeeded=[...new Set(group.map(c=>c.off))].filter(off=>!offsets.has(off))
       await bytes.prefetch(offsetsNeeded,20)
       for(const off of offsetsNeeded)offsets.set(off,off+(await header(off)).h)
       await bytes.prefetch(group.map(c=>offsets.get(c.off)+c.relative),1024)
      }catch(e){if(e.message==='cancelled')throw e}
     }
     const c=indexed[i]
     try{
      if(!offsets.has(c.off))offsets.set(c.off,c.off+(await header(c.off,256)).h)
      const pos=offsets.get(c.off)+c.relative,e=await header(pos,1024)
      if(!foundBlocks.has(pos+e.h))dirty=await blockAt(e,pos+e.h,0,c)||dirty
     }catch(err){if(err.message==='cancelled')throw err}
     if(dirty&&(i%16===0||i===indexed.length-1)){flush();dirty=false}
     if(i%64===63)await new Promise(r=>setTimeout(r,0))
    }
    await ensureFonts()
    if(tracks.every(t=>t.expected>0&&t.rows.length===t.expected))return
   }
   const done=new Set(),ends=new Map()
   let next=first
   while(true){
    const k=nearest(),p=clusters[k]
    if(p&&!done.has(p.off)){
     next=p.off
     if(k>0&&!done.has(clusters[k-1].off))next=clusters[k-1].off
    }
    if(next>=size||done.has(next))next=first
    while(done.has(next))next=ends.get(next)
    if(next==null||next+2>size)break
    const off=next,entry=await header(off)
    next=off+entry.h+entry.len
    if(!(next>off))break
    done.add(off);ends.set(off,next)
    if(entry.key===0x1941a469)await readFonts(off)
    if(entry.key!==0x1f43b675)continue
    const i=off+entry.h,len=entry.len
   let base=0,changed=false
   try{
   for(let j=i;j<i+len&&j<size;){
    const e=await header(j);j+=e.h
    if(!Number.isFinite(e.len)||j+e.len>size)break
    if(e.key===0xe7)base=integer(await bytes(j,e.len))
    if(!foundBlocks.has(j)&&(e.key===0xa0||e.key===0xa3))changed=await blockAt(e,j,base)||changed
    j+=e.len
   }
   }catch(err){
    if(err.message==='cancelled')throw err
    if(typeof subIssue!=='undefined')subIssue='已跳过损坏的视频片段'
   }
   if(changed){
    flush()
    await ensureFonts()
   }
   if(done.size%8===0)await new Promise(r=>setTimeout(r,0))
   }
   return
  }
  i+=len
 }
}

function assTime(t){
 const cent=Math.max(0,Math.round(t*100))
 return Math.floor(cent/360000)+':'+String(Math.floor(cent/6000)%60).padStart(2,'0')+':'+String(Math.floor(cent/100)%60).padStart(2,'0')+'.'+String(cent%100).padStart(2,'0')
}


function rangeName(m){
 if(m.dolby)return 'Dolby Vision'
 if(m.plus)return 'HDR10+'
 if(m.transfer===18)return 'HLG'
 if(m.transfer===16)return m.bits===10?'HDR10':'HDR · PQ'
 return m.codec?'SDR':'未识别'
}
async function probeVideo(size,bytes){
 const head=await bytes(0,16)
 if(num(head,0)===0x1a45dfa3){
  let duration=0
  for(let p=0,k=0;p+16<size&&k++<64;){
   const e=element(await bytes(p,16),0);p+=e.h
   if(e.key===0x18538067)continue
   if(e.key===0x1549a966&&e.len<65536){
    const t=await bytes(p,e.len)
    duration=ebmlFloat(field(t,0x4489))*(integer(field(t,0x2ad7b1))||1e6)/1e9
   }
   if(e.key===0x1654ae6b&&e.len<4194304){
    const tracks=fields(await bytes(p,e.len),0xae)
    const t=tracks.find(a=>integer(field(a,0x83))===1)
    if(!t)return {}
    const m=mkvVideoInfo(t),video=field(t,0xe0),ns=integer(field(t,0x23e383))
    return {...m,duration,width:integer(field(video,0xb0)),height:integer(field(video,0xba)),fps:ns?1e9/ns:0}
   }
   p+=e.len
  }
  return {}
 }
 async function find(start,end,key){
  for(let p=start,k=0;p+8<=end&&k++<100;){
   const h=await bytes(p,Math.min(16,end-p)),wide=num(h,0)===1
   const n=wide?num(h,8,8):num(h,0),at=p+(wide?16:8)
   if(!(p+n>=at&&p+n<=end))break
   if(decode(h.slice(4,8))===key)return [at,p+n]
   p+=n
  }
 }
 const movie=await find(0,size,'moov')
 if(!movie)return {}
 for(let off=movie[0],i=0;i<20;i++){
  const track=await find(off,movie[1],'trak')
  if(!track)break
  off=track[1]
  const md=await find(...track,'mdia')
  if(!md)continue
  const handler=await find(...md,'hdlr')
  if(!handler||decode(await bytes(handler[0]+8,4))!=='vide')continue
  const minf=await find(...md,'minf'),table=minf&&await find(...minf,'stbl')
  const desc=table&&await find(...table,'stsd')
  if(!desc)continue
  const d=await bytes(desc[0],Math.min(262144,desc[1]-desc[0]))
  const m=mpInfo(d)
  m.width=num(d,40,2);m.height=num(d,42,2)
  const hd=await find(...md,'mdhd')
  if(hd){
   const b=await bytes(hd[0],Math.min(36,hd[1]-hd[0])),pos=b[0]?20:12
   m.duration=num(b,pos+4,b[0]?8:4)/num(b,pos)
  }
  if(m.nalSize){
   const data=await find(0,size,'mdat')
   if(data){
    const h=await bytes(data[0],8)
    if([32,33,35,39].includes(h[m.nalSize]>>1&63)&&num(h,0,m.nalSize)<16384)await inspectNal(bytes,size,data[0],m)
   }
  }
  try{
   const sz=await find(...table,'stsz')
   if(sz&&m.duration)m.fps=num(await bytes(sz[0]+8,4),0)/m.duration
   const small=await find(...table,'stco'),co=small||await find(...table,'co64')
   if(co&&m.nalSize){
    const at=num(await bytes(co[0]+8,small?4:8),0,small?4:8)
    await inspectNal(bytes,size,at,m)
   }
  }catch{}
  return m
 }
 return {}
}
const probing=new Map()
async function inspectCard(x){
 if(x.spec&&x.spec.size===x.size)return x.spec
 if(probing.has(x))return probing.get(x)
 const job=(async()=>{
  const size=Number(x.size)
  let buf,base=-1
  async function bytes(at,n){
   if(at<0||n<1||at+n>size||n>4194304)throw Error('range')
   if(!buf||at<base||at+n>base+buf.length){
    buf=new Uint8Array(Math.min(size-at,Math.max(8192,n)));base=at
    for(let j=0;j<buf.length;){
     const raw=atob(await read(x.uri,at+j,Math.min(262144,buf.length-j)))
     if(!raw.length)throw Error('empty')
     for(let i=0;i<raw.length;i++)buf[j++]=raw.charCodeAt(i)
    }
   }
   return buf.subarray(at-base,at-base+n)
  }
  const m=await probeVideo(size,bytes)
  if(m.codec&&size===Number(x.size))x.spec={...m,size:x.size}
  return m
 })().catch(()=>({})).finally(()=>probing.delete(x))
 probing.set(x,job)
 return job
}
