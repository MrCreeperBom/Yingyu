# Supply the extracted libass-wasm 4.1.0 npm package directory as argv[1].
from pathlib import Path
import base64,json,sys
root=Path(__file__).resolve().parent
d=root.parent/'entry/src/main/resources/rawfile'
lib=Path(sys.argv[1])/'dist/js'
prefix='var Module={wasmBinary:Uint8Array.from(atob("'+base64.b64encode((lib/'subtitles-octopus-worker.wasm').read_bytes()).decode()+'"),c=>c.charCodeAt(0))};\n'
source=prefix+(lib/'subtitles-octopus-worker.js').read_text('utf8')+'\n'+(root/'ass-bridge.js').read_text('utf8')
(d/'libass-worker.js').write_text('const assWorkerSource='+json.dumps(source)+';\n',encoding='utf8')
(d/'libass-COPYRIGHT.txt').write_bytes((lib/'COPYRIGHT').read_bytes())
(d/'libass-LICENSE.txt').write_bytes((lib/'../../LICENSE').read_bytes())
