'use strict'
;(()=>{
const bridge=window.VideoLan||window.Harmony
const tip=notice
let suspended=false,lastNotify=0
const put=(key,value)=>localStorage.setItem('video-'+key,JSON.stringify(value))
const get=(key,fallback)=>load('video-'+key,fallback)
const pending=new Map(get('waiting',[]))
const fingerprinting=new WeakMap()
async function fingerprint(x){
 const size=Number(x.size)
 if(!(size>0))throw Error('size')
 if(x.lanSize===size&&x.lanId)return x.lanId
 if(fingerprinting.has(x))return fingerprinting.get(x)
 const job=(async()=>{
  const n=Math.min(size,8192),buf=new Uint8Array(n*3)
  let offset=0
  for(const p of [0,Math.floor((size-n)/2),size-n]){
   const b=atob(await read(x.uri,p,n))
   if(b.length!==n)throw Error('incomplete')
   for(let i=0;i<n;i++)buf[offset++]=b.charCodeAt(i)
  }
  if(size!==Number(x.size))throw Error('changed')
  const id=size+'-'+btoa(String.fromCharCode(...nacl.hash(buf).slice(0,24)))
  x.lanSize=size;x.lanId=id
  return id
 })().finally(()=>fingerprinting.delete(x))
 fingerprinting.set(x,job);return job
}
const stamp=x=>Number(x.lanAt||x.last||0)
const newer=(a,b)=>!b||a[2]>b[2]||a[2]===b[2]&&a[1]>b[1]
// A record is [word, edit time, enabled]. Keep removals across offline merges.
const waitingWords=new Map(get('waitingWords',[]))
const validId=id=>typeof id==='string'&&/^\d{1,16}-[a-zA-Z0-9+/]{32}$/.test(id)
const validEdit=(time,flag)=>Number.isSafeInteger(time)&&time>=0&&time<=Date.now()+300000&&(flag===0||flag===1)
function mergeWords(base,updates){
 const words=new Map(base.map(r=>[r[0],r]))
 let changed=false
 for(const r of updates){
  if(!Array.isArray(r)||r.length!==3||typeof r[0]!=='string'||!r[0].trim()||!validEdit(r[1],r[2]))continue
  const old=words.get(r[0])
  if(!old||r[1]>old[1]||(r[1]===old[1]&&r[2]<old[2])){
   words.set(r[0],r);changed=true
  }
 }
 return changed?[...words.values()]:base
}
function records(x){
 const obj=x||opt
 return obj.wordOps??=(x?x.episodeWords||[]:opt.words).map(w=>[w,0,1])
}
function updateWords(x,edits){
 const base=records(x),next=mergeWords(base,edits)
 if(base===next)return false
 const obj=x||opt
 obj.wordOps=next
 obj[x?'episodeWords':'words']=next.filter(r=>r[2]).map(r=>r[0])
 return true
}
window.lanWord=(x,word,enabled)=>{
 const old=records(x).find(r=>r[0]===word)
 updateWords(x,[[word,Math.max(Date.now(),(old?.[1]||0)+1),+enabled]])
 window.syncChanged()
}
window.lanFuzzy=()=>{
 opt.fuzzyAt=Math.max(Date.now(),(opt.fuzzyAt||0)+1)
 window.syncChanged()
}
async function receiveFilters(data){
 let changed=false
 if(data){
  if(Array.isArray(data[1]))changed=updateWords(null,data[1])
  const f=data[2]
  if(Array.isArray(f)&&validEdit(f[0],f[1])&&(f[0]>(opt.fuzzyAt||0)||f[0]===(opt.fuzzyAt||0)&&f[1]>+!!opt.fuzzy)){
   opt.fuzzyAt=f[0];opt.fuzzy=!!f[1];changed=true
  }
  if(Array.isArray(data[3]))for(const pair of data[3]){
   if(!Array.isArray(pair)||!validId(pair[0])||!Array.isArray(pair[1]))continue
   const ops=mergeWords(waitingWords.get(pair[0])||[],pair[1])
   if(ops.length)waitingWords.set(pair[0],ops)
  }
 }
 const sizes=new Set([...waitingWords.keys()].map(k=>Number(k.split('-')[0])))
 const matched=new Set()
 for(const x of library.slice()){
  if(!sizes.has(Number(x.size)))continue
  let id
  try{id=await fingerprint(x)}catch{continue}
  if(!library.includes(x)||!waitingWords.has(id))continue
  if(updateWords(x,waitingWords.get(id)))changed=true
  matched.add(id)
 }
 for(const id of matched)waitingWords.delete(id)
 put('waitingWords',[...waitingWords])
 if(changed){
  save();window.syncChanged()
  if(current)filterDan()
  document.querySelector('.wordList')?.dispatchEvent(new Event('filtersChanged'))
 }
}
async function exportProgress(){
 const rows=new Map(pending),episodes=new Map(waitingWords)
 let skipped=0
 for(const x of library.slice()){
  if(suspended||document.hidden)throw Error('paused')
  const progress=x.done||x.pos||x.lanAt
  if(!progress&&!x.wordOps?.length&&!x.episodeWords?.length)continue
  try{
   const id=await fingerprint(x),r=[id,Math.floor((x.pos||0)*1000),stamp(x),+!!x.done]
   if(x.wordOps?.length||x.episodeWords?.length)episodes.set(id,mergeWords(episodes.get(id)||[],records(x)))
   if(progress&&newer(r,rows.get(id)))rows.set(id,r)
  }catch{skipped++}
 }
 const payload=[...rows.values()].sort((a,b)=>b[2]-a[2]).slice(0,3499)
 payload.push(['filters1',records(null),[opt.fuzzyAt||0,+!!opt.fuzzy],[...episodes]])
 const code=JSON.stringify(payload)
 if(code.length>324000){tip('同步内容过多，请精简屏蔽词或观看记录');throw Error('sync size')}
 return {code,skipped}
}
async function importProgress(code){
 const rows=JSON.parse(code)
 if(!Array.isArray(rows)||rows.length>3500)throw Error('records')
 for(const r of rows){
  if(!Array.isArray(r)||r.length!==4||!/^\d{1,16}-[a-zA-Z0-9+/]{32}$/.test(r[0])||
   !Number.isSafeInteger(r[1])||r[1]<0||r[1]>604800000||
   !Number.isSafeInteger(r[2])||r[2]<0||r[2]>Date.now()+300000||![0,1].includes(r[3]))continue
  if(newer(r,pending.get(r[0])))pending.set(r[0],r)
 }
 await receiveFilters(rows.find(r=>Array.isArray(r)&&r[0]==='filters1'))
 if(!pending.size)return {applied:0}
 const sizes=new Set([...pending.keys()].map(id=>Number(id.split('-')[0])))
 let applied=0
 for(const x of library.slice()){
  if(!sizes.has(Number(x.size)))continue
  let id
  try{id=await fingerprint(x)}catch{continue}
  const r=pending.get(id)
  if(!r||!library.includes(x))continue
  if(current===x&&(!v.paused||scrub||v.seeking||restoring))continue
  pending.delete(id)
  if(!newer(r,[id,Math.floor((x.pos||0)*1000),stamp(x)]))continue
  x.pos=r[1]/1000;x.lanAt=r[2];x.done=!!r[3];x.manualDone=x.done
  if(x===current&&v.readyState>=1&&x.pos<v.duration)v.currentTime=x.pos
  if(localStorage.getItem('lastVideo')===x.uri)localStorage.setItem('playhead',JSON.stringify([x.uri,x.pos]))
  applied++
 }
 while(pending.size>3500)pending.delete(pending.keys().next().value)
 put('waiting',[...pending])
 if(applied){save();if(!$('home').hidden&&!editing&&!(typeof selection!=='undefined'&&selection))render();tip('已同步 '+applied+' 部视频的观看记录')}
 return {applied}
}
window.lanMark=x=>{
  x.lanAt=Date.now()
  if(!trusted.size)return
  if(x!==current||v.paused||v.ended||x.lanAt-lastNotify>=15000){
   lastNotify=x.lanAt;window.syncChanged()
  }
}
v.addEventListener('pause',()=>{
 if(trusted.size)window.syncChanged()
 if(pending.size||waitingWords.size)window.lanMatch()
})
window.lanMatch=()=>{
 if(!pending.size&&!waitingWords.size)return
 peerSerial=peerSerial.then(()=>importProgress('[]')).catch(()=>{})
}
function cryptoKit(){if(!window.nacl)throw Error('无法加载加密组件')}
function drawPairs(){
 const area=$('lanPeers')
 if(!area)return
 area.replaceChildren()
 for(const [id,v] of trusted){
  const line=el(area,'div');line.className='lanRow'
  const name=el(line,'div','已配对 · '+id.slice(0,6))
  el(name,'small',v.last?'上次同步 '+new Date(v.last).toLocaleString():'等待同步')
  el(line,'button','解除配对').onclick=()=>{
   trusted.delete(id);peerSessions.delete(v.secret);persistPeers()
   if(!trusted.size){pending.clear();put('waiting',[]);peerCache=null;if(!invite)endInvite()}
  }
 }
 if(trusted.size)el(area,'button','立即同步').onclick=()=>{
  for(const v of trusted.values()){const st=peerState(v);st.next=0;st.sent=null}
  window.syncChanged();peerWake();tip('正在查找已配对设备…')
 }
}
const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
function startPair(code){
 if(!bridge?.relay)return tip('此版本未启用局域网接口')
 endInvite()
 const secret=btoa(String.fromCharCode(...nacl.hash(new TextEncoder().encode('YingyuVideo1/'+code)).slice(0,32)))
 invite={secret,id:'',ip:'',until:Date.now()+120000}
 peerWake()
}
$('lanSync').onclick=()=>window.lanPanel()
window.lanPanel=()=>{
 panel('局域网同步')
 el(sheet,'p','两台设备连接同一局域网并打开黑边可调播放器。首次配对后自动同步播放进度、已阅状态、全局和本集弹幕屏蔽词及模糊匹配设置。不会发送视频文件。')
 const box=el(sheet,'div');box.className='lanBox'
 const output=el(box,'div')
 const field=el(box,'input');field.type='text';field.placeholder='输入另一台设备的配对码';field.maxLength=32
 field.autocomplete='off';field.spellcheck=false
 const buttons=el(box,'div');buttons.className='lanRow'
 el(buttons,'button','生成配对码').onclick=()=>{
  const code=[...nacl.randomBytes(20)].map(n=>alphabet[n&31]).join('')
  startPair(code);field.value=''
  output.textContent=code.match(/.{4}/g).join(' ')
 }
 el(buttons,'button','连接设备').onclick=()=>{
  const code=field.value.toUpperCase().replace(/[\s-]/g,'')
  if(code.length!==20||[...code].some(c=>!alphabet.includes(c)))return tip('请输入完整的 20 位配对码')
  startPair(code);field.value='';output.textContent='正在查找发送端…'
 }
 el(box,'p','配对码 2 分钟有效。请留在本页，只与自己的设备配对。')
 el(sheet,'div').id='lanPeers';drawPairs()
}
function watchPair(){
 const output=document.querySelector('.lanBox>div')
 if(output)output.textContent=''
}
new MutationObserver(()=>{if(invite&&($('shade').hidden||!$('lanPeers')))endInvite()}).observe($('shade'),{attributes:true,attributeFilter:['hidden'],childList:true,subtree:true})
function sealProgress(code,key){
 const nonce=nacl.randomBytes(24)
 const box=nacl.secretbox(new TextEncoder().encode(code),nonce,key)
 const bytes=new Uint8Array(24+box.length)
 bytes.set(nonce);bytes.set(box,24)
 let raw=''
 for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192))
 return btoa(raw)
}
function localIP(ip){
 return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)&&ip.split('.').length===4&&ip.split('.').every(v=>/^\d{1,3}$/.test(v)&&+v<256)
}

