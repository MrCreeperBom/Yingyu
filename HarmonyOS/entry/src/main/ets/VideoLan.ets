import { socket } from '@kit.NetworkKit'
import { util } from '@kit.ArkTS'
function local(ip:string):boolean{
 return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)&&ip.split('.').length===4&&ip.split('.').every((v:string)=>/^\d{1,3}$/.test(v)&&Number(v)<256)
}
function ascii(data:ArrayBuffer):string{
 return util.TextDecoder.create('utf-8').decodeToString(new Uint8Array(data))
}

export class VideoLan {
 packet:(ip:string,data:string)=>void=()=>{}
 private channel?:socket.UDPSocket
 relay(ip:string,data:string):void{
  if(ip==='close'){
   this.channel?.close().catch(()=>{})
   this.channel=undefined
   return
  }
  if(ip==='open'){
   if(this.channel)return
   const udp=socket.constructUDPSocketInstance()
   this.channel=udp
   udp.on('message',(info:socket.SocketMessageInfo)=>{
    if(this.channel!==udp||info.message.byteLength>1250||!local(info.remoteInfo.address))return
    const text=ascii(info.message)
    if(/^YV1:[A-Za-z0-9+/=]{50,1246}$/.test(text))this.packet(info.remoteInfo.address,text)
   })
   udp.on('error',()=>{if(this.channel===udp)this.relay('close','')})
   udp.bind({address:'0.0.0.0',port:45882,family:1}).then(()=>udp.setExtraOptions({broadcast:true})).catch(()=>{
    if(this.channel===udp)this.relay('close','')
   })
   return
  }
  if((ip==='255.255.255.255'||local(ip))&&data.length<=1250)
   this.channel?.send({data:data,address:{address:ip,port:45882,family:1}}).catch(()=>{})
 }
}
