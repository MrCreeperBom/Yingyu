import { UIAbility } from '@kit.AbilityKit'
import { window } from '@kit.ArkUI'
export default class EntryAbility extends UIAbility {
  onWindowStageCreate(stage: window.WindowStage): void {
    const w=stage.getMainWindowSync()
    w.setWindowLayoutFullScreen(true).catch(()=>{})
    w.setWindowSystemBarEnable([]).catch(()=>{})
    w.setWindowSystemBarProperties({statusBarColor:'#00000000',navigationBarColor:'#00000000',statusBarContentColor:'#FFFFFF',navigationBarContentColor:'#FFFFFF'}).catch(()=>{})
    stage.loadContent('pages/Index').catch((err:Error)=>console.error(err.message))
  }
}
