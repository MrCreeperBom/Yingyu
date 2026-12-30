// Host bridge. No network or filesystem access outside the in-memory font directory.
const dispatch=self.onmessage
const initialize=Module.onRuntimeInitialized
let attachments
self.loadFontFile=(prefix,name)=>Module.FS.writeFile('/fonts/'+prefix+name,attachments[Number(name)])
Module.onRuntimeInitialized=()=>{
 initialize()
 attachments=null
 self.blendRender(true)
}
self.onmessage=e=>{
 if(e.data.target==='worker-init'){
  attachments=e.data.fontData
  self.lastCurrentTime=e.data.initialTime
 }
 try{dispatch(e);if(e.data.target==="video")postMessage({target:"painted"})}catch(err){postMessage({target:'failed',reason:String(err)})}
}
