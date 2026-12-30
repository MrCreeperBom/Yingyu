from struct import pack,unpack_from
import hashlib,zlib,zipfile,io,os,datetime
from pathlib import Path
from cryptography import x509
from cryptography.hazmat.primitives import hashes,serialization
from cryptography.hazmat.primitives.asymmetric import rsa,padding
def u(*n):return pack('<'+'I'*len(n),*(x&0xffffffff for x in n))
def h(*n):return pack('<'+'H'*len(n),*(x&65535 for x in n))
def leb(n):return bytes([n]) if n<128 else bytes([128|(n&127)])+leb(n>>7)
def pad(data):return data+b'\0'*(-len(data)%4)
icon_path='res/mipmap-xxxhdpi-v4/reader.png'
def resources():
 # One mipmap entry (0x7f010000). Package, type and value pools use UTF-16.
 def chunk(kind,header,body):
  return h(kind,8+len(header))+u(8+len(header)+len(body))+header+body
 def pool(text):
  return chunk(1,u(1,0,0,32,0),u(0)+pad(h(len(text))+text.encode('utf-16le')+h(0)))
 types,keys=pool('mipmap'),pool('reader')
 spec=chunk(0x202,u(1,1),u(0))
 config=u(64)+bytes(10)+h(640)+bytes(48)
 entry=h(8,0)+u(0)+h(8,0x0300)+u(0)
 table=chunk(0x201,u(1,1,88)+config,u(0)+entry)
 header=u(0x7f)+'local.isletvideo'.encode('utf-16le').ljust(256,b'\0')+u(288,1,288+len(types),1,0)
 package=chunk(0x200,header,types+keys+spec+table)
 return chunk(2,u(1),pool(icon_path)+package)

def manifest():
 attrs={'maxSdkVersion':0x01010271,'theme':0x1010000,'label':0x1010001,'icon':0x1010002,'name':0x1010003,'exported':0x1010010,'configChanges':0x101001f,'minSdkVersion':0x101020c,'versionCode':0x101021b,'versionName':0x101021c,'targetSdkVersion':0x1010270,'allowBackup':0x1010280,'hardwareAccelerated':0x10102d3,'enableOnBackInvokedCallback':0x101066c}
 s=list(attrs)
 def ix(t):
  if t not in s:s.append(t)
  return s.index(t)
 prefix=ix('android');ns=ix('http://schemas.android.com/apk/res/android')
 def chunk(t,b,hs=16):return h(t,hs)+u(len(b)+8)+b
 def node(t,b):return chunk(t,u(1,-1)+b)
 def tag(name,values={},body=b''):
  pair=u(-1,ix(name));a=b''
  for k,v in sorted(values.items(),key=lambda p:attrs.get(p[0],0xffffffff)):
   typ=3 if isinstance(v,str) else 18 if type(v)==bool else 1 if k in ('theme','icon') else 16
   val=ix(v) if typ==3 else -1 if v is True else int(v)
   a+=u(ns if k in attrs else -1,ix(k),val if typ==3 else -1,8|(typ<<24),val)
  return node(258,pair+h(20,20,len(values),0,0,0)+a)+body+node(259,pair)
 intent=tag('intent-filter',{},tag('action',{'name':'android.intent.action.MAIN'})+tag('category',{'name':'android.intent.category.LAUNCHER'}))
 act=tag('activity',{'name':'local.isletvideo.Main','configChanges':0xda0,'exported':True},intent)
 app=tag('application',{'label':'黑边可调播放器','icon':0x7f010000,'theme':0x01030007,'allowBackup':False,'hardwareAccelerated':True,'enableOnBackInvokedCallback':False},act)
 root=tag('manifest',{'package':'local.isletvideo','versionCode':34,'versionName':'2.22'},tag('uses-sdk',{'minSdkVersion':26,'targetSdkVersion':34})+tag('uses-permission',{'name':'android.permission.READ_EXTERNAL_STORAGE','maxSdkVersion':32})+tag('uses-permission',{'name':'android.permission.READ_MEDIA_VIDEO'})+tag('uses-permission',{'name':'android.permission.READ_MEDIA_VISUAL_USER_SELECTED'})+tag('uses-permission',{'name':'android.permission.WRITE_SETTINGS'})+tag('uses-permission',{'name':'android.permission.INTERNET'})+app)
 data=b'';off=[]
 for t in s:off.append(len(data));data+=h(len(t))+t.encode('utf-16le')+h(0)
 pool=chunk(1,u(len(s),0,0,28+4*len(s),0)+u(*off)+pad(data),28)
 return chunk(3,pool+chunk(384,u(*attrs.values()),8)+node(256,u(prefix,ns))+root+node(257,u(prefix,ns)),8)

