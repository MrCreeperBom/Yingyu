'use strict'
const danNames={bili:'哔哩哔哩',baha:'巴哈姆特',local:'本地弹幕'}
const danKey=(x,k)=>'online1:'+k+':'+x.uri
let onlineRows={},netSeq=0,fileTarget
const netQueue=new Map()
function queryDan(kind,key){
 return new Promise((resolve,reject)=>{
  const id=++netSeq,timeout=setTimeout(()=>{netQueue.delete(id);reject(Error('连接超时，请重试'))},28000)
  netQueue.set(id,{resolve,reject,timeout,chunks:[]})
  native.online(id,kind,String(key))
 })
}
window.danResult=async(id,status,chunk)=>{
 const job=netQueue.get(id)
 if(!job)return
 if(!status){job.chunks.push(chunk);return}
 clearTimeout(job.timeout);netQueue.delete(id)
 try{
  if(status===302){
   if(!/^https?:\/\/(?:[\w-]+\.)*bilibili\.com\//i.test(chunk))throw Error('短链接无效，请粘贴完整番剧链接')
   job.resolve(chunk);return
  }
  if(status!==200)throw Error(status===-2?'连接超时，请重试或导入文件':status===-3?'连接被拒绝，请检查网络':status<0?'网络连接失败，请重试':[403,412].includes(status)?'平台拒绝访问或需要验证，可导入文件':'请求失败 '+status)
  let bytes=Uint8Array.from(atob(job.chunks.join('')),c=>c.charCodeAt(0))
  const decoder=new TextDecoder()
  if(bytes.length&&!/^\s*[<{\[]/.test(decoder.decode(bytes.subarray(0,128)))){
   let ok=false
   for(const format of ['deflate-raw','deflate','gzip']){
    try{
     const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format))
     const reader=stream.getReader(),parts=[]
     let size=0
     for(;;){
      const {value,done}=await reader.read()
      if(done)break
      if((size+=value.length)>16777216){reader.cancel();throw Error()}
      parts.push(value)
     }
     bytes=new Uint8Array(await new Blob(parts).arrayBuffer());ok=true;break
    }catch{}
   }
   if(!ok)throw Error('响应格式无法识别')
  }
  job.resolve(decoder.decode(bytes))
 }catch(err){job.reject(err)}
}
function shareLink(k,value){
 const text=value.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g,'').trim()
 // Prefer the actual URL over episode numbers or IDs in the surrounding caption.
 const links=text.match(/(?:https?:\/\/)?(?:(?:[\w-]+\.)*bilibili\.com|b23\.tv|ani\.gamer\.com\.tw)\/[a-z0-9_.~%\/?&=+#:@-]+/gi)||[]
 const found=links.find(link=>(k==='baha')===/^(?:https?:\/\/)?ani\.gamer\.com\.tw\//i.test(link))
 if(!found)return text
 return found.replace(/[.,;!?)]+$/,'')
}
function danId(k,value){
 const s=shareLink(k,value)
 if(k==='baha'){
  const id=s.match(/(?:[?&]sn=|(?:^|[^a-z])sn\s*[:=]?\s*|^)(\d{1,16})(?!\d)/i)?.[1]
  if(id)return {kind:'sn',id}
 }else{
  const short=s.match(/^(?:https?:\/\/)?b23\.tv\/([\w-]{1,48})(?:[/?#]|$)/i)
  if(short)return {kind:'short',id:short[1]}
  const param=s.match(/[?&](ep_id|season_id)=(\d{1,16})(?!\d)/i)
  if(param)return {kind:param[1].toLowerCase()==='ep_id'?'ep':'ss',id:param[2]}
  const m=s.match(/BV([0-9a-z]{10})|(?:^|[^a-z0-9])(av|ss|ep|cid)\s*[:=]?\s*(\d{1,16})/i)
  if(m)return {kind:m[1]?'bv':m[2].toLowerCase(),id:m[1]?'BV'+m[1]:m[3],page:+(s.match(/[?&]p=(\d+)/)?.[1]||1)}
 }
 throw Error(k==='baha'?'请填写动画疯单集链接或 SN':'请填写 BV、AV、EP、SS、CID 或完整链接')
}
function mapEpisodes(x,episodes,index){
 const group=seriesOf(x).sort(byName),at=group.indexOf(x)
 if(index<0||at<0||!episodes[index])throw Error('未找到对应集数')
 return group.map((item,i)=>[item,episodes[index+i-at]]).filter(pair=>pair[1])
}
async function resolveDan(x,k,value,series){
 const parsed=danId(k,value)
 const {kind,id,page}=parsed.kind==='short'?danId(k,await queryDan('short',parsed.id)):parsed
 if(kind==='cid'||kind==='sn'&&!series)return [[x,{kind,id}]]
 if(kind==='sn'){
  const html=await queryDan('series',id),links=new Map()
  const season=html.match(/<section\b[^>]*class=["'][^"']*\bseason\b[^"']*["'][^>]*>([\s\S]+?)<\/section>/i)?.[1]||html
  for(const m of season.matchAll(/<a\b[^>]*href=["'][^"']*animeVideo\.php\?sn=(\d+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi)){
   const number=m[2].replace(/<[^>]*>/g,'').trim()
   if(/^\d+$/.test(number)&&!links.has(+number))links.set(+number,{kind,id:m[1]})
  }
  const episodes=[...links].sort((a,b)=>a[0]-b[0]).map(e=>e[1])
  if(episodes.length<2||!episodes.some(e=>e.id===id))throw Error('未取得剧集目录，请用单集下载或导入文件')
  return mapEpisodes(x,episodes,episodes.findIndex(e=>e.id===id))
 }
 const response=JSON.parse(await queryDan(kind,id))
 const season=kind==='ep'||kind==='ss'
 let list=season?response.result?.episodes:response.data?.pages
 // Some regional editions publish the episode list only in the season directory.
 if(season&&(response.code===-404||response.code===0&&!list?.length)){
  let seasonId=id
  if(kind==='ep'){
   const meta=JSON.parse(await queryDan('seasonInfo',id))
   seasonId=meta.result?.season_id
   if(!seasonId)throw Error('未找到番剧，请检查 EP 链接或改用 SS 链接')
  }
  const catalog=JSON.parse(await queryDan('sections',seasonId))
  if(catalog.code!==0)throw Error(catalog.message||'未取得公开剧集目录')
  list=catalog.result?.main_section?.episodes
 }else if(response.code!==0)throw Error(response.code===-404?'未找到视频，港澳台番剧请使用 EP 或 SS 链接':response.message||'未找到视频')
 if(!list?.length)throw Error('未找到剧集')
 const episodes=list.map(e=>e.cid?{kind:'cid',id:String(e.cid),title:e.long_title||e.part||e.title}:null)
 const index=kind==='ep'?list.findIndex(e=>String(e.id)===id):kind==='ss'?seriesOf(x).sort(byName).indexOf(x):page-1
 const pairs=mapEpisodes(x,episodes,index)
 return series?pairs:pairs.filter(([item])=>item===x)
}
function decodeDan(k,text){
 if(/^\s*(?:<!doctype|<html)/i.test(text))throw Error('平台需要验证，请改用文件导入')
 if(k==='baha'&&/^\s*[\[{]/.test(text)&&!/^\s*\[Script/i.test(text)){
  const data=JSON.parse(text),list=Array.isArray(data)?data:data.data
  if(Array.isArray(list)&&list.some(r=>r?.position!=null))
   text=JSON.stringify(list.map(r=>({time:r.time/10,text:r.text,color:r.color,mode:[1,5,4][+r.position]||1})))
 }
 const rows=parseDan(text).filter(r=>r.t>=0&&r.s)
 if(!rows.length)throw Error('未取得弹幕，可重试或导入文件')
 return rows
}
function mergedDan(x,local,remote){
 if(!x)return []
 if(!x.danMix&&!Object.keys(remote).length)return local.sort((a,b)=>a.t-b.t)
 const all=[],seen=new Map()
 for(const k of ['local','bili','baha']){
  const cfg=x.danMix?.[k]
  if(cfg?.off)continue
  for(const b of (k==='local'?local:remote[k]||[]))all.push({...b,t:b.t+(cfg?.offset||0),origin:k})
 }
 return all.sort((a,b)=>a.t-b.t).filter(b=>{
  if(x.danMix?.dedup===false)return true
  const key=normalize(b.s)||b.s,prev=seen.get(key)
  if(prev&&prev.origin!==b.origin&&b.t-prev.t<=1.5)return false
  seen.set(key,b);return true
 })
}
function sourceConfig(x,k){
 x.danMix??={}
 return x.danMix[k]??={}
}
async function cacheDan(x,k,item,rows){
 if(!db)await Promise.race([dbReady,new Promise(r=>setTimeout(r,1200))])
 if(!db)throw Error('离线存储不可用')
 await new Promise((resolve,reject)=>{
  const tx=db.transaction('posters','readwrite')
  tx.oncomplete=resolve
  tx.onabort=()=>reject(Error('缓存空间不足'))
  tx.objectStore('posters').put({item,rows},danKey(x,k))
 })
 if(current===x){onlineRows[k]=rows;filterDan()}
}
async function downloadDan(x,k,item,prior){
 const data=await queryDan(item.kind,item.id)
 const rows=decodeDan(k,data)
 if(sourceConfig(x,k).item!==(arguments.length===4?prior:item))throw Error('来源已更改')
 await cacheDan(x,k,item,rows)
 return rows.length
}
async function restoreOnline(x,id){
 for(const k of ['bili','baha']){
  const cfg=x.danMix?.[k]
  if(!cfg?.item)continue
  const item=cfg.item,record=await getRecord(danKey(x,k))
  if(current!==x||id!==token||cfg.item!==item)return
  if(record?.item.id===item.id&&record.item.kind===item.kind){
   onlineRows[k]=record.rows;filterDan()
  }else if(!cfg.off&&item.kind!=='file'){
   downloadDan(x,k,item).catch(err=>{if(current===x)notice(danNames[k]+' · '+err.message)})
  }
 }
}
async function importOnline(files){
 if(!fileTarget||!files.length)return
 const {x,k}=fileTarget;fileTarget=null
 try{
  const f=files[0],rows=decodeDan(k,await textOf(f)),item={kind:'file',id:f.uri,title:f.name}
  await cacheDan(x,k,item,rows)
  Object.assign(sourceConfig(x,k),{item,off:false,link:'',season:null});save()
  if(current===x)onlinePanel()
 }catch(e){notice(e.message)}
}
function onlinePanel(){
 const x=current
 if(!x)return
 panel('弹幕来源',()=>$('dm').click())
 const mix=x.danMix??={}
 const toggle=(parent,title,checked,fn)=>{
  const label=el(parent,'label'),text=el(label,'span',title),i=el(label,'input')
  i.type='checkbox';i.checked=checked;i.onchange=()=>{fn(i.checked);save();filterDan()}
  return text
 }
 toggle(sheet,'合并重复弹幕 · 1.5 秒内',mix.dedup!==false,on=>mix.dedup=on)
 for(const k of ['bili','baha','local']){
  const cfg=sourceConfig(x,k),card=el(sheet,'section');card.className='danCard'
  const title=toggle(card,danNames[k],!cfg.off,on=>{
   cfg.off=!on
   if(on&&!onlineRows[k]&&cfg.item&&cfg.item.kind!=='file'){
    status.textContent='正在下载…'
    downloadDan(x,k,cfg.item).then(summary).catch(e=>status.textContent=e.message)
   }
  })
  const status=el(card,'small')
  const summary=()=>{
   const count=k==='local'?sources.flat().length:onlineRows[k]?.length||0
   status.textContent=(cfg.item?.title?cfg.item.title+' · ':'')+(count?count+' 条':cfg.item?'尚未缓存':'未添加')
  }
  summary()
  if(k!=='local'){
   const input=el(card,'input')
   input.type='text';input.autocomplete='off';input.value=cfg.link||''
   input.setAttribute('aria-label',danNames[k]+'网址')
   input.addEventListener('input',e=>{
    if(e.isComposing)return
    const link=shareLink(k,input.value)
    if(link!==input.value&&link.includes('/'))input.value=link
   })
   input.placeholder=k==='bili'?'粘贴视频链接 · 港澳台番剧请用 EP / SS':'粘贴动画疯单集链接或 SN'
   const buttons=el(card,'div')
   const button=(text,fn)=>{const b=el(buttons,'button',text);b.onclick=fn;return b}
   async function fetchSource(series){
    if(current!==x)return
    const value=input.value.trim()
    status.textContent='正在匹配…';buttons.inert=true
    try{
     const pairs=await resolveDan(x,k,value,series)
     if(!pairs.length||current!==x)return
     const item=pairs.find(([v])=>v===x)[1]
     const prior=cfg.item
     const count=await downloadDan(x,k,item,prior)
     const season=series?Date.now().toString(36)+'-'+Math.random().toString(36).slice(2):cfg.season
     cfg.season=season
     cfg.item=item
     const parsed=danId(k,value)
     cfg.off=false;cfg.link=parsed.kind==='short'?'https://b23.tv/'+parsed.id:parsed.kind+parsed.id+(parsed.page>1?'?p='+parsed.page:'');title.nextElementSibling.checked=true
     for(const [video,entry] of pairs){
      if(video===x)continue
      Object.assign(sourceConfig(video,k),{item:entry,link:entry.kind+entry.id,off:false,season})
     }
     save();if(current===x)filterDan()
     status.textContent='已缓存 '+count+' 条'+(series?' · 已关联 '+pairs.length+' 集':'')
    }catch(err){status.textContent=err instanceof SyntaxError?'平台返回异常，请稍后重试':err.message}
    finally{buttons.inert=false}
   }
   button('下载本集',()=>fetchSource(false))
   button('关联整季',()=>fetchSource(true))
   button('导入文件',()=>{fileTarget={x,k};choose('onlineFile')})
   button('清除',()=>{
    sheet.querySelector('.cancelClear')?.click()
    const group=siblings(parentOf(x.uri)).filter(v=>{
     const c=v.danMix?.[k]
     return c?.item&&c.item.kind!=='file'&&(cfg.season?c.season===cfg.season:!c.season)
    })
    if(!cfg.item&&!group.length){input.value='';summary();return}
    const choice=el(card,'div');choice.className='clearChoice';buttons.after(choice);buttons.hidden=true
    const batch=group.length>0&&(!cfg.item||group.length>1)&&cfg.item?.kind!=='file'
    const scope=cfg.season?'本次关联':'同目录未分组'
    el(choice,'small',batch?'整季将清除'+scope+'的 '+group.length+' 集'+danNames[k]+'弹幕和缓存，保留其他来源。':'只移除本集的'+danNames[k]+'弹幕和缓存，保留原文件。')
    function cancel(){choice.remove();buttons.hidden=false}
    function remove(items){
     for(const video of items){
      const c=video.danMix[k]
      delete c.item;delete c.link
      posterStore('delete',danKey(video,k))
      if(current===video)delete onlineRows[k]
     }
     input.value='';save();filterDan();summary();cancel()
     notice('已清除 '+items.length+' 集'+danNames[k]+'弹幕')
    }
    if(cfg.item)el(choice,'button','仅清除本集').onclick=()=>remove([x])
    if(batch)el(choice,'button','清除整季').onclick=()=>remove(group)
    const no=el(choice,'button','取消');no.className='cancelClear';no.onclick=cancel
   })
  }
  const l=el(card,'label'),txt=el(l,'span'),i=el(l,'input')
  Object.assign(i,{type:'range',min:-60,max:60,step:.1,value:cfg.offset||0})
  txt.textContent='延迟';const out=el(l,'output')
  const update=()=>out.textContent=(+i.value>0?'+':'')+i.value+' 秒'
  update();resetSlider(i,0,danNames[k]+'延迟')
  let frame
  i.oninput=()=>{cfg.offset=+i.value;update();cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{if(current===x)filterDan()})}
  i.onchange=save
 }
 el(sheet,'p','整季按同目录片名顺序关联，打开对应集时下载并缓存。请用当前集的链接，SS 从第一集开始。')
}

