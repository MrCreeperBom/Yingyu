'use strict'
let standby=false,session=0,strip=[],stripDuration=0,stillId=0
const imageUri=b=>'data:image/jpeg;base64,'+b
function nearestPreview(t){
 if(!strip.length||!stripDuration)return
 const idx=Math.round(t/stripDuration*(strip.length-1))
 for(let i=0;i<Math.min(3,Math.ceil(strip.length/8));i++){
  const b=strip[idx+i]||strip[idx-i]
  if(b){showPreview(b);return}
 }
}
async function prepareStrip(x,d,id){
 if(!native||!isFinite(d)||d<1)return
 const key='stripDV1:'+x.uri
 const saved=await getRecord(key)
 if(id!==session)return
 const count=Math.min(161,Math.max(5,Math.ceil(d/5)+1))
 stripDuration=d
 strip=saved?.size==x.size&&saved.frames?.length===count?saved.frames:Array(count).fill(null)
 if(strip.every(Boolean))return
 const order=new Set([Math.min(count-1,Math.max(0,Math.round((x.pos||0)/d*(count-1)))),0,count-1])
 for(let step=2;step<count*2;step*=2)for(let j=1;j<step;j+=2)order.add(Math.round(j*(count-1)/step))
 let dirty=0,failed=0
 for(const i of order){
  if(id!==session||failed>=3)break
  if(strip[i])continue
  do{await new Promise(r=>setTimeout(r,window.dvConverted?350:140))}while(id===session&&(document.hidden||v.seeking||scrub||frameBusy||performance.now()<stripResume))
  if(id!==session)break
  const at=Math.max(0,Math.min(d-.15,i*d/(count-1)))
  frameBusy=true
  try{
   const data=await read(x.uri,framePosition(at),0,-8)
   if(id!==session)break
   if(!data){failed++;continue}
   failed=0
   strip[i]=imageUri(data)
   if(++dirty%12===0)posterStore('put',key,{size:x.size,frames:strip})
  }catch{failed++}finally{frameBusy=false;if(framePending)nextFrame()}
 }
 if(id===session&&dirty%12)posterStore('put',key,{size:x.size,frames:strip})
 if(id===session&&!scrub&&!frameBusy)read(x.uri,0,-1,-8).catch(()=>{})
}