# DEX 035 assembler. All methods use 32-bit registers and invoke-35c or range.
S=set();T=set();P=set();F=set();M=set();classes={}
def typ(t):T.add(t);S.add(t);return t
def short(p):return ''.join('L' if t[0] in 'L[' else t for t in p)
def method(c,name,r,*args):
 p=tuple(map(typ,(r,)+args));P.add(p);S.update([name,short(p)])
 m=(typ(c),name,p);M.add(m);return m
def field(c,name,t):
 f=(typ(c),name,typ(t));S.add(name);F.add(f);return f
def cls(c,base,*interfaces):
 classes[typ(c)]=(typ(base),tuple(map(typ,interfaces)),{})
def start(c,name,r,args,regs,flags=1):
 global code,labels,patches,outgoing
 code=[];labels={};patches=[]
 outgoing=[]
 m=method(c,name,r,*args)
 classes[c][2][m]=(flags,regs,code,labels,patches,outgoing)
def emit(*a):code.extend(a)
def ref(kind,t):return (kind,t)
def label(k):labels[k]=len(code)
def branch(op,k):patches.append((len(code),k));emit(op,0)
def const(d,v):emit(0x13+d*256,v)
def string(d,s):S.add(s);emit(26+d*256,ref('s',s))
def new(d,t):emit(34+d*256,ref('t',typ(t)))
def cast(d,t):emit(31+d*256,ref('t',typ(t)))
def get(d,o,f):emit(0x54+d*256+o*4096,ref('f',f))
def put(d,o,f):emit(0x5b+d*256+o*4096,ref('f',f))
def call(op,regs,c,name,r,*args,out=None):
 assert len(regs)==sum(2 if x in ('J','D') else 1 for x in args)+(op!='s'),(name,regs)
 outgoing.append(len(regs))
 m=ref('m',method(c,name,r,*args))
 b={'v':110,'b':111,'d':112,'s':113,'i':114}[op]
 if len(regs)>5:
  assert list(regs)==list(range(regs[0],regs[0]+len(regs)))
  emit(b+6+256*len(regs),m,regs[0])
 else:
  a=list(regs)+[0]*5
  emit(b+4096*len(regs)+256*a[4],m,sum(a[i]<<(4*i) for i in range(4)))
 if out!=None:emit((12 if r[0] in 'L[' else 11 if r in ('J','D') else 10)+256*out)
def init(d,t,*args):
 new(d,t);call('d',[d]+[x[0] for x in args],t,'<init>','V',*[x[1] for x in args])
