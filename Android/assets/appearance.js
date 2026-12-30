'use strict'
function initAppearance(){
 const clamp=(n,min,max)=>Math.max(min,Math.min(n,max))
const svgNS='http://www.w3.org/2000/svg'
const optics=document.createElementNS(svgNS,'svg')
optics.style.cssText='position:fixed;width:0;height:0;pointer-events:none'
document.body.append(optics)
function lens(panel){
 const look=panel.id==="dock"?opt.dockBackground:opt.look
 
 if(look!=='glass'||!panel.offsetWidth||!CSS.supports('backdrop-filter','url("#lens") blur(5px)'))return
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

 window.refreshDock=refresh
 window.refreshLens=lens
 const surfaces=[$('home'),sheet,$('dock')]
 const observer=new ResizeObserver(entries=>entries.forEach(({target})=>lens(target)))
 surfaces.forEach(panel=>observer.observe(panel))
 function refresh(){
  document.body.dataset.theme=opt.theme
  document.body.dataset.look=opt.look
  const soft=opt.look==='soft'
  document.body.style.setProperty('--radius',(soft?opt.softRadius:opt.blurRadius)+'px')
  document.body.style.setProperty('--opacity',(soft?opt.softOpacity:opt.blurOpacity)/100)
  document.body.style.setProperty('--blur',(12*(1-opt.clarity/100)**1.5).toFixed(2)+'px')
  document.body.style.setProperty('--shade',String(opt.shade/100))
  const dockSoft=opt.dockBackground==='soft'
  $('dock').style.setProperty('--dock-radius',(dockSoft?opt.softRadius:opt.blurRadius)+'px')
  $('dock').style.setProperty('--dock-opacity',(dockSoft?opt.softOpacity:opt.blurOpacity)/100)
  surfaces.forEach(lens)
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
   i.onchange=save;resetSlider(i,sliderDefaults[key]??0,label,null,key)
  }
  refresh()
 }
 refresh()
}
