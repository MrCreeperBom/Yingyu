import settings from '@ohos.settings'
import { window, display } from '@kit.ArkUI'
import { common } from '@kit.AbilityKit'
import { webview } from '@kit.ArkWeb'
import { media } from '@kit.MediaKit'
import { fileIo as fs } from '@kit.CoreFileKit'
import { audio, AVVolumePanel } from '@kit.AudioKit'
import { deviceInfo, batteryInfo } from '@kit.BasicServicesKit'
import { image } from '@kit.ImageKit'
import { util } from '@kit.ArkTS'
import dv from 'libdv.so'
import { Files } from '../Files'

@Entry
@Component
struct Index {
  private ctx=this.getUIContext().getHostContext() as common.UIAbilityContext
  private web=new webview.WebviewController()
  private surface=new XComponentController()
  private bridge=new Files(this.ctx)
  private win?:window.Window
  private player?:media.AVPlayer
  private file?:fs.File
  private seekScene:number=-1
  private snapSeek:number=0
  private snapTarget:number=-1
  private expandNext:boolean=false
  private dvActive:boolean=false
  private serial:number=0
  private desired:boolean=false
  private rate:number=1
  @State private mediaLevel:number=-1
  private levels=audio.getAudioManager().getVolumeManager().getVolumeGroupManagerSync(audio.DEFAULT_VOLUME_GROUP_ID)
  private lightOverride:number=-1
  private lastBrightness:number=-1
  private refreshBrightness():void{
    try{
      const n=Number(settings.getValueSync(this.ctx,settings.display.SCREEN_BRIGHTNESS_STATUS,'-1'))
      if(n<0||n>255)return
      if(n!==this.lastBrightness)this.followBrightness()
      this.lastBrightness=n
      if(this.lightOverride<0)this.js('window.systemLight?.('+n+')')
    }catch(e){}
  }
  private refreshLevels():void{
    this.refreshBrightness()
    try{
      const type=audio.AudioVolumeType.MEDIA
      const max=this.levels.getMaxVolumeSync(type)
      const now=this.levels.getVolumeSync(type)
      if(this.mediaLevel>=0&&now!==this.mediaLevel)this.mediaLevel=-1
      if(max>0)this.js('window.systemLevels?.('+now+','+max+')')
    }catch(e){console.warn('Yingyu levels unavailable')}
  }
  private followBrightness():void{
    if(this.lightOverride>=0)this.win?.setWindowBrightness(-1).catch(()=>{})
    this.lightOverride=-1
  }
  private looping:boolean=false
  private continuous:boolean=false
  private tracking:boolean=false
  private seeking:boolean=false
  private seekStart:number=0
  private target:number=-1
  private active:boolean=true
  @State panelBlur:number[]=[0,0,0,0,0,0]
  @State shelfBlur:number[]=[0,0,0,0,0,0]
  @State speedBlur:number[]=[0,0,0,0,0,0]
  @State skipBlur:number[]=[0,0,0,0,0,0]
  @State dockBlur:number[]=[0,0,0,0,0,0]
  @State ready:boolean=false
  @State top:boolean=true
  @State magnify:number=1
  @State horizontal:number=0
  @State vertical:number=0
  @State hdr:number=1
  @State lift:number=0
  @State ratio:number=16/9
  @State widthVp:number=1
  @State heightVp:number=1