def dex():
 ss=sorted(S);ts=sorted(T);ps=sorted(P);fs=sorted(F);ms=sorted(M);cs=list(classes)
 indexes={k:{x:i for i,x in enumerate(a)} for k,a in zip('stpfm',[ss,ts,ps,fs,ms])}
 si,ti,pi,fi,mi=[indexes[k].__getitem__ for k in 'stpfm']
 pos=112;tables=[];maps=[]
 for k,(a,w) in enumerate([(range(1),0),(ss,4),(ts,4),(ps,12),(fs,8),(ms,8),(cs,32)]):
  if len(a):maps.append((k,len(a),pos if k else 0))
  if k:tables.extend([len(a),pos if len(a) else 0])
  pos+=len(a)*w
 data=bytearray()
 def add(k,b,align=False):
  if align:data.extend(b'\0'*(-len(data)%4))
  at=pos+len(data)
  if maps[-1][0]!=k:maps.append((k,0,at))
  t,n,o=maps[-1];maps[-1]=(t,n+1,o)
  data.extend(b);return at
 ids=b''.join(u(add(0x2002,leb(len(x))+x.encode()+b'\0')) for x in ss)
 ids+=u(*map(si,ts))
 lists={():0}
 for p in [p[1:] for p in ps]+[classes[c][1] for c in cs]:
  if p not in lists:lists[p]=add(0x1001,u(len(p))+h(*map(ti,p)),True)
 ids+=b''.join(u(si(short(p)),ti(p[0]),lists[p[1:]]) for p in ps)
 ids+=b''.join(h(ti(c),ti(t))+u(si(n)) for c,n,t in fs)
 ids+=b''.join(h(ti(c),pi(p))+u(si(n)) for c,n,p in ms)
 offsets={}
 for c in cs:
  for m,(flags,regs,ops,labs,fix,invokes) in classes[c][2].items():
   for i,k in fix:ops[i+1]=labs[k]-i
   ins=h(*(indexes[x[0]][x[1]] if type(x)==tuple else x for x in ops))
   tries='catch' in labs
   extra=b''
   if tries:
    extra=b'\0'*(-len(ins)%4)+u(labs['try'])+h(labs['end']-labs['try'],1)+bytes([1,0])+leb(labs['catch'])
   outs=max(invokes,default=0)
   assert len(m[2])<=regs and (outs<=5 or outs<=regs),m
   offsets[m]=add(0x2001,h(regs,len(m[2]),outs,int(tries))+u(0,len(ops))+ins+extra,True)
 annotation=add(0x2004,b'\x01'+leb(ti(js_annotation))+b'\x00')
 aset=add(0x1003,u(1,annotation),True)
 exposed=sorted(mi(m) for m in classes[A][2] if m[1] in ('pickedTree','sourceAt','resumeFile','restore','enqueue','take','deviceWidthDp','videoAccess','requestVideos','battery','brightness','volume','rotate'))
 assert len(exposed)==13
 directory=add(0x2006,u(0,0,len(exposed),0)+b''.join(u(m,aset) for m in exposed),True)
 for c,(base,it,methods) in classes.items():
  fields=[fi(f) for f in fs if f[0]==c]
  groups=[[m for m in sorted(methods) if (m[1]=='<init>')==direct] for direct in [True,False]]
  blob=b''.join(leb(n) for n in [0,len(fields),*map(len,groups)])
  prev=0
  for i in fields:blob+=leb(i-prev)+leb(1);prev=i
  for group in groups:
   prev=0
   for m in group:blob+=leb(mi(m)-prev)+leb(methods[m][0])+leb(offsets[m]);prev=mi(m)
  ids+=u(ti(c),1,ti(base),lists[it],-1,directory if c==A else 0,add(0x2000,blob),0)
 assert len(ids)+112==pos
 mo=add(0x1000,b'',True);data.extend(u(len(maps))+b''.join(u(*m) for m in maps))
 raw=u(pos+len(data),112,0x12345678,0,0,mo,*tables,len(data),pos)+ids+data
 raw=hashlib.sha1(raw).digest()+raw
 return b'dex\n035\0'+u(zlib.adler32(raw))+raw
A='Llocal/isletvideo/Main;';B='Llocal/isletvideo/Picker;'
Act='Landroid/app/Activity;';C='Landroid/content/Context;';I='Landroid/content/Intent;';U='Landroid/net/Uri;';AU='['+U
W='Landroid/webkit/WebView;';WC='Landroid/webkit/WebChromeClient;';Settings='Landroid/webkit/WebSettings;'
CB='Landroid/webkit/ValueCallback;';Params='Landroid/webkit/WebChromeClient$FileChooserParams;'
Str='Ljava/lang/String;';Obj='Ljava/lang/Object;';V='V';Z='Z';N='I'
List='Ljava/util/ArrayList;';Doc='Landroid/provider/DocumentsContract;';CR='Landroid/content/ContentResolver;';Cur='Landroid/database/Cursor;'
Run='Ljava/lang/Runnable;';Thread='Ljava/lang/Thread;';Clip='Landroid/content/ClipData;';Item='Landroid/content/ClipData$Item;'
cls(A,Act);cls(B,WC,Run)
callback=field(A,'callback',CB);owner=field(B,'owner',A);picker=field(A,'picker',B)
tree=field(A,'tree',U);files=field(A,'files',List);web=field(A,'web',W)
paths=field(A,'paths',List)
Pool='Ljava/util/concurrent/ExecutorService;'
Results='Ljava/util/concurrent/ConcurrentHashMap;'
pool=field(A,'pool',Pool);results=field(A,'results',Results)
for c,t in [(A,Act),(B,WC)]:
 start(c,'<init>',V,[],1,65537);call('d',[0],t,'<init>',V);emit(14)