function relay(ip,data=''){if(ip==='close'||!suspended)bridge?.relay?.(ip,data)}
const trusted=new Map(get('trusted-v1',[]))
const peerSessions=new Map()
let invite=null,peerTimer,peerRunning=false,peerSerial=Promise.resolve(),peerDirty=1,peerCache
function peerRandom(n){return btoa(String.fromCharCode(...nacl.randomBytes(n)))}
function peerId(){
 let id=get('peerDevice','')
 if(!id){id=peerRandom(12);put('peerDevice',id)}
 return id
}
function peerState(v){
 if(!peerSessions.has(v.secret))peerSessions.set(v.secret,{
  key:Uint8Array.from(atob(v.secret),c=>c.charCodeAt(0)),nonce:peerRandom(12),seen:0,next:0,ack:0
 })
 return peerSessions.get(v.secret)
}
function endInvite(){
 if(invite){peerSessions.delete(invite.secret);invite=null}
 if(!trusted.size){clearTimeout(peerTimer);peerDue=0;relay('close')}
}
function persistPeers(){
 put('trusted-v1',[...trusted])
 drawPairs()
}
function sendPeer(v,type,body='',dest=v.ip){
 if(!dest||document.hidden||!(invite===v||trusted.get(v.id)===v))return
 const st=peerState(v)
 const text=JSON.stringify([peerId(),st.nonce,st.remote||'',type,body])
 relay(dest,'YV1:'+sealProgress(text,st.key))
}
function greet(v){
 const st=peerState(v)
 if(v.ip)sendPeer(v,'hello')
 if(!v.ip||v!==invite){
  if(Date.now()-st.seen>24000)sendPeer(v,'hello','','255.255.255.255')
 }
 st.next=Date.now()+(invite===v?1400:12000)
}
function trust(v,id,ip){
 const old=trusted.get(id)
 if(old)peerSessions.delete(old.secret)
 trusted.set(id,v);v.id=id;v.ip=ip;delete v.until;invite=null
 persistPeers()
 watchPair()
 tip('配对成功，已开启自动同步')
}
function peerPacket(ip,data){
 if(suspended||document.hidden||!localIP(ip)||!window.nacl||!data.startsWith('YV1:')||data.length>1250)return
 try{
  const bytes=Uint8Array.from(atob(data.slice(4)),c=>c.charCodeAt(0))
  for(const v of [...trusted.values(),...(invite?[invite]:[])]){
   const st=peerState(v),plain=nacl.secretbox.open(bytes.slice(24),bytes.slice(0,24),st.key)
   if(!plain)continue
   const [id,nonce,echo,type,body]=JSON.parse(new TextDecoder().decode(plain))
   if(id===peerId()||(v.id&&v.id!==id)||!/^[a-zA-Z0-9+/]{16}$/.test(id)||!/^[a-zA-Z0-9+/]{16}$/.test(nonce))return
   if(type==='hello'||type==='reply'){
    const fresh=st.remote!==nonce
    if(fresh){st.remote=nonce;st.sent=null;st.out=null;st.inbox=null}
    if(type==='hello'||fresh)sendPeer(v,'reply','',ip)
   }
   if(st.remote!==nonce||echo!==st.nonce)return
   if(v===invite){
    if(v.until<Date.now())return
    trust(v,id,ip)
    sendPeer(v,'reply')
   }
   if(v.ip!==ip){v.ip=ip;persistPeers()}
   const reconnect=Date.now()-st.seen>30000
   st.seen=Date.now()
   if(reconnect){st.sent=null;st.out=null}
   if(type==='part')receiveChunk(v,st,body)
   if(type==='ack'&&st.out&&body===st.out.id+'.'+st.out.i){
    if(++st.out.i===st.out.chunks.length){
     st.sent=st.out.version;st.out=null
     v.last=Date.now();persistPeers()
    }else transmit(v,st)
   }
   if(reconnect||!st.sent&&!st.out)peerSchedule(100)
   return
  }
 }catch{}
}
window.peerPacket=peerPacket
function receiveChunk(v,st,body){
 const [id,i,n,part]=body
 if(!Number.isInteger(i)||!Number.isInteger(n)||n<1||n>540||i<0||i>=n||typeof part!=='string'||part.length>600)return
 if(!st.inbox||st.inbox.id!==id){
  if(i!==0)return
  st.inbox={id,parts:[],n}
 }
 const box=st.inbox
 if(box.n!==n||i>box.parts.length)return
 if(i===box.parts.length)box.parts.push(part)
 if(i<n-1||box.done){sendPeer(v,'ack',id+'.'+i);return}
 if(box.busy)return
 box.busy=true
 peerSerial=peerSerial.then(async()=>{
  if(trusted.get(v.id)!==v||box!==st.inbox)return
  const code=box.parts.join('')
  if(code){
   const result=await importProgress(code,true)
   if(result.applied)window.syncChanged()
  }
  box.done=true;v.last=Date.now();persistPeers()
  sendPeer(v,'ack',id+'.'+i)
 }).catch(()=>{box.busy=false})
}
function transmit(v,st){
 const o=st.out
 o.retry=Date.now()+1350
 sendPeer(v,'part',[o.id,o.i,o.chunks.length,o.chunks[o.i]])
}
let peerDue=0
function peerSchedule(delay){
 if(peerDue>Date.now()&&peerDue<=Date.now()+delay)return
 peerDue=Date.now()+delay
 clearTimeout(peerTimer)
 if(!suspended&&!document.hidden&&(invite||trusted.size))peerTimer=setTimeout(peerTick,delay)
}
function peerWake(){
 if(suspended||document.hidden||(!invite&&!trusted.size))return
 relay('open')
 for(const st of peerSessions.values())st.next=0
 peerSchedule(250)
}
window.syncChanged=()=>{
 peerDirty++
 if(trusted.size)peerSchedule(850)
}
async function peerTick(){
 peerDue=0
 if(peerRunning){peerSchedule(500);return}
 if(suspended||document.hidden||(!invite&&!trusted.size))return
 peerRunning=true
 try{
  await cryptoKit()
  relay('open')
  if(invite&&invite.until<Date.now()){endInvite();watchPair();tip('长期配对尚未确认，请重新配对')}
  for(const v of [...trusted.values(),...(invite?[invite]:[])]){
   const st=peerState(v),now=Date.now()
   if(now>=st.next)greet(v)
   if(v===invite||now-st.seen>30000)continue
   if(st.out){if(now>=st.out.retry)transmit(v,st);continue}
   if(st.sent===peerDirty)continue
   const version=peerDirty
   if(peerCache?.version!==version){
    const {code,skipped}=await exportProgress(true)
    peerCache={version,code}
    if(skipped)setTimeout(()=>window.syncChanged(),30000)
   }
   if(suspended||document.hidden||trusted.get(v.id)!==v)continue
   st.out={version,id:peerRandom(9),chunks:peerCache.code.match(/[\s\S]{1,600}/g)||[''],i:0}
   transmit(v,st)
  }
 }catch{}finally{
  peerRunning=false
  const now=Date.now()
  let delay=12000
  for(const st of peerSessions.values()){
   delay=Math.min(delay,Math.max(200,st.next-now))
   if(st.out&&now-st.seen<30000)delay=Math.min(delay,Math.max(200,st.out.retry-now))
  }
  peerSchedule(invite?750:delay)
 }
}

window.lanPause=()=>{suspended=true;clearTimeout(peerTimer);peerDue=0;relay('close');peerSessions.clear();endInvite();watchPair()}
window.lanResume=()=>{suspended=false;peerDirty++;peerWake()}
document.addEventListener('visibilitychange',()=>document.hidden?window.lanPause():window.lanResume())
window.addEventListener('pagehide',window.lanPause)
window.addEventListener('pageshow',window.lanResume)
window.addEventListener('online',peerWake)
window.lanMatch();peerWake()
})()
