export const start: (fd: number, surface: string, expand:boolean) => string
export const scene: (offset:number,defer:boolean) => void
export const isDV: (fd:number) => boolean
export const preview: (fd:number,offset:number,data:ArrayBuffer,format:number,width:number,height:number,output:ArrayBuffer) => Promise<boolean>
export const stop: () => void

export const removeEmpty: (path:string) => boolean