Bundle='Landroid/os/Bundle;'
start(A,'onCreate',V,[Bundle],8)
call('b',[6,7],Act,'onCreate',V,Bundle)
fast_io=globals().get('fast_io',True)
batch_io=fast_io and globals().get('batch_io',True)
const(1,8 if batch_io else 5 if fast_io else 2)
call('s',[1],'Ljava/util/concurrent/Executors;','newFixedThreadPool',Pool,N,out=2);put(2,6,pool)
init(2,Results);put(2,6,results)
init(0,W,(6,C));put(0,6,web)
if batch_io: # Keep the WebView fixed. Reader handles feedback on the boundary images.
 const(2,2);call('v',[0,2],W,'setOverScrollMode',V,N)
 const(3,0);call('v',[0,2,3],W,'setRendererPriorityPolicy',V,N,Z)
 emit(0x214,0x2a23,0xff10);call('v',[0,2],W,'setBackgroundColor',V,N)
call('v',[0],W,'getSettings',Settings,out=1)
const(2,1)
for name in ['setJavaScriptEnabled','setDomStorageEnabled']:
 call('v',[1,2],Settings,name,V,Z)
const(2,0)
for name in ['setMediaPlaybackRequiresUserGesture','setAllowFileAccess','setAllowFileAccessFromFileURLs','setAllowUniversalAccessFromFileURLs']:
 call('v',[1,2],Settings,name,V,Z)
init(3,B);put(6,3,owner);put(3,6,picker)
string(4,'ReaderFiles');call('v',[0,6,4],W,'addJavascriptInterface',V,Obj,Str)
Lan='Llocal/isletvideo/Lan;'
init(5,Lan,(0,W))
string(4,'VideoLan');call('v',[0,5,4],W,'addJavascriptInterface',V,Obj,Str)
call('v',[0,3],W,'setWebChromeClient',V,WC)
# Install the local media handler before the page can request its first frame.

