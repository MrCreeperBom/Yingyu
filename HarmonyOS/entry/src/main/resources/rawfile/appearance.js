'use strict'
function initAppearance(){
 const clamp=(n,min,max)=>Math.max(min,Math.min(n,max))
const svgNS='http://www.w3.org/2000/svg'
const optics=document.createElementNS(svgNS,'svg')
optics.style.cssText='position:fixed;width:0;height:0;pointer-events:none'
document.body.append(optics)
function panelLook(panel){
 return panel.id==='dock'?opt.dockBackground:opt.look
}
function lens(panel){
 if(panel.id==='home'&&panel.classList.contains('moving')||panel.id==='dock'&&!stage.classList.contains('dockFrame'))return
 
 if(panelLook(panel)!=='glass'||!panel.offsetWidth||!CSS.supports('backdrop-filter','url("#lens") blur(5px)'))return
 const w=panel.offsetWidth,h=panel.offsetHeight
 const key='lens'+panel.id
 if(panel.dataset.lens===w+'-'+h)return
 panel.dataset.lens=w+'-'+h
 const canvas=document.createElement('canvas')
 const W=canvas.width=Math.ceil(w/2),H=canvas.height=Math.ceil(h/2)
 const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(W,H)
 const r=Math.min(parseFloat(getComputedStyle(panel).borderTopLeftRadius)/2,W/2,H/2)
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const dx=x+.5-clamp(x+.5,r,W-r),dy=y+.5-clamp(y+.5,r,H-r)
  const len=Math.hypot(dx,dy),d=Math.max(0,r-len)
  const bend=len?Math.max(0,1-d/5)**1.5*82/len:0
  const i=(y*W+x)*4
  pixels.data[i]=128-dx*bend;pixels.data[i+1]=128-dy*bend;pixels.data[i+3]=255
 }
 ctx.putImageData(pixels,0,0)
 $(key)?.remove()
 const filter=document.createElementNS(svgNS,'filter')
 filter.id=key
 filter.innerHTML='<feImage x="0" y="0" width="'+w+'" height="'+h+'" preserveAspectRatio="none" result="map"/><feDisplacementMap in="SourceGraphic" in2="map" scale="17" xChannelSelector="R" yChannelSelector="G"/>'
 filter.setAttribute('color-interpolation-filters','sRGB')
 filter.firstChild.setAttribute('href',canvas.toDataURL())
 optics.append(filter)
 panel.style.setProperty('--lens','url("#'+key+'")')
}

 window.refreshLens=lens
 window.refreshDock=()=>{refresh()}
 const surfaces=[$('home'),sheet,$('dock'),$('speedOptions'),$('skipOptions'),$('dmOptions')]
 const layer=document.createElement('div')
 layer.id='sampledFrame'
 document.body.insertBefore(layer,$('veil'))
 let sampleId=0,stamp='',captured='',scheduled=0
 window.overlayFrame=(key,data)=>{
  if(key!==sampleId||!v.paused||!current)return
  layer.style.backgroundImage='url(data:image/jpeg;base64,'+data+')'
  captured=stamp;syncFrost()
 }
 window.resetOverlay=()=>{
  layer.hidden=true;layer.style.backgroundImage=''
  stamp=captured='';sampleId++;syncFrost()
 }
 v.addEventListener('play',resetOverlay)
 v.addEventListener('pause',syncFrost)
 v.addEventListener('seeked',syncFrost)
 v.addEventListener('seeking',resetOverlay)
 layer.hidden=true
 const last=[]
 function syncFrost(){
  if(scheduled||!window.Harmony?.frost)return
  scheduled=requestAnimationFrame(()=>{
   scheduled=0
   const target=!$('shade').hidden?sheet:!$('home').hidden?$('home'):null
   const sample=!sheet.classList.contains('mediaPanel')&&!stage.classList.contains('cuePreview')&&target&&target!==$('home')&&zoom===1&&!opt.align&&current&&opt.look!=='plain'&&v.paused&&!v.seeking&&v.readyState>=2
   let showSample=false
   if(sample){
    const key=session+'@'+Math.round(v.currentTime*1000)
    if(stamp!==key){stamp=key;native.command('sample',++sampleId)}
    if(key===captured){
     const rect=target.getBoundingClientRect(),radius=getComputedStyle(target).borderRadius
     layer.style.clipPath='inset('+[rect.top,innerWidth-rect.right,innerHeight-rect.bottom,rect.left].map(n=>n+'px').join(' ')+' round '+radius+')'
     layer.style.backgroundPosition=opt.frameX+'% '+opt.frameY+'%'
     layer.style.opacity=getComputedStyle(target).opacity
     showSample=true
    }
   }
   if(layer.hidden===showSample)layer.hidden=!showSample
   let moving=false
   for(const [i,panel] of surfaces.entries()){
    if(i===4&&!$('dmOptions').hidden||i===5&&panel.hidden)continue
    const box=panel.getBoundingClientRect(),style=getComputedStyle(panel)
    // Use the animated bounds rather than the final footprint of the drawer.
    if(i<=1&&box.width&&panel.getAnimations().some(a=>a.playState==='running'||a.pending))moving=true
    const look=panelLook(panel)
    const blur=look==='glass'?12*(1-opt.clarity/100)**1.5:look==='soft'?opt.softRadius:look==='blur'?opt.blurRadius:0
    const fade=Number(style.opacity)
    const visible=!(stage.classList.contains('cuePreview')&&(i===1||i===2))&&blur>0&&fade>0&&box.width&&box.height&&box.right>0&&box.bottom>0&&box.top<innerHeight&&current&&!(i===2&&(!stage.classList.contains('dockFrame')||stage.classList.contains('away')))
    const data=JSON.stringify(visible?[box.x/innerWidth,box.y/innerHeight,box.width/innerWidth,box.height/innerHeight,parseFloat(style.borderTopLeftRadius)/innerWidth,blur*fade/innerWidth]:[0,0,0,0,0,0])
    const slot=Math.min(4,i)
    if(last[slot]!==data){last[slot]=data;native.frost(slot,data)}
   }
   if(moving&&opt.look!=='plain')syncFrost()
  })
 }
 window.syncFrost=syncFrost
 const observer=new ResizeObserver(entries=>{
  entries.forEach(({target})=>lens(target))
  syncFrost()
 })
 const state=new MutationObserver(()=>{syncFrost();if(!$('home').hidden)lens($('home'))})
 for(const target of [stage,$('home'),$('shade'),$('speedOptions'),$('skipOptions'),$('dmOptions')])state.observe(target,{attributes:true,attributeFilter:['hidden','class']})
 for(const p of surfaces){
  for(const event of ['animationstart','animationend','transitionend','animationcancel'])p.addEventListener(event,syncFrost)
 }
 addEventListener('resize',syncFrost)
 surfaces.forEach(panel=>observer.observe(panel))
 function refresh(){
  document.body.dataset.theme=opt.theme
  document.body.dataset.look=opt.look
  const dockSoft=panelLook($('dock'))==='soft'
  $('dock').style.setProperty('--dock-radius',(dockSoft?opt.softRadius:opt.blurRadius)+'px')
  $('dock').style.setProperty('--dock-opacity',(dockSoft?opt.softOpacity:opt.blurOpacity)/100)
  const soft=opt.look==='soft'
  document.body.style.setProperty('--radius',(soft?opt.softRadius:opt.blurRadius)+'px')
  document.body.style.setProperty('--opacity',(soft?opt.softOpacity:opt.blurOpacity)/100)
  document.body.style.setProperty('--blur',(12*(1-opt.clarity/100)**1.5).toFixed(2)+'px')
  document.body.style.setProperty('--shade',String(opt.shade/100))
  surfaces.forEach(lens);syncFrost()
 }
 window.appearancePanel=host=>{
  host.replaceChildren()
  const row=el(host,'div');row.className='themeSwitch'
  for(const [key,label] of [['light','浅色'],['dark','深色']]){
   const b=el(row,'button',label);b.classList.toggle('active',opt.theme===key)
   b.onclick=()=>{opt.theme=key;save();refresh();appearancePanel(host)}
  }
  const styles=el(host,'div');styles.id='styles'
  for(const [key,label] of Object.entries({plain:'默认',blur:'高斯模糊',soft:'柔和模糊',glass:'液态玻璃'})){
   const b=el(styles,'button');el(b,'span');b.append(label)
   b.classList.toggle('active',key===opt.look)
   b.setAttribute('aria-pressed',key===opt.look)
   b.onclick=()=>{opt.look=key;save();refresh();appearancePanel(host)}
  }
  const fields=opt.look==='glass'?[['clarity','通透度'],['shade',opt.theme==='light'?'背景提亮':'背景压暗']]:
    ['blur','soft'].includes(opt.look)?[[opt.look+'Radius','模糊半径',48,'px'],[opt.look+'Opacity','背景不透明度']]:[]
  for(const [key,label,max=100,unit='%'] of fields){
   const l=el(host,'label',label),i=el(l,'input'),o=el(l,'output',opt[key]+unit)
   Object.assign(i,{type:'range',min:0,max,value:opt[key],id:'glass-'+key})
   i.oninput=()=>{opt[key]=+i.value;o.textContent=i.value+unit;refresh()}
   i.onchange=save;resetSlider(i,defaults[key],label)
  }
  refresh()
 }
 refresh()
}
