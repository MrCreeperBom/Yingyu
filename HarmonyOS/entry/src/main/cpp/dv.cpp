#include "profile.h"
#include <unistd.h>
#include <napi/native_api.h>
#include <native_image/native_image.h>
#include <native_window/external_window.h>
#include <EGL/egl.h>
#include <EGL/eglext.h>
#include <GLES3/gl3.h>
#include <GLES2/gl2ext.h>
#include <hilog/log.h>
#include <algorithm>
#include <thread>
#include <chrono>
#include <condition_variable>
#include <mutex>
#include <string>

namespace {
const char* vertex=R"(#version 300 es
out vec2 uv;
uniform mat4 transform;
void main(){
 vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
 gl_Position=vec4(2.*p-1.,0.,1.);
 uv=(transform*vec4(p,0.,1.)).xy;
})";

const char* fragment=R"(precision highp float;
in vec2 uv;
out vec4 color;
uniform vec4 curve[24];
uniform mat3 ipt,trim;
uniform vec3 offset;
float reshape(float x,int k){
 vec4 c=curve[k];
 for(int i=1;i<8;i++){
  if(x<=c.w)break;
  c=curve[k+i];
 }
 return clamp(c.x+x*(c.y+c.z*x),0.,1.);
}
void main(){
 vec3 raw=texture(frame,uv).rgb;
 #ifndef RAW_YUV
 float y=dot(raw,vec3(.2126,.7152,.0722));
 raw=vec3(y,(raw.b-y)/1.8556+.5,(raw.r-y)/1.5748+.5);
 #endif
 vec3 mapped=vec3(reshape(raw.r,0),reshape(raw.g,8),reshape(raw.b,16));
 vec3 pq=clamp((mapped-offset)*ipt,0.,1.);
 vec3 t=pow(pq,vec3(32./2523.));
 vec3 lms=pow(max(t-.8359375,0.)/(18.8515625-18.6875*t),vec3(16384./2610.));
 vec3 bt2020=(lms*trim)*mat3(3.43661,-2.50645,.06984,-.79133,1.9836,-.19227,-.02595,-.09891,1.12486);
 // Keep absolute luminance and wide gamut through the compositor.
 vec3 m=pow(clamp(bt2020,0.,1.),vec3(2610./16384.));
 color=vec4(pow((.8359375+18.8515625*m)/(1.+18.6875*m),vec3(2523./32.)),1.);
})";

// System external sampler converts video range and the decoder's YUV matrix.
// Inverse tone mapping in linear light, with a hue-preserving shoulder.
const char* expandFragment=R"(precision highp float;
in vec2 uv;
out vec4 color;
void main(){
 vec3 srgb=clamp(texture(frame,uv).rgb,0.,1.);
 // Display-referred SDR video: BT.1886 with a zero black level.
 vec3 linearRGB=pow(srgb,vec3(2.4));
 float y=dot(linearRGB,vec3(.2126,.7152,.0722));
 float gain=170.+60.*smoothstep(.015,.22,y)+170.*smoothstep(.22,.95,y);
 vec3 wide=linearRGB*mat3(.627404,.329283,.043313,.069097,.919540,.011363,.016391,.088013,.895596);
 vec3 m=pow(clamp(wide*(gain/10000.),0.,1.),vec3(2610./16384.));
 color=vec4(pow((.8359375+18.8515625*m)/(1.+18.6875*m),vec3(2523./32.)),1.);
})";

GLuint shader(GLenum type,const char* src){
 GLuint s=glCreateShader(type);
 glShaderSource(s,1,&src,nullptr);glCompileShader(s);
 GLint ok=0;glGetShaderiv(s,GL_COMPILE_STATUS,&ok);
 if(!ok){
  char log[400]={};glGetShaderInfoLog(s,sizeof(log),nullptr,log);
  OH_LOG_Print(LOG_APP,LOG_ERROR,0,"YingyuDV","shader %{public}s",log);
  glDeleteShader(s);return 0;
 }
 return s;
}