call('v',[0,5],W,'setWebViewClient',V,'Landroid/webkit/WebViewClient;')
call('v',[6,0],Act,'setContentView',V,'Landroid/view/View;')
string(2,'file:///android_asset/index.html');call('v',[0,2],W,'loadUrl',V,Str);emit(14)
start(A,'onBackPressed',V,[],4)
get(0,3,web);branch(0x038,'end')
string(1,'window.readerBack && window.readerBack()');const(2,0)
call('v',[0,1,2],W,'evaluateJavascript',V,Str,CB)
label('end');emit(14)
pending=field(A,'pending',Str)
start(A,'resumeFile',V,[Str],2)
put(1,0,pending);emit(14)
start(B,'onShowFileChooser',Z,[W,CB,Params],10)
get(0,6,owner);put(8,0,callback)
get(1,0,pending);branch(0x138,'choose')
const(2,0);put(2,0,pending)
call('s',[1],U,'parse',U,Str,out=2)
init(3,List);call('v',[3,2],List,'add',Z,Obj);put(3,0,files)
call('v',[6],B,'run',V);const(0,1);emit(15)
label('choose')
call('v',[9],Params,'getAcceptTypes','['+Str,out=1)
emit(0x1221);branch(0x238,'normal') # array-length v2,v1
const(2,0);emit(0x146,0x201)
string(2,'application/x-reader-folder');call('v',[2,1],Str,'equals',Z,Obj,out=3)
branch(0x338,'normal')
string(1,'android.intent.action.OPEN_DOCUMENT_TREE');init(2,I,(1,Str));const(3,42);branch(0x29,'launch')
label('normal');string(1,'android.intent.action.OPEN_DOCUMENT');init(2,I,(1,Str));string(1,'*/*')
call('v',[2,1],I,'setType',I,Str)
string(1,'android.intent.extra.ALLOW_MULTIPLE');const(3,1)
call('v',[2,1,3],I,'putExtra',I,Str,Z)
string(1,'android.intent.category.OPENABLE');call('v',[2,1],I,'addCategory',I,Str)
const(3,41)
label('launch');const(4,67);call('v',[2,4],I,'addFlags',I,N)
call('v',[0,2,3],Act,'startActivityForResult',V,I,N)
const(0,1);emit(15)
start(A,'onActivityResult',V,[N,N,I],12)
const(0,87);branch(0x9033,'pickerResult')
call('s',[10],Lan,'deletionResult',V,N);emit(14)
label('pickerResult')
get(0,8,callback);branch(0x038,'done')
init(1,List);put(1,8,files)
init(2,List);put(2,8,paths)
if batch_io:const(3,0);put(3,8,tree)
const(2,-1);branch(0x2a33,'returnFiles');branch(0xb38,'returnFiles')
call('v',[11],I,'getData',U,out=2);const(3,42);branch(0x3933,'single')
branch(0x238,'returnFiles');put(2,8,tree)
call('v',[8,2],A,'retain',V,U)
if batch_io:
 get(4,8,web);string(5,'window.readerTreeReady && window.readerTreeReady()');const(6,0)
 call('v',[4,5,6],W,'evaluateJavascript',V,Str,CB);branch(0x29,'returnFiles')
else:init(4,Thread,(8,Run));call('v',[4],Thread,'start',V);emit(14)
label('single');call('v',[11],I,'getClipData',Clip,out=3);branch(0x339,'multiple')
branch(0x238,'returnFiles');call('v',[8,2],A,'retain',V,U);call('v',[1,2],List,'add',Z,Obj);branch(0x29,'returnFiles')
label('multiple');const(4,0);call('v',[3],Clip,'getItemCount',N,out=5)
label('loop');branch(0x5435,'returnFiles')
call('v',[3,4],Clip,'getItemAt',Item,N,out=6);call('v',[6],Item,'getUri',U,out=6)
call('v',[8,6],A,'retain',V,U);call('v',[1,6],List,'add',Z,Obj);emit(0x4d8,0x104);branch(0x29,'loop')
label('returnFiles');get(0,8,picker);call('v',[0],B,'run',V)
label('done');emit(14)
start(B,'run',V,[],7)
get(0,6,owner);get(1,0,callback);branch(0x138,'done')
get(2,0,files);const(3,0);put(3,0,callback)
call('v',[2],List,'size',N,out=4);branch(0x438,'send')
emit(0x4323,ref('t',typ(AU)));call('v',[2,3],List,'toArray','['+Obj,'['+Obj,out=3);cast(3,AU)
label('send');call('i',[1,3],CB,'onReceiveValue',V,Obj)
label('done');emit(14)
exec(Path('storage.py').read_text(encoding='utf8'))
exec(Path('stream.py').read_text(encoding='utf8'))
if batch_io:
 exec(Path('directory.py').read_text(encoding='utf8'))

exec(Path('preview.py').read_text(encoding='utf8'))
exec(Path('videos.py').read_text(encoding='utf8'))
exec(Path('jobs.py').read_text(encoding='utf8'))
if globals().get('include_window',True):exec(Path('window_mode.py').read_text(encoding='utf-8-sig'))