  aboutToAppear():void{
    try{
      settings.registerKeyObserver(this.ctx,settings.display.SCREEN_BRIGHTNESS_STATUS,settings.domainName.USER_PROPERTY,()=>{
        if(this.active)this.refreshBrightness()
      })
    }catch(e){}
    this.bridge.lan.packet=(ip:string,data:string)=>{
      if(this.active)this.js('window.peerPacket?.('+JSON.stringify(ip)+','+JSON.stringify(data)+')')
    }
    this.bridge.reply=(fn:string,args:string)=>this.js('window.'+fn+'('+args+')')
    this.bridge.surface=(slot:number,bounds:number[])=>{
      if(slot===0)this.shelfBlur=bounds
      if(slot===1)this.panelBlur=bounds
      if(slot===2)this.dockBlur=bounds
      if(slot===3)this.speedBlur=bounds
      if(slot===4)this.skipBlur=bounds
    }
    this.bridge.send=(op:string,value:number)=>this.control(op,value)
    this.bridge.launch=(id:number,path:string,at:number,play:boolean)=>{
      if(id>this.serial)this.open(id,path,at,play)
    }
    window.getLastWindow(this.ctx).then((w:window.Window)=>{this.win=w;this.js('window.alignVideo?.(true)')}).catch(()=>{})
  }
  js(code:string):void{
    if(this.ready)try{this.web.runJavaScript(code).catch(()=>{})}catch(e){}
  }
  event(name:string,a:number=0,b:number=0,c:number=0):void{
    this.js('window.playerEvent('+this.serial+',"'+name+'",'+a+','+b+','+c+')')
  }
  onPageShow():void{
    const returning=!this.active
    this.active=true
    this.refreshLevels()
    this.js('window.restoreLight?.();window.lanResume?.()')
    if(returning)this.js('window.resumeShelf?.()')
  }
  onPageHide():void{
    this.active=false
    this.followBrightness()
    this.control('pause',0)
    this.bridge.lan.relay('close','')
    this.js('window.lanPause?.();window.suspendVideo()')
  }
  onBackPress():boolean{
    this.js('window.readerBack()')
    return true
  }
  aboutToDisappear():void{
    try{settings.unregisterKeyObserver(this.ctx,settings.display.SCREEN_BRIGHTNESS_STATUS,settings.domainName.USER_PROPERTY)}catch(e){}

    this.ready=false
    this.serial=Number.MAX_SAFE_INTEGER
    this.dispose()
    this.bridge.lan.relay('close','')
    this.bridge.close()
  }
  dispose():void{
    dv.stop()
    const p=this.player,f=this.file
    this.continuous=false
    this.tracking=false
    this.player=undefined
    this.file=undefined
    this.seeking=false
    this.target=-1
    this.seekScene=this.snapTarget=-1
    this.snapSeek=0
    this.win?.setWindowKeepScreenOn(false).catch(()=>{})
    if(p)p.release().catch(()=>{}).finally(()=>{if(f)fs.close(f).catch(()=>{})})
    else if(f)fs.close(f).catch(()=>{})
  }
  fail(id:number):void{
    if(id!==this.serial)return
    this.event('error')
    this.dispose()
  }
  async open(id:number,path:string,at:number,play:boolean):Promise<void>{
    const expand=this.expandNext
    this.expandNext=false
    this.serial=id
    this.dispose()
    this.desired=play&&this.active
    this.target=at>0?at:-1
    try{
      const f=await fs.open(path,fs.OpenMode.READ_ONLY)
      if(id!==this.serial){await fs.close(f);return}
      this.file=f
      const p=await media.createAVPlayer()
      if(id!==this.serial){await p.release();return}
      this.player=p
      p.on('error',(err)=>{
        if(this.player!==p)return
        if(err.code===5410002){this.tracking=false;this.continuous=false;return}
        this.fail(id)
      })
      p.on('videoSizeChange',(w:number,h:number)=>{
        if(this.player!==p||!w||!h)return
        this.ratio=w/h
        this.event('size',w,h)
      })
      p.on('timeUpdate',(ms:number)=>{
        if(this.player===p&&!this.seeking&&!this.tracking&&ms>=0){
          if(this.dvActive)dv.scene(-ms-2,false)
          this.event('time',ms)
        }
      })
      p.on('seekDone',(ms:number)=>{
        if(this.player!==p)return
        if(this.dvActive)dv.scene(-ms-2,false)
        this.seeking=false
        console.info('YingyuSeek done ms='+String(Date.now()-this.seekStart))
        const requested=this.snapTarget
        this.snapTarget=-1
        if(this.target<0&&requested>=0&&Math.abs(ms-requested)>800)this.target=requested
        if(this.target>=0){this.flushSeek();return}
        this.event('seeked',ms)
        this.reconcile()
      })
      p.on('stateChange',async(state:media.AVPlayerState)=>{
        if(this.player!==p)return
        try{
          if(state==='initialized'){
            const surfaceId=this.surface.getXComponentSurfaceId()
            const converted:string=dv.start(f.fd,surfaceId,expand)
            this.dvActive=!!converted&&!expand
            p.surfaceId=converted||surfaceId
            this.js('window.outputReady('+id+','+String(!!converted&&!expand)+','+String(!!converted&&expand)+','+String(expand)+')')
            if(deviceInfo.sdkApiVersion>=17)await p.setPlaybackStrategy({showFirstFrameOnPrepare:true}).catch(()=>{})
            if(this.player===p)await p.prepare()
          }else if(state==='prepared'){
            if(p.width&&p.height)this.ratio=p.width/p.height
            this.event('ready',p.duration,p.width,p.height)
            if(deviceInfo.sdkApiVersion>=18){
              try{this.continuous=p.isSeekContinuousSupported()}catch(e){this.continuous=false}
            }
            p.loop=this.looping
            this.refreshLevels()
            this.speed()
            this.flushSeek()
            this.reconcile()
          }else if(state==='playing'||state==='paused'||state==='completed'){
            this.win?.setWindowKeepScreenOn(state==='playing').catch(()=>{})
            if(state==='completed'){
              this.desired=false
              this.event('end',p.duration)
            }else{
              this.event(state,Math.max(0,p.currentTime))
              this.reconcile()
            }
          }
        }catch(e){
          if(this.player!==p)return
          this.fail(id)
        }
      })
      p.fdSrc={fd:f.fd}
    }catch(e){this.fail(id)}
  }
  speed():void{
    const p=this.player
    if(!p)return
    try{
      if(deviceInfo.sdkApiVersion>=20)p.setPlaybackRate(this.rate)
      else{
        const rates=[1,1.25,1.5,1.75,2,3]
        const speeds=[media.PlaybackSpeed.SPEED_FORWARD_1_00_X,media.PlaybackSpeed.SPEED_FORWARD_1_25_X,
          media.PlaybackSpeed.SPEED_FORWARD_1_50_X,media.PlaybackSpeed.SPEED_FORWARD_1_75_X,
          media.PlaybackSpeed.SPEED_FORWARD_2_00_X,media.PlaybackSpeed.SPEED_FORWARD_3_00_X]
        let nearest=0
        rates.forEach((r:number,i:number)=>{if(Math.abs(this.rate-r)<Math.abs(this.rate-rates[nearest]))nearest=i})
        p.setSpeed(speeds[nearest])
      }
    }catch(e){}
  }
  reconcile():void{
    const p=this.player
    if(!p)return
    if(!this.active)this.desired=false
    if(!this.desired&&p.state==='playing')p.pause().catch(()=>{})
    if(this.desired&&!this.seeking&&['prepared','paused','completed'].includes(p.state)){
      p.play().catch(()=>{if(this.player===p)this.event('paused',p.currentTime)})
    }
  }
  flushSeek():void{
    const p=this.player
    if(!p||this.target<0||this.seeking||!['prepared','playing','paused','completed'].includes(p.state))return
    const at=Math.max(0,Math.min(this.target,p.duration-1))
    this.target=-1
    this.seeking=true
    this.seekStart=Date.now()
    const snap=this.snapSeek
    this.snapSeek=0
    this.snapTarget=snap!==0?at:-1
    if(this.dvActive)dv.scene(-Math.round(at)-2,false)
    if(this.seekScene>=0){dv.scene(this.seekScene,true);this.seekScene=-1}
    const mode=snap<0?media.SeekMode.SEEK_PREV_SYNC:snap>0?media.SeekMode.SEEK_NEXT_SYNC:media.SeekMode.SEEK_CLOSEST
    try{p.seek(Math.round(at),mode)}
    catch(e){this.seeking=false;this.event('seeked',p.currentTime)}
  }
  // ArkWeb cannot sample the external video plane. Only copy a paused video
  // frame, downscaled and kept in memory, when a translucent panel opens.
  private sampling:boolean=false
  async sample(key:number):Promise<void>{
    if(this.sampling||!this.player||deviceInfo.sdkApiVersion<15)return
    const id=this.serial
    this.sampling=true
    try{
      const pixels=await image.createPixelMapFromSurface(this.surface.getXComponentSurfaceId())
      const packer=image.createImagePacker()
      try{
        const size=(await pixels.getImageInfo()).size
        const scale=Math.min(1,800/Math.max(size.width,size.height))
        if(scale<1)await pixels.scale(scale,scale)
        const bytes=await packer.packToData(pixels,{format:'image/jpeg',quality:78})
        const data=await new util.Base64Helper().encodeToString(new Uint8Array(bytes))
        if(id===this.serial)this.js('window.overlayFrame('+key+',"'+data+'")')
      }finally{
        await pixels.release()
        await packer.release()
      }
    }catch(e){console.warn('Yingyu surface unavailable')}
    finally{this.sampling=false}
  }
  control(op:string,n:number):void{
    if(op==='sample'){this.sample(n);return}
    try{
      if(op==='stop'){this.serial=Math.max(this.serial,n);this.dispose()}
      if(op==='magnify')this.magnify=n
      if(op==='horizontal')this.horizontal=n
      if(op==='vertical')this.vertical=n
      if(op==='dvScene'||op==='dvNext')dv.scene(n,op==='dvNext')
      if(op==='seekScene')this.seekScene=n
      if(op==='snapSeek')this.snapSeek=n
      if(op==='expandSDR')this.expandNext=n===1
      if(op==='hdr')this.hdr=n
      if(op==='lift')this.lift=n
      if(op==='formats'){
        const list=display.getDefaultDisplaySync().hdrFormats
        console.info('Yingyu capabilities '+list.join(','))
        this.js('window.screenFormats('+((list.includes(1)?1:0)+(list.includes(2)||list.includes(3)?2:0))+')')
      }
      if(op==='top')this.top=n>0
      if(op==='lock')this.win?.setPreferredOrientation(n===1?window.Orientation.LOCKED:n===2?window.Orientation.AUTO_ROTATION_LANDSCAPE:n===3?window.Orientation.PORTRAIT:window.Orientation.AUTO_ROTATION).catch(()=>{})
      if(op==='power')this.js('window.showBattery?.('+batteryInfo.batterySOC+')')
      if(op==='levels')this.refreshLevels()
      if(op==='restoreLight'){this.followBrightness();this.refreshBrightness()}
      if(op==='stop')this.followBrightness()
      if(op==='light'){this.lightOverride=n;this.win?.setWindowBrightness(n).catch(()=>{})}
      if(op==='volume'){
        const max=this.levels.getMaxVolumeSync(audio.AudioVolumeType.MEDIA)
        const value=Math.round(n*max)
        if(value!==this.mediaLevel)this.mediaLevel=value

      }
      if(op==='rate'){this.rate=n;this.speed()}
      if(op==='loop'){this.looping=n>0;if(this.player)this.player.loop=this.looping}
      if(op==='track'&&this.continuous&&!this.seeking&&this.player&&this.player.width<=1920&&this.player.height<=1080){
        this.tracking=true
        this.player.seek(Math.max(0,Math.min(this.player.duration-1,Math.round(n))),media.SeekMode.SEEK_CONTINUOUS)
      }
      if(op==='seek'){
        if(this.tracking){
          this.tracking=false
          try{this.player?.seek(-1,media.SeekMode.SEEK_CONTINUOUS)}catch(e){}
        }
        this.target=n
        this.flushSeek()
      }
      if(op==='play'||op==='pause'){this.desired=op==='play'&&this.active;this.reconcile()}
      if(op==='exit')this.ctx.moveAbilityToBackground().catch(()=>{})
    }catch(e){}
  }
  // Blur the surface behind each panel in the compositor. Web filters alone
  // only see other elements of the transparent ArkWeb overlay.
  @Builder
  Frost(bounds:number[]){
    Column(){}
      .width(bounds[2]*this.widthVp).height(bounds[3]*this.heightVp)
      .position({x:bounds[0]*this.widthVp,y:bounds[1]*this.heightVp})
      .borderRadius(bounds[4]*this.widthVp).clip(true)
      .backdropBlur(bounds[5]*this.widthVp)
      .hitTestBehavior(HitTestMode.None)
  }
  build(){
    Stack({alignContent:this.top?Alignment.Top:Alignment.Center}){
      XComponent({id:'movie',type:XComponentType.SURFACE,controller:this.surface})
        .width(Math.min(this.widthVp,this.heightVp*this.ratio)).height(Math.min(this.heightVp,this.widthVp/this.ratio))
        .scale({x:this.magnify,y:this.magnify})
        .translate({x:this.horizontal*this.widthVp,y:this.vertical*this.heightVp})
        .hdrBrightness(this.hdr)
        .backgroundColor(Color.Black)
        .onLoad(()=>{this.ready=true})
      if(this.lift!==0){
        Column(){}
          .width(Math.min(this.widthVp,this.heightVp*this.ratio)).height(Math.min(this.heightVp,this.widthVp/this.ratio))
          .scale({x:this.magnify,y:this.magnify})
          .translate({x:this.horizontal*this.widthVp,y:this.vertical*this.heightVp})
          .backgroundEffect({radius:0.01,brightness:1+this.lift*(this.lift<0?0.8:0.20),saturation:1,color:Color.Transparent})
          .hitTestBehavior(HitTestMode.None)
      }
      if(this.shelfBlur[5]>0){this.Frost(this.shelfBlur)}
      if(this.panelBlur[5]>0){this.Frost(this.panelBlur)}
      if(this.dockBlur[5]>0){this.Frost(this.dockBlur)}
      if(this.speedBlur[5]>0){this.Frost(this.speedBlur)}
      if(this.skipBlur[5]>0){this.Frost(this.skipBlur)}
      AVVolumePanel({volumeLevel:this.mediaLevel,volumeParameter:{position:{x:this.getUIContext().vp2px(this.widthVp+100),y:0}}}).hitTestBehavior(HitTestMode.None)
      if(this.ready){
        Web({src:$rawfile('index.html'),controller:this.web})
          .width('100%').height('100%').backgroundColor(Color.Transparent)
          .fileAccess(false).javaScriptAccess(true).domStorageAccess(true)
          .overScrollMode(OverScrollMode.NEVER)
          .javaScriptProxy({object:this.bridge,name:'Harmony',methodList:['open','command','pick','read','frost','online','relay','share'],controller:this.web})
          .onConsole((e)=>{
            if(e.message.getMessageLevel()===MessageLevel.Error)console.error('Yingyu line '+e.message.getLineNumber()+': '+e.message.getMessage().slice(0,120))
            return true
          })
      }
    }.width('100%').height('100%').backgroundColor(Color.Black)
    .onAreaChange((_,area)=>{this.widthVp=Number(area.width);this.heightVp=Number(area.height)})
  }
}
