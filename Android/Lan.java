package local.isletvideo;
import android.webkit.JavascriptInterface;
import android.os.Handler;
import android.os.Looper;
import java.nio.charset.StandardCharsets;

public final class Lan extends android.webkit.WebViewClient {
 private static final String PREFIX="https://islet.invalid/movie/";
 private volatile java.util.Map<String,android.net.Uri> movie=java.util.Collections.emptyMap();
 @JavascriptInterface public String movieSource(String value){
  android.net.Uri uri=android.net.Uri.parse(value);
  if(!"content".equals(uri.getScheme()))return "";
  String key=PREFIX+java.util.UUID.randomUUID();
  movie=java.util.Collections.singletonMap(key,uri);
  return key;
 }
 @Override public android.webkit.WebResourceResponse shouldInterceptRequest(android.webkit.WebView view,android.webkit.WebResourceRequest req){
  if(!req.getUrl().toString().startsWith(PREFIX))return null;
  android.net.Uri uri=movie.get(req.getUrl().toString());
  if(uri==null)return new android.webkit.WebResourceResponse("text/plain",null,404,"Not Found",null,null);
  java.io.FileInputStream stream=null;
  try{
   android.content.ContentResolver cr=view.getContext().getContentResolver();
   String mime=cr.getType(uri);
   if(mime==null||!mime.startsWith("video/"))mime="video/mp4";
   stream=new android.os.ParcelFileDescriptor.AutoCloseInputStream(cr.openFileDescriptor(uri,"r"));
   long size=stream.getChannel().size(),start=0,end=size-1;
   String range=null;
   for(java.util.Map.Entry<String,String> e:req.getRequestHeaders().entrySet())
    if("Range".equalsIgnoreCase(e.getKey()))range=e.getValue();
   java.util.Map<String,String> headers=new java.util.HashMap<>();
   headers.put("Accept-Ranges","bytes");
   headers.put("Cache-Control","no-store");
   headers.put("Access-Control-Allow-Origin","*");
   if(range!=null){
    String[] parts=range.substring(6).split("-",-1);
    if(parts[0].isEmpty())start=Math.max(0,size-Long.parseLong(parts[1]));
    else{
     start=Long.parseLong(parts[0]);
     if(!parts[1].isEmpty())end=Math.min(end,Long.parseLong(parts[1]));
    }
    if(start>end){
     stream.close();headers.put("Content-Range","bytes */"+size);
     return new android.webkit.WebResourceResponse(mime,null,416,"Range Not Satisfiable",headers,null);
    }
    headers.put("Content-Range","bytes "+start+"-"+end+"/"+size);
   }
   // Android WebView may seek the intercepted stream itself before the first read.
   // Defer positioning so that the requested offset is applied exactly once.
   final long base=start;
   final java.nio.channels.FileChannel channel=stream.getChannel();
   final long length=end-start+1;
   headers.put("Content-Length",Long.toString(length));
   java.io.InputStream data=new java.io.FilterInputStream(stream){
    long left=length,offset=0;
    void prepare()throws java.io.IOException{
     if(offset<base){channel.position(base);offset=base;}
    }
    public int read(byte[] b,int off,int len)throws java.io.IOException{
     if(left<=0)return -1;
     prepare();int n=super.read(b,off,(int)Math.min(left,len));if(n>0)left-=n;return n;
    }
    public int read()throws java.io.IOException{if(left<=0)return -1;prepare();left--;return super.read();}
    public long skip(long n)throws java.io.IOException{
     if(n<=0)return 0;
     long prefix=Math.min(n,base-offset);
     offset+=prefix;
     long count=Math.min(n-prefix,left);
     channel.position(channel.position()+prefix+count);
     left-=count;return prefix+count;
    }
    public int available()throws java.io.IOException{return (int)Math.min(base-offset+left,Integer.MAX_VALUE);}
   };

   return new android.webkit.WebResourceResponse(mime,null,range==null?200:206,range==null?"OK":"Partial Content",headers,data);
  }catch(Exception e){
   if(stream!=null)try{stream.close();}catch(Exception ignored){}
   android.util.Log.w("IsletRestore",e.getClass().getSimpleName());
   return new android.webkit.WebResourceResponse("text/plain",null,404,"Not Found",null,null);
  }
 }
 private void danReply(int id,int status,String chunk){
  String js="window.danResult("+id+","+status+","+org.json.JSONObject.quote(chunk)+")";
  ui.post(()->web.evaluateJavascript(js,null));
 }
 @JavascriptInterface public void online(int id,String kind,String key){
  downloads.execute(()->{
   java.net.HttpURLConnection c=null;
   try{
    String base="https://api.bilibili.com/",url;
    boolean shortUrl="short".equals(kind),post="sn".equals(kind);
    if(shortUrl&&key.matches("[a-zA-Z0-9_-]{1,48}"))url="https://b23.tv/"+key;
    else if("bv".equals(kind)&&key.matches("BV[a-zA-Z0-9]{10}"))url=base+"x/web-interface/view?bvid="+key;
    else{
     if(!key.matches("[0-9]{1,16}"))throw new IllegalArgumentException();
     switch(kind){
      case "av":url=base+"x/web-interface/view?aid="+key;break;
      case "cid":url=base+"x/v1/dm/list.so?oid="+key;break;
      case "ep":url=base+"pgc/view/web/season?ep_id="+key;break;
      case "ss":url=base+"pgc/view/web/season?season_id="+key;break;
      case "seasonInfo":url=base+"pgc/view/web/simple/season?ep_id="+key;break;
      case "sections":url=base+"pgc/web/season/section?season_id="+key;break;
      case "series":url="https://ani.gamer.com.tw/animeVideo.php?sn="+key;break;
      case "sn":url="https://ani.gamer.com.tw/ajax/danmuGet.php";break;
      default:throw new IllegalArgumentException();
     }
    }
    c=(java.net.HttpURLConnection)new java.net.URL(url).openConnection();
    c.setConnectTimeout(12000);c.setReadTimeout(14000);c.setInstanceFollowRedirects(false);
    c.setRequestProperty("Referer",post||"series".equals(kind)?"https://ani.gamer.com.tw/animeVideo.php?sn="+key:"https://www.bilibili.com/");
    if(post){
     c.setRequestMethod("POST");c.setDoOutput(true);
     c.setRequestProperty("Content-Type","application/x-www-form-urlencoded");
     try(java.io.OutputStream out=c.getOutputStream()){out.write(("sn="+key).getBytes(StandardCharsets.UTF_8));}
    }
    int code=c.getResponseCode();
    if(shortUrl){danReply(id,302,c.getHeaderField("Location"));return;}
    if(code!=200){danReply(id,code,"");return;}
    try(java.io.InputStream in=c.getInputStream()){
     byte[] buf=new byte[98304];int used=0,total=0,n;
     while((n=in.read(buf,used,buf.length-used))!=-1){
      total+=n;used+=n;
      if(total>8388608)throw new java.io.IOException();
      if(used==buf.length){danReply(id,0,android.util.Base64.encodeToString(buf,2));used=0;}
     }
     if(used>0)danReply(id,0,android.util.Base64.encodeToString(buf,0,used,2));
     danReply(id,200,"");
    }
   }catch(java.net.SocketTimeoutException e){danReply(id,-2,"");}
   catch(java.net.ConnectException e){danReply(id,-3,"");}
   catch(Exception e){danReply(id,-1,"");}
   finally{if(c!=null)c.disconnect();}
  });
 }
 private final java.util.concurrent.ExecutorService downloads=java.util.concurrent.Executors.newSingleThreadExecutor();
 private static java.lang.ref.WeakReference<Lan> deletion=new java.lang.ref.WeakReference<>(null);
 private java.util.List<Integer> deleted,requested;
 private void finishDelete(boolean granted){
  if(granted)deleted.addAll(requested);
  web.evaluateJavascript("window.videoDeleteResult("+deleted.toString()+")",null);
  deletion.clear();
 }
 public static void deletionResult(int code){
  Lan target=deletion.get();if(target!=null)target.finishDelete(code==android.app.Activity.RESULT_OK);
 }
 @JavascriptInterface public void removeVideos(String values){
  downloads.execute(()->{
   android.content.Context ctx=web.getContext();
   android.content.ContentResolver cr=ctx.getContentResolver();
   java.util.List<android.net.Uri> ask=new java.util.ArrayList<>();
   deleted=new java.util.ArrayList<>();requested=new java.util.ArrayList<>();
   try{
    org.json.JSONArray files=new org.json.JSONArray(values);
    for(int i=0;i<files.length();i++)try{
     android.net.Uri uri=android.net.Uri.parse(files.getString(i));
     if(!"content".equals(uri.getScheme()))continue;
     if("media".equals(uri.getAuthority())&&uri.getPath().matches("/[^/]+/video/media/[0-9]+")){
      if(android.os.Build.VERSION.SDK_INT>=30){ask.add(uri);requested.add(i);}
      else if(cr.delete(uri,null,null)>0)deleted.add(i);
     }else if(android.provider.DocumentsContract.isDocumentUri(ctx,uri)){
      String mime=cr.getType(uri);
      if(mime!=null&&mime.startsWith("video/")&&android.provider.DocumentsContract.deleteDocument(cr,uri))deleted.add(i);
     }
    }catch(Exception ignored){}
   }catch(Exception ignored){}
   ui.post(()->{
    if(ask.isEmpty()){finishDelete(false);return;}
    try{
     android.app.PendingIntent prompt=(android.app.PendingIntent)android.provider.MediaStore.class.getMethod("createDeleteRequest",android.content.ContentResolver.class,java.util.Collection.class).invoke(null,cr,ask);
     deletion=new java.lang.ref.WeakReference<>(this);
     ((android.app.Activity)ctx).startIntentSenderForResult(prompt.getIntentSender(),87,null,0,0,0);
    }catch(Exception e){finishDelete(false);}
   });
  });
 }
 private final Handler ui=new Handler(Looper.getMainLooper());
 @JavascriptInterface public void share(String value){
  ui.post(()->{
   try{
    android.net.Uri uri=android.net.Uri.parse(value);
    if(!"content".equals(uri.getScheme()))throw new IllegalArgumentException();
    android.content.Context ctx=web.getContext();
    String type=ctx.getContentResolver().getType(uri);
    if(type!=null&&!type.startsWith("video/")&&!"application/octet-stream".equals(type)&&!"application/x-matroska".equals(type))throw new IllegalArgumentException();
    android.content.Intent send=new android.content.Intent(android.content.Intent.ACTION_SEND);
    send.setType(type!=null&&type.startsWith("video/")?type:"video/*");
    send.putExtra(android.content.Intent.EXTRA_STREAM,uri);
    send.setClipData(android.content.ClipData.newRawUri("video",uri));
    send.addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION);
    ctx.startActivity(android.content.Intent.createChooser(send,"分享视频").addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK));
   }catch(Exception e){web.evaluateJavascript("window.notice?.('无法分享，请检查文件授权')",null);}
  });
 }
 @JavascriptInterface public int brightness(){
  try{return android.provider.Settings.System.getInt(web.getContext().getContentResolver(),"screen_brightness");}
  catch(Exception e){return -1;}
 }
 @JavascriptInterface public boolean canWriteLight(){
  try{return Boolean.TRUE.equals(android.provider.Settings.System.class.getMethod("canWrite",android.content.Context.class).invoke(null,web.getContext()));}
  catch(Exception e){return false;}
 }
 @JavascriptInterface public void allowLight(){
  ui.post(()->{
   try{
    android.content.Context ctx=web.getContext();
    ctx.startActivity(new android.content.Intent("android.settings.action.MANAGE_WRITE_SETTINGS",android.net.Uri.parse("package:"+ctx.getPackageName())).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK));
   }catch(Exception e){web.evaluateJavascript("window.notice?.('请在系统设置中允许修改系统设置')",null);}
  });
 }
 @JavascriptInterface public boolean commitLight(int value){
  if(value<1||value>255||!canWriteLight())return false;
  try{return android.provider.Settings.System.putInt(web.getContext().getContentResolver(),"screen_brightness",value);}
  catch(Exception e){return false;}
 }
 @JavascriptInterface public void restoreStatus(String status){android.util.Log.i("IsletRestore",status);}
 public Lan(android.webkit.WebView view){
  web=view;
  web.addOnAttachStateChangeListener(new android.view.View.OnAttachStateChangeListener(){
   public void onViewAttachedToWindow(android.view.View v){}
   public void onViewDetachedFromWindow(android.view.View v){stopLink();writes.shutdownNow();downloads.shutdownNow();}
  });
 }
 private final android.webkit.WebView web;
 private volatile java.net.DatagramSocket link;
 private final java.util.concurrent.ExecutorService writes=java.util.concurrent.Executors.newSingleThreadExecutor();
 private volatile int session;
 private synchronized void stopLink(){
  session++;
  if(link!=null)link.close();
  link=null;
 }
 @JavascriptInterface public synchronized void relay(String target,String packet){
  if(target.equals("close")){stopLink();return;}
  if(target.equals("open")){
   if(link!=null)return;
   final int id=++session;
   new Thread(()->listen(id),"Video LAN").start();
   return;
  }
  final java.net.DatagramSocket current=link;
  if(writes.isShutdown()||current==null||packet.length()>1250||!target.matches("[0-9.]{7,15}"))return;
  writes.execute(()->{
   try{
    java.net.InetAddress addr=java.net.InetAddress.getByName(target);
    if(!addr.isSiteLocalAddress()&&!target.equals("255.255.255.255"))return;
    byte[] bytes=packet.getBytes(StandardCharsets.US_ASCII);
    current.send(new java.net.DatagramPacket(bytes,bytes.length,addr,45882));
   }catch(Exception ignored){}
  });
 }
 private void listen(int id){
  try(java.net.DatagramSocket socket=new java.net.DatagramSocket(45882)){
   socket.setBroadcast(true);
   synchronized(this){if(id!=session)return;link=socket;}
   byte[] buf=new byte[1300];
   while(id==session){
    java.net.DatagramPacket p=new java.net.DatagramPacket(buf,buf.length);
    socket.receive(p);
    if(!p.getAddress().isSiteLocalAddress())continue;
    String ip=p.getAddress().getHostAddress();
    String text=new String(buf,0,p.getLength(),StandardCharsets.US_ASCII);
    if(!ip.matches("[0-9.]+")||!text.matches("YV1:[A-Za-z0-9+/=]{50,1246}"))continue;
    ui.post(()->{if(id==session)web.evaluateJavascript("window.peerPacket?.('"+ip+"','"+text+"')",null);});
   }
  }catch(Exception ignored){}finally{synchronized(this){if(id==session)link=null;}}
 }
}