exec(Path('batch.py').read_text(encoding='utf8'))
exec(Path('levels.py').read_text(encoding='utf8'))
start(A,'battery',N,[],4)
label('try');string(0,'batterymanager')
call('v',[3,0],C,'getSystemService',Obj,Str,out=1)
manager='Landroid/os/BatteryManager;'
cast(1,manager);const(0,4)
call('v',[1,0],manager,'getIntProperty',N,N,out=0)
label('end');emit(15)
label('catch');emit(13);const(0,-1);emit(15)
enabled=field(A,'enabled',N)
start(A,'volumeKeys',V,[N],2)
intfield(89,1,0,enabled);emit(14)
for action in ['onKeyDown','onKeyUp']:
 start(A,action,Z,[N,'Landroid/view/KeyEvent;'],7)
 intfield(82,0,4,enabled);branch(0x038,'pass')
 const(0,24);branch(0x5032,'up')
 const(0,25);branch(0x5033,'pass')
 string(1,'window.turn(1)');branch(0x29,'handle')
 label('up');string(1,'window.turn(-1)')
 label('handle')
 if action=='onKeyDown':
  get(0,4,web);const(2,0);call('v',[0,1,2],W,'evaluateJavascript',V,Str,CB)
 const(0,1);emit(15)
 label('pass');call('b',[4,5,6],Act,action,Z,N,'Landroid/view/KeyEvent;',out=0);emit(15)
def lp(b):return u(len(b))+b
sha=lambda b:hashlib.sha256(b).digest()
def digest(parts):
 chunks=[p[i:i+1048576] for p in parts for i in range(0,len(p),1048576)]
 return sha(b'\x5a'+u(len(chunks))+b''.join(sha(b'\xa5'+lp(x)) for x in chunks))
def sign(raw):
 keyfile=Path('release-key.pem')
 if not keyfile.exists():
  key=rsa.generate_private_key(public_exponent=65537,key_size=3072)
  keyfile.write_bytes(key.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))
 key=serialization.load_pem_private_key(keyfile.read_bytes(),None)
 certfile=Path('release-cert.der')
 if not certfile.exists():
  name=x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME,'Islet Video')])
  cert=x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(x509.random_serial_number()).not_valid_before(datetime.datetime(2024,1,1)).not_valid_after(datetime.datetime(2065,1,1)).sign(key,hashes.SHA256())
  certfile.write_bytes(cert.public_bytes(serialization.Encoding.DER))
 cert=certfile.read_bytes()
 pub=key.public_key().public_bytes(serialization.Encoding.DER,serialization.PublicFormat.SubjectPublicKeyInfo)
 cd=unpack_from('<I',raw,len(raw)-6)[0]
 alg=u(0x0103)
 data=lp(lp(alg+lp(digest([raw[:cd],raw[cd:-22],raw[-22:]]))))+lp(lp(cert))+lp(b'')
 sig=key.sign(data,padding.PKCS1v15(),hashes.SHA256())
 signer=lp(data)+lp(lp(alg+lp(sig)))+lp(pub)
 block=u(0x7109871a)+lp(lp(signer))
 pair=pack('<Q',len(block))+block
 size=pack('<Q',len(pair)+24)
 full=size+pair+size+b'APK Sig Block 42'
 return raw[:cd]+full+raw[cd:-6]+u(cd+len(full))+raw[-2:]
if __name__=='__main__':
 import subprocess
 tools=Path(os.environ.get('VIDEO_ANDROID_TOOLS','.tools'))
 jdk=Path(os.environ['JAVA_HOME'])/'bin'
 out=Path('.tools/lan');out.mkdir(parents=True,exist_ok=True)
 subprocess.run([jdk/'javac.exe','--release','8','-encoding','UTF-8','-cp',tools/'android.jar','-d',out,'Lan.java'],check=True)
 subprocess.run([jdk/'java.exe','-cp',tools/'r8-8.3.37.jar','com.android.tools.r8.D8','--release','--min-api','26','--lib',tools/'android.jar','--output',out,*out.rglob('*.class')],check=True)
 buf=io.BytesIO()
 with zipfile.ZipFile(buf,'w',zipfile.ZIP_DEFLATED) as z:
  # First local ZIP entry starts its data at 30+14=44, 4-byte aligned.
  z.writestr('resources.arsc',resources(),zipfile.ZIP_STORED)
  z.write('reader.png',icon_path)
  z.writestr('AndroidManifest.xml',manifest())
  z.writestr('classes.dex',dex())
  z.write(out/'classes.dex','classes2.dex')
  for p in Path('assets').glob('*'):z.write(p,p.as_posix())
 Path('黑边可调播放器.apk').write_bytes(sign(buf.getvalue()))


