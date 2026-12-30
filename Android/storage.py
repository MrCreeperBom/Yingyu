# Storage Access Framework, exposed only to the bundled reader page.
js_annotation=typ('Landroid/webkit/JavascriptInterface;')
PFD='Landroid/os/ParcelFileDescriptor;'
Stream='Landroid/os/ParcelFileDescriptor$AutoCloseInputStream;'
Channel='Ljava/nio/channels/FileChannel;'
Pdf='Landroid/graphics/pdf/PdfRenderer;'
Page='Landroid/graphics/pdf/PdfRenderer$Page;'
Bitmap='Landroid/graphics/Bitmap;'
Config='Landroid/graphics/Bitmap$Config;'
Format='Landroid/graphics/Bitmap$CompressFormat;'
Bytes='Ljava/io/ByteArrayOutputStream;'
Base64='Landroid/util/Base64;'
Closeable='Ljava/lang/AutoCloseable;'
def objret(i):emit(17+256*i)
start(A,'apkPath',Str,[],2)
call('v',[1],Act,'getPackageCodePath',Str,out=0);objret(0)
start(A,'dataPath',Str,[],2)
call('v',[1],Act,'getDataDir','Ljava/io/File;',out=0)
call('v',[0],'Ljava/io/File;','getAbsolutePath',Str,out=0);objret(0)
def close(o,v):call('v',[o,v],A,'closeQuietly',V,Closeable)
def open_source(o,address):
 string(0,'content://')
 call('v',[address,0],Str,'startsWith',Z,Str,out=1)
 branch(0x138,'invalid')
 call('s',[address],U,'parse',U,Str,out=1)
 call('v',[o],Act,'getContentResolver',CR,out=2)
 string(3,'r')
 call('v',[2,1,3],CR,'openFileDescriptor',PFD,U,Str,out=4)
def fail(resources,o):
 label('catch');emit(13)
 for v in resources:close(o,v)
 label('invalid');const(0,0);objret(0)
start(A,'retain',V,[U],4)


label('try');call('v',[2],Act,'getContentResolver',CR,out=0)
const(1,1);call('v',[0,3,1],CR,'takePersistableUriPermission',V,U,N)
const(1,2);call('v',[0,3,1],CR,'takePersistableUriPermission',V,U,N)
label('end');emit(14);label('catch');emit(13,14)
start(A,'closeQuietly',V,[Closeable],3)
branch(0x238,'end')
label('try');call('i',[2],Closeable,'close',V)
label('end');emit(14);label('catch');emit(13,14)
start(A,'sourceFolder',Str,[N],4)
label('try');get(0,2,paths);call('v',[0,3],List,'get',Obj,N,out=1)
cast(1,Str);label('end');objret(1);fail([],2)
start(A,'sourceAt',Str,[N],4)
label('try');get(0,2,files);call('v',[0,3],List,'get',Obj,N,out=1)
call('v',[1],Obj,'toString',Str,out=0);label('end');objret(0);fail([],2)

JsonArray='Lorg/json/JSONArray;'
start(A,'readPart',Str,[Str,Str,N],16)
const(4,0);const(5,0)
label('try');open_source(12,13)
init(6,Stream,(4,PFD));emit(0x6507)
call('v',[5],Stream,'getChannel',Channel,out=6)
call('s',[14],'Ljava/lang/Long;','parseLong','J',Str,out=7)
call('v',[6,7,8],Channel,'position',Channel,'J')
emit(0xf923,ref('t',typ('[B')))
call('v',[5,9],Stream,'read',N,'[B',out=10)
close(12,5);const(7,0);const(8,2)
call('s',[9,7,10,8],Base64,'encodeToString',Str,'[B',N,N,N,out=0)
label('end');objret(0);fail([5,4],12)

# Page -1 returns page count. A white background keeps transparent PDFs legible.
