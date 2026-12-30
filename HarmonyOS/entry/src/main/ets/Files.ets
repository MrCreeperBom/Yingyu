import { systemShare } from '@kit.ShareKit'
import { VideoLan } from './VideoLan'
import dv from 'libdv.so'
import { fileIo as fs, fileUri, fileShare, picker } from '@kit.CoreFileKit'
import { common } from '@kit.AbilityKit'
import { preferences } from '@kit.ArkData'
import { image } from '@kit.ImageKit'
import { media } from '@kit.MediaKit'
import { BusinessError, deviceInfo } from '@kit.BasicServicesKit'
import { http } from '@kit.NetworkKit'
import { util } from '@kit.ArkTS'

const codec = new util.Base64Helper()
class Thumbnails {
  private file?: fs.File
  private generator?: media.AVImageGenerator
  private path:string=''
  private profile5:boolean=false
  async close():Promise<void> {
    const old=this.generator, f=this.file
    this.generator=undefined
    this.file=undefined
    this.path=''
    if(old)await old.release().catch(()=>{})
    if(f)await fs.close(f).catch(()=>{})
  }
  async get(path:string, us:number, precise:boolean, offset:number):Promise<string>{
    if(this.path!==path||!this.generator){
      await this.close()
      this.file=await fs.open(path,fs.OpenMode.READ_ONLY)
      this.profile5=dv.isDV(this.file.fd)
      this.generator=await media.createAVImageGenerator()
      this.generator.fdSrc={fd:this.file.fd}
      this.path=path
    }
    const mode=precise?media.AVImageQueryOptions.AV_IMAGE_QUERY_CLOSEST:media.AVImageQueryOptions.AV_IMAGE_QUERY_CLOSEST_SYNC
    let pixels=await this.generator.fetchFrameByTime(us,mode,{width:320,height:180})
    const packer=image.createImagePacker()
    try{
      if(this.profile5&&this.file){
        const details=await pixels.getImageInfo()
        const format=details.pixelFormat
        const data=new ArrayBuffer(pixels.getPixelBytesNumber())
        await pixels.readPixelsToBuffer(data)
        const rgba=new ArrayBuffer(details.size.width*details.size.height*4)
        const ok:boolean=await dv.preview(this.file.fd,offset,data,format,details.size.width,details.size.height,rgba)
        if(precise||us===32000000||!ok)console.info('YingyuDV thumbnail '+format+' '+ok+' '+offset)
        if(!ok)throw Error('Dolby thumbnail format')
        const corrected=await image.createPixelMap(rgba,{size:details.size,srcPixelFormat:image.PixelMapFormat.RGBA_8888,pixelFormat:image.PixelMapFormat.RGBA_8888})
        await pixels.release()
        pixels=corrected
      }
      const bytes=await packer.packing(pixels,{format:'image/jpeg',quality:76})
      return await codec.encodeToString(new Uint8Array(bytes))
    }finally{
      await pixels.release()
      await packer.release()
    }
  }
}
export class Files {
  lan=new VideoLan()
  share(path:string):void{
    this.shareVideo(path).catch(()=>this.reply('notice',JSON.stringify('无法分享，请检查视频文件和授权')))
  }
  private async shareVideo(path:string):Promise<void>{
    await this.allowed(path)
    const record=new systemShare.SharedData({utd:'general.video',uri:fileUri.getUriFromPath(path)})
    const controller=new systemShare.ShareController(record)
    await controller.show(this.ctx,{})
  }
  relay(ip:string,data:string):void{this.lan.relay(ip,data)}
  private ctx:common.UIAbilityContext
  private prefs:preferences.Preferences
  private grants:Set<string>=new Set()
  private activating:Map<string,Promise<void>>=new Map()
  private frames=new Thumbnails()
  private chain:Promise<void>=Promise.resolve()
  reply:(fn:string,args:string)=>void=()=>{}
  surface:(slot:number,bounds:number[])=>void=()=>{}
  frost(slot:number,values:string):void{
    const bounds=JSON.parse(values) as number[]
    if(bounds.length===6)this.surface(slot,bounds)
  }
  send:(op:string,value:number)=>void=()=>{}
  launch:(id:number,path:string,at:number,play:boolean)=>void=()=>{}
  constructor(ctx:common.UIAbilityContext){
    this.ctx=ctx
    this.prefs=preferences.getPreferencesSync(ctx,{name:'yingyu_grants'})
    this.grants=new Set(this.prefs.getSync('uris',[]) as string[])
  }
  private async permit(uri:string,add:boolean):Promise<void>{
    const policy:fileShare.PolicyInfo[]=[{uri:uri,operationMode:fileShare.OperationMode.READ_MODE}]
    if(add){
      this.grants.add(uri)
      try{await fileShare.persistPermission(policy)}catch(e){}
    }
    try{await fileShare.activatePermission(policy)}catch(e){}
  }
  private async allowed(path:string):Promise<void>{
    if(!path.startsWith('/')||path.split('/').includes('..'))throw Error('path')
    for(const uri of this.grants){
      const root=new fileUri.FileUri(uri).path
      if(path!==root&&!path.startsWith(root+'/'))continue
      let task=this.activating.get(uri)
      if(!task){task=this.permit(uri,false);this.activating.set(uri,task)}
      await task
      return
    }
    throw Error('permission')
  }
  private async select(kind:string):Promise<void>{
    const folder=kind==='folder'||kind==='deleteGrant'||kind==='companions'||kind==='danFolder'
    const items=await new picker.DocumentViewPicker(this.ctx).select({
      selectMode:folder?picker.DocumentSelectMode.FOLDER:picker.DocumentSelectMode.FILE,
      maxSelectNumber:folder?1:100
    })
    const rows:string[][]=[]
    for(const uri of items){
      await this.permit(uri,true)
      if(kind==='folder'||kind==='deleteGrant'||kind==='video'||kind==='files'){
        const policy:fileShare.PolicyInfo[]=[{uri:uri,operationMode:fileShare.OperationMode.WRITE_MODE}]
        try{await fileShare.persistPermission(policy)}catch(e){}
      }
      this.activating.set(uri,Promise.resolve())
      const file=new fileUri.FileUri(uri)
      const st=await fs.stat(file.path)
      rows.push([file.path,file.name,String(st.size)])
    }
    if(!rows.length)return
    this.prefs.putSync('uris',Array.from(this.grants))
    await this.prefs.flush()
    this.reply('picked',JSON.stringify(kind)+','+JSON.stringify(rows))
  }
  pick(kind:string):void{
    this.select(kind).catch(()=>this.reply('notice',JSON.stringify('未选择文件或无法读取')))
  }
  private async list(path:string):Promise<string>{
    const rows:string[]=[]
    for(const name of await fs.listFile(path)){
      const child=path+'/'+name
      try{
        const s=await fs.lstat(child)
        if(!s.isSymbolicLink())rows.push(child,name,String(s.size),s.isDirectory()?'dir':'')
      }catch(e){}
    }
    return JSON.stringify(rows)
  }
  private async bytes(path:string,pos:string,len:number,mode:number):Promise<string>{
    if(len<1||len>262144)throw Error('length')
    const f=await fs.open(path,fs.OpenMode.READ_ONLY)
    try{
      const offsets=mode===-10?JSON.parse(pos) as number[]:[Number(pos)]
      const rows:string[]=[]
      if(offsets.length>128)throw Error('batch')
      const buf=new ArrayBuffer(len)
      for(const at of offsets){
        const size=await fs.read(f.fd,buf,{offset:at,length:len})
        rows.push(size?await codec.encodeToString(new Uint8Array(buf,0,size)):'')
      }
      return mode===-10?JSON.stringify(rows):rows[0]
    }finally{await fs.close(f)}
  }
  private async perform(path:string,pos:string,len:number,mode:number):Promise<string>{
    await this.allowed(path)
    if(mode===-12){
      if(!/\.(mp4|m4v|mov|webm|mkv|avi|3gp|ts|mpeg|mpg|flv|ogv|m2ts)$/i.test(path))throw Error('video')
      const parent=path.slice(0,path.lastIndexOf('/'))
      const matches:string[]=[]
      for(const uri of this.grants){
        const root=new fileUri.FileUri(uri).path
        if(path===root||path.startsWith(root+'/'))matches.push(uri)
      }
      for(const uri of matches){
        const policy:fileShare.PolicyInfo[]=[{uri:uri,operationMode:fileShare.OperationMode.WRITE_MODE}]
        try{await fileShare.activatePermission(policy)}catch(e){
          try{await fileShare.persistPermission(policy);await fileShare.activatePermission(policy)}catch(e){}
        }
      }
      try{
        const st=await fs.lstat(path)
        if(!st.isFile()||st.isSymbolicLink()||st.size!==Number(pos))return 'changed'
        await fs.unlink(path)
      }catch(e){
        const code=(e as BusinessError).code
        console.warn('Yingyu unlink code='+code)
        if(code===13900002)return 'missing'
        if(code===13900013||code===13900001||code===201)return 'permission'
        return 'error '+code
      }
      if(len===1&&parent.length>1&&matches.some((uri:string)=>{
        const root=new fileUri.FileUri(uri).path
        return parent===root||parent.startsWith(root+'/')
      })){
        return dv.removeEmpty(parent)?'folderDeleted':'kept'
      }
      return 'deleted'
    }
    if(mode===-9)return this.list(path)
    if(mode===-11){
      const poster=new Thumbnails()
      try{return await poster.get(path,Number(pos.split(',')[0]),false,Number(pos.split(',')[1]||0))}finally{await poster.close()}
    }
    if(mode===-8){
      const value=this.chain.then(async():Promise<string>=>{
        if(len<0){await this.frames.close();return ''}
        return this.frames.get(path,Number(pos.split(',')[0]),len===1,Number(pos.split(',')[1]||0))
      })
      this.chain=value.then(()=>{}).catch(()=>{})
      return value
    }
    return this.bytes(path,pos,len,mode)
  }
  read(id:number,path:string,pos:string,len:number,mode:number):void{
    this.perform(path,pos,len,mode).then((data:string)=>this.reply('fileResult',id+','+JSON.stringify(data)))
      .catch(()=>this.reply('fileResult',id+',null'))
  }
  online(id:number,kind:string,key:string):void{
    this.fetchDan(id,kind,key).catch((error:Error)=>{
      const code=(error as BusinessError).code
      this.reply('danResult',id+','+(code===2300028?-2:code===2300007?-3:-1)+',""')
    })
  }
  private async fetchDan(id:number,kind:string,key:string):Promise<void>{
    const bili='https://api.bilibili.com/'
    let url=''
    if(kind==='short'&&/^[a-zA-Z0-9_-]{1,48}$/.test(key)&&deviceInfo.sdkApiVersion>=23)url='https://b23.tv/'+key
    else if(kind==='bv'&&/^BV[a-zA-Z0-9]{10}$/.test(key))url=bili+'x/web-interface/view?bvid='+key
    else if(/^[0-9]{1,16}$/.test(key)){
      if(kind==='av')url=bili+'x/web-interface/view?aid='+key
      if(kind==='cid')url=bili+'x/v1/dm/list.so?oid='+key
      if(kind==='ep'||kind==='ss')url=bili+'pgc/view/web/season?'+(kind==='ep'?'ep_id=':'season_id=')+key
      if(kind==='seasonInfo')url=bili+'pgc/view/web/simple/season?ep_id='+key
      if(kind==='sections')url=bili+'pgc/web/season/section?season_id='+key
      if(kind==='sn')url='https://ani.gamer.com.tw/ajax/danmuGet.php'
      if(kind==='series')url='https://ani.gamer.com.tw/animeVideo.php?sn='+key
    }
    if(!url)throw Error('invalid id')
    const req=http.createHttp()
    try{
      const args:http.HttpRequestOptions={
        method:kind==='sn'?http.RequestMethod.POST:http.RequestMethod.GET,
        header:{'Referer':kind==='sn'||kind==='series'?'https://ani.gamer.com.tw/animeVideo.php?sn='+key:'https://www.bilibili.com/',
          'Content-Type':'application/x-www-form-urlencoded'},
        expectDataType:http.HttpDataType.ARRAY_BUFFER,usingCache:false,
        connectTimeout:12000,readTimeout:14000,maxLimit:8388608
      }
      if(kind==='short')args.maxRedirects=0
      if(kind==='sn')args.extraData='sn='+key
      const response=await req.request(url,args)
      if(kind==='short'){
        const headers=response.header as Record<string,string>
        const location=headers['location']||headers['Location']||''
        this.reply('danResult',id+',302,'+JSON.stringify(location))
        return
      }
      if(response.responseCode!==200){
        this.reply('danResult',id+','+response.responseCode+'," "')
        return
      }
      const bytes=new Uint8Array(response.result as ArrayBuffer)
      for(let i=0;i<bytes.length;i+=98304){
        const chunk=await codec.encodeToString(bytes.subarray(i,Math.min(i+98304,bytes.length)))
        this.reply('danResult',id+',0,"'+chunk+'"')
      }
      this.reply('danResult',id+',200,""')
    }finally{req.destroy()}
  }
  open(id:number,path:string,at:number,play:boolean):void{
    this.allowed(path).then(()=>this.launch(id,path,at,play)).catch(()=>this.reply('playerEvent',id+',"error"'))
  }
  command(op:string,value:number):void{this.send(op,value)}
  close():void{this.chain.then(()=>this.frames.close()).catch(()=>{})}
}