#include "dvframes.h"
struct Output {
 DvFrames frames;
 EGLDisplay display=EGL_NO_DISPLAY;
 EGLContext context=EGL_NO_CONTEXT;
 EGLSurface surface=EGL_NO_SURFACE;
 OHNativeWindow* window=nullptr;
 OH_NativeImage* input=nullptr;
 GLuint texture=0,program=0;
 GLint mat=-1;
 bool setup(uint64_t id,const Profile& data,bool expand){
  if(OH_NativeWindow_CreateNativeWindowFromSurfaceId(id,&window))return false;
  display=eglGetDisplay(EGL_DEFAULT_DISPLAY);
  if(!eglInitialize(display,nullptr,nullptr))return false;
  const EGLint attr[]={EGL_SURFACE_TYPE,EGL_WINDOW_BIT,EGL_RENDERABLE_TYPE,EGL_OPENGL_ES3_BIT,
    EGL_RED_SIZE,10,EGL_GREEN_SIZE,10,EGL_BLUE_SIZE,10,EGL_ALPHA_SIZE,2,EGL_NONE};
  EGLConfig config;EGLint count=0;
  if(!eglChooseConfig(display,attr,&config,1,&count)||!count){
   OH_LOG_Print(LOG_APP,LOG_ERROR,0,"YingyuDV","10-bit EGL config unavailable");return false;
  }
  const EGLint version[]={EGL_CONTEXT_CLIENT_VERSION,3,EGL_NONE};
  context=eglCreateContext(display,config,EGL_NO_CONTEXT,version);
  OH_NativeWindow_NativeWindowHandleOpt(window,SET_FORMAT,NATIVEBUFFER_PIXEL_FMT_RGBA_1010102);
  const EGLint pq[]={EGL_GL_COLORSPACE_KHR,EGL_GL_COLORSPACE_BT2020_PQ_EXT,EGL_NONE};
  const char* exts=eglQueryString(display,EGL_EXTENSIONS);
  if(exts&&strstr(exts,"EGL_EXT_gl_colorspace_bt2020_pq"))
   surface=eglCreateWindowSurface(display,config,(EGLNativeWindowType)window,pq);
  if(!surface)surface=eglCreateWindowSurface(display,config,(EGLNativeWindowType)window,nullptr);
  if(!surface||!context||!eglMakeCurrent(display,surface,surface,context))return false;
  int cs=OH_NativeWindow_SetColorSpace(window,OH_COLORSPACE_BT2020_PQ_FULL);
  OH_NativeBuffer_MetadataType type=OH_VIDEO_HDR_HDR10;
  int meta=OH_NativeWindow_SetMetadataValue(window,OH_HDR_METADATA_TYPE,sizeof(type),reinterpret_cast<uint8_t*>(&type));
  OH_NativeBuffer_ColorSpace actual{};
  int bits=0;
  glGetIntegerv(GL_RED_BITS,&bits);
  int readback=OH_NativeWindow_GetColorSpace(window,&actual);
  OH_LOG_Print(LOG_APP,LOG_INFO,0,"YingyuDV","PQ set=%{public}d read=%{public}d space=%{public}d meta=%{public}d bits=%{public}d",cs,readback,int(actual),meta,bits);
  if(cs || meta || readback || (actual!=OH_COLORSPACE_BT2020_PQ_FULL && actual!=OH_COLORSPACE_DISPLAY_BT2020_PQ) || bits<10)return false;
  glGenTextures(1,&texture);glBindTexture(GL_TEXTURE_EXTERNAL_OES,texture);
  glTexParameteri(GL_TEXTURE_EXTERNAL_OES,GL_TEXTURE_MIN_FILTER,GL_LINEAR);
  glTexParameteri(GL_TEXTURE_EXTERNAL_OES,GL_TEXTURE_MAG_FILTER,GL_LINEAR);
  glTexParameteri(GL_TEXTURE_EXTERNAL_OES,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE);
  glTexParameteri(GL_TEXTURE_EXTERNAL_OES,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE);
  input=OH_NativeImage_Create(texture,GL_TEXTURE_EXTERNAL_OES);
  if(!input)return false;
  auto vs=shader(GL_VERTEX_SHADER,vertex);
  auto extensions=reinterpret_cast<const char*>(glGetString(GL_EXTENSIONS));
  bool raw=!expand && extensions && strstr(extensions,"GL_EXT_YUV_target");
  std::string src="#version 300 es\n";
  src+=raw?"#extension GL_EXT_YUV_target : require\n#define RAW_YUV\nuniform highp __samplerExternal2DY2YEXT frame;\n":
   "#extension GL_OES_EGL_image_external_essl3 : require\nuniform highp samplerExternalOES frame;\n";
  auto fs=shader(GL_FRAGMENT_SHADER,(src+(expand?expandFragment:fragment)).c_str());
  if(!vs||!fs)return false;
  program=glCreateProgram();glAttachShader(program,vs);glAttachShader(program,fs);glLinkProgram(program);
  glDeleteShader(vs);glDeleteShader(fs);
  GLint linked=0;glGetProgramiv(program,GL_LINK_STATUS,&linked);
  if(!linked)return false;
  glUseProgram(program);
  mat=glGetUniformLocation(program,"transform");
  if(expand)OH_LOG_Print(LOG_APP,LOG_INFO,0,"YingyuDV","SDR expansion active, 400 nit target");
  else{
   OH_LOG_Print(LOG_APP,LOG_INFO,0,"YingyuDV","Profile 5 raw=%{public}d",int(raw));
   update(data);
  }
  return true;
 }
 void update(const Profile& data){
  glUniform4fv(glGetUniformLocation(program,"curve"),24,&data.curve[0][0]);
  glUniform3fv(glGetUniformLocation(program,"offset"),1,data.offset);
  glUniformMatrix3fv(glGetUniformLocation(program,"ipt"),1,GL_FALSE,data.matrix);
  glUniformMatrix3fv(glGetUniformLocation(program,"trim"),1,GL_FALSE,data.trim);
 }
 bool haveFrame=false,logged=false;
 void draw(bool next,int64_t clock){
  if(next){
   if(OH_NativeImage_UpdateSurfaceImage(input))return;
   haveFrame=true;
  }
  if(!haveFrame)return;
  if(frames.fd>=0){auto p=frames.lookup(OH_NativeImage_GetTimestamp(input),clock);if(p)update(*p);}
  GLfloat matrix[16];
  if(OH_NativeImage_GetTransformMatrixV2(input,matrix))return;
  // The decoder transform already lives in the sampled image. An AVPlayer
  // previously attached to this surface may have left a second transform.
  int32_t orientation=0;
  if(!OH_NativeWindow_NativeWindowHandleOpt(window,GET_TRANSFORM,&orientation)&&orientation!=NATIVEBUFFER_ROTATE_NONE){
   int rc=OH_NativeWindow_NativeWindowHandleOpt(window,SET_TRANSFORM,int32_t(NATIVEBUFFER_ROTATE_NONE));
   if(!logged)OH_LOG_Print(LOG_APP,LOG_INFO,0,"YingyuDV","reset surface %{public}d rc=%{public}d",orientation,rc);
  }
  if(!logged){
   logged=true;
   OH_LOG_Print(LOG_APP,LOG_INFO,0,"YingyuDV","input matrix %{public}f %{public}f %{public}f %{public}f",matrix[0],matrix[1],matrix[4],matrix[5]);
  }
  glUniformMatrix4fv(mat,1,GL_FALSE,matrix);
  EGLint w=0,h=0;
  eglQuerySurface(display,surface,EGL_WIDTH,&w);eglQuerySurface(display,surface,EGL_HEIGHT,&h);
   glViewport(0,0,w,h);glDrawArrays(GL_TRIANGLES,0,3);
  eglSwapBuffers(display,surface);
 }
 ~Output(){
  if(input){OH_NativeImage_UnsetOnFrameAvailableListener(input);OH_NativeImage_Destroy(&input);}
  if(context){
   if(program)glDeleteProgram(program);
   if(texture)glDeleteTextures(1,&texture);
   eglMakeCurrent(display,EGL_NO_SURFACE,EGL_NO_SURFACE,EGL_NO_CONTEXT);
   eglDestroyContext(display,context);
  }
  if(surface)eglDestroySurface(display,surface);
  if(window)OH_NativeWindow_DestroyNativeWindow(window);
  eglReleaseThread();
 }
};
std::mutex gate;
std::condition_variable event;
bool ending=false,started=false;
int pending=0;
off_t sceneOffset=-1;
int64_t mediaClock=-1;
bool deferScene=false;
uint64_t source=0;
std::thread worker;
void available(void*){
 std::lock_guard<std::mutex> lock(gate);
 if(pending<8)++pending;
 event.notify_all();
}
void shutdown(){
 if(!worker.joinable())return;
 {std::lock_guard<std::mutex> lock(gate);ending=true;event.notify_all();}
 worker.join();
}
void render(uint64_t surface,Profile profile,int fd,bool expand){
 Output out;
 if(!expand)out.frames.fd=fd;
 uint64_t id=0;
 if(out.setup(surface,profile,expand)){
  OH_OnFrameAvailableListener listener={nullptr,available};
  if(!OH_NativeImage_SetOnFrameAvailableListener(out.input,listener))OH_NativeImage_GetSurfaceId(out.input,&id);
 }
 std::unique_lock<std::mutex> lock(gate);
 source=id;started=true;event.notify_all();
 while(id){
  event.wait(lock,[]{return pending||ending||sceneOffset>=0;});
  if(ending)break;
  const off_t off=sceneOffset;
  const int64_t clock=mediaClock;
  const bool defer=deferScene;
  sceneOffset=-1;
  bool next=pending>0;
  if(next)--pending;
  lock.unlock();
  if(!expand && off>=0){
   out.frames.hint(off);
   if(!out.frames.cursor||!off||clock<0){
    Profile scene;
    if(scene.scene(fd,off))out.update(scene);
   }
  }
  // Never repaint the outgoing frame with a target scene's colour curve.
  if(next||(!defer))out.draw(next,clock);
  lock.lock();
 }
 close(fd);
}
napi_value start(napi_env env,napi_callback_info info){
 shutdown();
 bool expand=false;
 napi_value args[3],result;size_t n=3;int fd=-1;char sid[32]={};
 napi_get_cb_info(env,info,&n,args,nullptr,nullptr);
 std::string value;
 Profile profile;
 if(n==3 && napi_get_value_bool(env,args[2],&expand)==napi_ok && napi_get_value_int32(env,args[0],&fd)==napi_ok &&
    napi_get_value_string_utf8(env,args[1],sid,sizeof(sid),nullptr)==napi_ok && (expand||profile.probe(fd))){
  std::unique_lock<std::mutex> lock(gate);
  started=ending=false;pending=0;sceneOffset=-1;mediaClock=-1;
  worker=std::thread(render,strtoull(sid,nullptr,10),profile,dup(fd),expand);
  event.wait(lock,[]{return started;});
  if(source)value=std::to_string(source);
 }
 napi_create_string_utf8(env,value.c_str(),value.size(),&result);return result;
}
napi_value scene(napi_env env,napi_callback_info info){
 napi_value args[2],result;size_t n=2;int64_t at=0;bool defer=false;
 napi_get_cb_info(env,info,&n,args,nullptr,nullptr);
 if(n==2 && napi_get_value_bool(env,args[1],&defer)==napi_ok &&
    napi_get_value_int64(env,args[0],&at)==napi_ok){
  std::lock_guard<std::mutex> lock(gate);
  if(at<=-2)mediaClock=-at-2;
  else{sceneOffset=at;deferScene=defer;event.notify_all();}
 }
 napi_get_undefined(env,&result);return result;
}
napi_value stop(napi_env env,napi_callback_info){
 shutdown();napi_value v;napi_get_undefined(env,&v);return v;
}
// Thumbnails use the native P010 planes directly, before JPEG encoding.
float reshape(const Profile& p,float x,int channel){
 const float* c=p.curve[channel*8];
 for(int i=1;i<8 && x>c[3];++i)c=p.curve[channel*8+i];
 return std::clamp(c[0]+x*(c[1]+c[2]*x),0.f,1.f);
}
float linear(float x){
 float t=powf(std::clamp(x,0.f,1.f),32.f/2523);
 return powf(std::max(0.f,t-.8359375f)/(18.8515625f-18.6875f*t),16384.f/2610);
}
void multiply(const float* m,const float* a,float* out){
 for(int i=0;i<3;i++)out[i]=m[i*3]*a[0]+m[i*3+1]*a[1]+m[i*3+2]*a[2];
}
void pixel(const Profile& p,uint8_t* bytes,float* raw){
 for(int i=0;i<3;i++)raw[i]=reshape(p,raw[i],i)-p.offset[i];
 float lms[3],trimmed[3],wide[3],rgb[3];
 multiply(p.matrix,raw,lms);
 for(float& c:lms)c=linear(c);
 multiply(p.trim,lms,trimmed);
 static const float toWide[]={3.43661,-2.50645,.06984,-.79133,1.9836,-.19227,-.02595,-.09891,1.12486};
 static const float toUI[]={1.6605,-.5876,-.0729,-.1246,1.1329,-.0083,-.0182,-.1006,1.1188};
 multiply(toWide,trimmed,wide);multiply(toUI,wide,rgb);
 float scale=1.f/(.01f+std::max({0.f,rgb[0],rgb[1],rgb[2]}));
 for(int i=0;i<3;i++)bytes[i]=uint8_t(255*powf(std::clamp(rgb[i]*scale,0.f,1.f),1.f/2.2f));
}
struct PreviewWork {
 napi_async_work work=nullptr;
 napi_deferred promise=nullptr;
 napi_ref input=nullptr,output=nullptr;
 int fd=-1,format=0,w=0,h=0;
 int64_t off=0;
 void *buf=nullptr,*out=nullptr;
 size_t length=0;
 bool ok=false;
 void run(){
   Profile p;
   if(!((off>0&&p.scene(fd,off))||p.probe(fd)))return;
   bool ten=format==11||format==12;
   bool yuv=ten||format==8||format==9;
   int plane=w*h;
   ok=yuv?length>=plane*(ten?3:1.5):((format==3||format==4)&&length>=plane*4);
   auto src=static_cast<uint8_t*>(buf);
   auto sample=[&](int i){return ten?(reinterpret_cast<uint16_t*>(buf)[i]>>6)/1023.f:src[i]/255.f;};
   for(int j=0;ok&&j<h;++j)for(int i=0;i<w;++i){
    int n=j*w+i;
    float raw[3];
    if(yuv){
     const int uv=plane+(j/2)*w+(i&~1);
     int vu=format==12||format==8;
     raw[0]=sample(n);raw[1]=sample(uv+vu);raw[2]=sample(uv+1-vu);
    }else{
     int red=format==4?2:0;
     float r=sample(4*n+red),g=sample(4*n+1),b=sample(4*n+2-red);
     float y=.2126f*r+.7152f*g+.0722f*b;
     raw[0]=y;raw[1]=(b-y)/1.8556f+.5f;raw[2]=(r-y)/1.5748f+.5f;
    }
    auto dst=static_cast<uint8_t*>(out)+4*n;
    pixel(p,dst,raw);dst[3]=255;
   }
 }
 static void done(napi_env env,napi_status status,void* ptr){
  auto job=static_cast<PreviewWork*>(ptr);
  napi_value value;
  napi_get_boolean(env,status==napi_ok&&job->ok,&value);
  napi_resolve_deferred(env,job->promise,value);
  if(job->fd>=0)close(job->fd);
  if(job->input)napi_delete_reference(env,job->input);
  if(job->output)napi_delete_reference(env,job->output);
  if(job->work)napi_delete_async_work(env,job->work);
  delete job;
 }
};
napi_value preview(napi_env env,napi_callback_info info){
 napi_value args[7],result,name;size_t n=7;int fd=-1;size_t outLen=0;
 napi_get_cb_info(env,info,&n,args,nullptr,nullptr);
 if(n)napi_get_value_int32(env,args[0],&fd);
 if(n==1){
  Profile p;napi_get_boolean(env,fd>=0&&p.probe(fd),&result);return result;
 }
 auto j=new PreviewWork;
 napi_create_promise(env,&j->promise,&result);
 napi_create_string_utf8(env,"YingyuThumbnail",NAPI_AUTO_LENGTH,&name);
 if(n==7 && (j->fd=dup(fd))>=0 &&
    napi_get_value_int64(env,args[1],&j->off)==napi_ok &&
    napi_get_value_int32(env,args[3],&j->format)==napi_ok &&
    napi_get_value_int32(env,args[4],&j->w)==napi_ok && napi_get_value_int32(env,args[5],&j->h)==napi_ok &&
    j->w>0&&j->h>0&&j->w<=2048&&j->h<=2048&&!(j->w%2||j->h%2) &&
    napi_get_arraybuffer_info(env,args[6],&j->out,&outLen)==napi_ok && outLen==j->w*j->h*4 &&
    napi_get_arraybuffer_info(env,args[2],&j->buf,&j->length)==napi_ok && j->length<=4*1024*1024 &&
    napi_create_reference(env,args[2],1,&j->input)==napi_ok &&
    napi_create_reference(env,args[6],1,&j->output)==napi_ok &&
    napi_create_async_work(env,nullptr,name,[](napi_env,void* ptr){static_cast<PreviewWork*>(ptr)->run();},
      PreviewWork::done,j,&j->work)==napi_ok && napi_queue_async_work(env,j->work)==napi_ok)return result;
 PreviewWork::done(env,napi_generic_failure,j);
 return result;
}
// rmdir is atomic and never removes children.
napi_value removeEmpty(napi_env env,napi_callback_info info){
 napi_value arg,result;
 size_t count=1,n=0;
 char dir[4096];
 bool ok=napi_get_cb_info(env,info,&count,&arg,nullptr,nullptr)==napi_ok&&count==1&&
   napi_get_value_string_utf8(env,arg,nullptr,0,&n)==napi_ok&&n>1&&n<sizeof(dir)&&
   napi_get_value_string_utf8(env,arg,dir,sizeof(dir),nullptr)==napi_ok&&strlen(dir)==n&&dir[0]=='/'&&rmdir(dir)==0;
 napi_get_boolean(env,ok,&result);return result;
}
napi_value init(napi_env env,napi_value exports){
 napi_property_descriptor properties[]={{"start",nullptr,start,nullptr,nullptr,nullptr,napi_default,nullptr},
 {"removeEmpty",nullptr,removeEmpty,nullptr,nullptr,nullptr,napi_default,nullptr},
 {"preview",nullptr,preview,nullptr,nullptr,nullptr,napi_default,nullptr},
 {"isDV",nullptr,preview,nullptr,nullptr,nullptr,napi_default,nullptr},
 {"scene",nullptr,scene,nullptr,nullptr,nullptr,napi_default,nullptr},
 {"stop",nullptr,stop,nullptr,nullptr,nullptr,napi_default,nullptr}};
 napi_add_env_cleanup_hook(env,[](void*){shutdown();},nullptr);
 napi_define_properties(env,exports,6,properties);return exports;
}
napi_module module={1,0,nullptr,init,"dv",nullptr,{0}};
__attribute__((constructor)) void registerDV(){napi_module_register(&module);}
}
