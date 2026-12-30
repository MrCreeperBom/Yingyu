'use strict'
const simplify=s=>String(s).replace(/[\u3400-\u9fff]/g,c=>simple[c]||c)
const seconds=s=>s.trim().replace(',','.').split(':').reduce((n,x)=>60*n+Number(x),0)
function cues(text){
 const out=[]
 text=text.replace(/\r/g,'')
 function push(a,b,s,event){
  a=seconds(a);b=seconds(b)
  s=s.replace(/\{[^}]*\}|<[^>]*>/g,'').replace(/\\[Nn]/g,'\n').trim()
  if(b>a&&(s||event))out.push({a,b,s,event})
 }
 for(const m of text.matchAll(/^Dialogue:\s*[^,]*,([^,]+),([^,]+),(?:[^,]*,){6}(.*)$/gmi))push(m[1],m[2],m[3],m[0])
 for(const block of text.split(/\n\s*\n/)){
  const m=block.match(/([\d:.,]+)\s*-->\s*([\d:.,]+)[^\n]*\n([\s\S]+)/)
  if(m)push(m[1],m[2],m[3])
 }
 if(out.some(r=>r.event)&&/\[V4\+? Styles\]/i.test(text))out.header=text
 return out.sort((x,y)=>x.a-y.a)
}
function parseDan(text){
 const out=[]
 function add(t,s,m=1,c=16777215){
  if(!s||!Number.isFinite(+t))return
  const color=/^#[\da-f]{6}$/i.test(c)?c:'#'+((+c||0)&0xffffff).toString(16).padStart(6,'0')
  out.push({t:+t,s:simplify(s).replace(/\s+/g,' ').trim(),mode:+m===5?'top':+m===4?'bottom':'scroll',color})
 }
 if(text.trim().startsWith('<')){
  const doc=new DOMParser().parseFromString(text,'application/xml')
  for(const d of doc.querySelectorAll('d,comment,chat')){
   const p=(d.getAttribute('p')||'').split(',')
   add(d.hasAttribute('vpos')?d.getAttribute('vpos')/100:p[0],d.textContent,p[1],p[3])
  }
 }else if(/^\s*[\[{]/.test(text)&&! /^\s*\[Script/i.test(text)){
  function visit(o){
   if(Array.isArray(o)){for(const x of o)visit(x);return}
   if(!o||typeof o!=='object')return
   if(o.chat)return visit(o.chat)
   const s=o.m??o.content??o.text??o.message
   if(s==null){for(const k of ['data','comments','danmaku','danmakus','elems','list','result'])visit(o[k]);return}
   const p=String(o.c||o.p||'').split(',')
   const t=o.progress!=null?o.progress/1000:o.vpos!=null?o.vpos/100:o.time??o.t??p[0]
   add(t,s,o.mode??(o.c?p[2]:p[1]),o.color??(o.c?p[1]:p.length===4?p[2]:p[3]))
  }
  visit(JSON.parse(text))
 }else for(const x of cues(text))add(x.a,x.s)
 return out
}
const normalize=s=>simplify(s).normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}\u200b-\u200f]/gu,'')
function blocked(s,words,fuzzy){
 if(!fuzzy)return words.some(w=>s.includes(w))
 const a=normalize(s)
 return words.some(w=>{
  const b=normalize(w)
  if(!b)return s.includes(w)
  if(a.includes(b))return true
  if(b.length<2)return false
  for(let i=0;i<a.length;i++){
   let j=0
   for(let k=i;k<a.length&&k<i+b.length+2;k++)if(a[k]===b[j]&&++j===b.length)return true
  }
  return false
 })
}
function lower(arr,t,key){
 let a=0,b=arr.length
 while(a<b){const m=(a+b)>>1;if(arr[m][key]<t)a=m+1;else b=m}
 return a
}
let bullets=[],subs=[],active=[],cursor=0,last=-Infinity,frameId
function resetDan(){
 active=[];last=-Infinity;$('dan').replaceChildren()
}
function tick(){
 cancelAnimationFrame(frameId)
 const time=v.currentTime,t=time-opt.offset
 if(!v.paused&&(subs.length||opt.show&&bullets.length))frameId=requestAnimationFrame(tick)
 if(effectTick(time-opt.delay)){if($('caption').firstChild)$('caption').textContent=''}else if(subs.length){
  const at=time-opt.delay,lines=[]
  for(let i=lower(subs,at+.001,'a')-1;i>=0&&subs[i].max>at;i--)
   if(subs[i].b>at)lines.unshift(subs[i].s)
  const s=lines.join('\n')
  if($('caption').textContent!==s)$('caption').textContent=s
 }
 if(!opt.show||!bullets.length||v.seeking)return
 drawDan(t)
}
// Rebuild the visible lanes even while paused after rotation, zoom or dock changes.
function observeDanSize(){
 new ResizeObserver(([entry])=>{
 danRect=entry.contentRect
 if(!current||!opt.show||!bullets.length||v.seeking)return
 resetDan();drawDan(v.currentTime-opt.offset)
 }).observe($('dan'))
}
let danRect=null
const danWidths=new WeakMap()
function drawDan(time){
 const box=$('dan'),w=danRect?.width??box.clientWidth,h=danRect?.height??box.clientHeight
 const band=stage.classList.contains('danBelow')
 const row=band?Math.min(opt.size+6,h):opt.size+6
 if(row<14)return
 const size=band?Math.min(opt.size,Math.floor(row*.8)):opt.size
 if(box.style.fontSize!==size+'px')box.style.fontSize=size+'px'
 const rows=band&&h>=row?Math.max(1,Math.floor(h*opt.area/100/row)):Math.floor(h*opt.area/100/row)
 if(!w||!rows)return
 // AVPlayer may report a slightly earlier timestamp than the interpolated clock.
 // A real seek invalidates last explicitly, even if the seek distance is tiny.
 if(last!==-Infinity&&(time<last-.5||time-last>.8))resetDan()
 if(last!==-Infinity&&v.paused)return
 const t=Math.max(time,last)
 if(!active.length&&last!==-Infinity&&(cursor>=bullets.length||bullets[cursor].t>t)){last=t;return}
 if(last===-Infinity){
  // Replay lane occupancy before the target, including the tail of long comments.
  cursor=lower(bullets,t-Math.max(8,opt.duration*2+4),'t')
 }
 last=t
 function expire(at){
  for(let i=active.length-1;i>=0;i--){
   if(active[i].end>at)continue
   active[i].node?.remove()
   active.splice(i,1)
  }
 }
 while(cursor<bullets.length&&bullets[cursor].t<=t){
  const b=bullets[cursor++],moving=b.mode==='scroll'
  if(!opt[b.mode])continue
  expire(b.t)
  if(active.length>=opt.limit)continue
  const lanes=moving?rows:Math.min(3,rows)
  for(let lane=0;lane<lanes;lane++){
   const y=lane
   if(active.some(x=>x.y===y&&(!moving||!x.moving||x.start+(x.width+16)/x.speed>b.t)))continue
   let node,measure=danWidths.get(b)
   if(!measure||measure.size!==size){
    node=el(box,'div',b.s)
    measure={width:node.offsetWidth,size}
    danWidths.set(b,measure)
   }
   const width=measure.width,speed=w/opt.duration,end=b.t+(moving?(w+width)/speed:4)
   if(end>t){
    node??=el(box,'div',b.s)
    if(band)node.style.lineHeight=row+'px'
    node.style.top=y*row+'px';node.style.color=opt.colors?b.color:'white'
    if(!moving)node.style.transform='translate3d('+(w-width)/2+'px,0,0)'
   }else{node?.remove();node=null}
   active.push({node,y,width,moving,speed,start:b.t,end})
   break
  }
 }
 expire(t)
 for(const x of active)if(x.moving)x.node.style.transform='translate3d('+(w-(t-x.start)*x.speed)+'px,0,0)'
}
