'use strict'
let standby=false,session=0,strip=[],stripDuration=0,stillId=0
const imageUri=b=>'data:image/jpeg;base64,'+b
function paintStandby(x){
 if(current!==x||(!standby&&!restoring))return
 const time=x.pos||0,d=x.duration||0
 $('seek').value=d?1000*time/d:0
 $('seek').style.setProperty('--played',$('seek').value/10+'%')
 $('now').textContent=clock(time);$('end').textContent=clock(d)
 $('thin').style.transform='scaleX('+(d?time/d:0)+')'
}
async function pausedImage(x){
 const n=++stillId
 paintStandby(x)
 const img=$('still')
 img.hidden=false
 const cached=await getRecord(x.uri)
 if(n!==stillId||!standby)return
 if(cached)img.src=cached
 try{
  const raw=await read(x.uri,Math.round((x.pos||0)*1000000),1,-11)
  if(n===stillId&&standby&&raw)img.src=imageUri(raw)
 }catch{}
}
function stopStill(){
 standby=false;stillId++;$('still').hidden=true;$('still').removeAttribute('src')
}
function seekStill(time){
 current.pos=Math.max(0,Math.min(current.duration||0,time))
 localStorage.setItem('playhead',JSON.stringify([current.uri,current.pos]))
 save();pausedImage(current)
}
function nearestPreview(t){
 if(!strip.length||!stripDuration)return
 const idx=Math.round(t/stripDuration*(strip.length-1))
 for(let i=0;i<Math.ceil(strip.length/8);i++){
  const b=strip[idx+i]||strip[idx-i]
  if(b){showPreview(b);return}
 }
}
async function prepareStrip(x,d,id){
 if(!native||!isFinite(d)||d<1)return
 const key='strip16:'+x.uri
 const saved=await getRecord(key)
 if(id!==session)return
 const count=Math.min(161,Math.max(5,Math.ceil(d/5)+1))
 stripDuration=d
 strip=saved?.size==x.size&&saved.frames.length===count?saved.frames:Array(count).fill(null)
 const order=new Set([Math.round((x.pos||0)/d*(count-1)),0,count-1])
 for(let step=2;step<count*2;step*=2)for(let j=1;j<step;j+=2)order.add(Math.round(j*(count-1)/step))
 let dirty=0,failed=0
 for(const i of order){
  if(id!==session||failed>=3)break
  if(strip[i])continue
  do{await new Promise(r=>setTimeout(r,120))}while(id===session&&(document.hidden||scrub||frameBusy||performance.now()<stripResume))
  if(id!==session)break
  const at=Math.max(0,Math.min(d-.15,i*d/(count-1)))
  frameBusy=true
  try{
   const data=await read(x.uri,Math.round(at*1e6),0,-8)
   if(id!==session)break
   if(!data){failed++;continue}
   strip[i]=imageUri(data)
   if(++dirty%12===0)posterStore('put',key,{size:x.size,frames:strip})
  }catch{failed++}finally{frameBusy=false;if(framePending)nextFrame()}
 }
 if(id===session&&dirty)posterStore('put',key,{size:x.size,frames:strip})
}
