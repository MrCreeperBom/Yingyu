#pragma once
// Matroska block timestamps, including reordered HEVC pictures. Keep only
// a short window of reshaping parameters; never read the video payload in full.
struct DvFrames {
 struct Item { int64_t ms; Profile profile; };
 std::vector<Item> items;
 off_t clusterStart=-1,cursor=0,limit=0,lastHint=-1;
 int64_t base=0,latest=-1,applied=-1;
 int fd=-1,logs=0;
 bool haveTime=false;
 static bool vint(const uint8_t* p,int n,int& len,uint64_t& v,bool id=false){
  if(n<=0||!*p)return false;
  int mask=128;len=1;
  while(!(mask&p[0])){mask>>=1;++len;}
  if(len>n)return false;
  v=id?p[0]:p[0]&(mask-1);
  for(int j=1;j<len;++j)v=(v<<8)|p[j];
  return true;
 }
 void hint(off_t at){
  if(at<=0||at==lastHint)return;
  lastHint=at;
  if(at==clusterStart&&haveTime)return;
  reset(at);
 }
 void reset(off_t at){
  cursor=at;limit=0;items.clear();latest=applied=-1;haveTime=false;
 }
 bool step(){
  uint8_t p[32];
  int n=pread(fd,p,sizeof(p),cursor),k,h;
  uint64_t key,len;
  if(!vint(p,n,k,key,true)||!vint(p+k,n-k,h,len)||len>(1ull<<34))return false;
  int prefix=k+h;
  off_t data=cursor+prefix;
  cursor=data+len;
  if(key==0x1f43b675){clusterStart=data-prefix;limit=cursor;cursor=data;haveTime=false;return true;}
  if(!limit||cursor>limit)return false;
  if(key==0xe7&&len<=8&&prefix+len<=size_t(n)){
   base=0;for(int j=0;j<int(len);j++)base=base*256+p[prefix+j];
   haveTime=true;
  }
  if(!haveTime||key!=0xa3||len<20)return true;
  int trackBytes;uint64_t track;
  if(!vint(p+prefix,n-prefix,trackBytes,track)||prefix+trackBytes+3>n)return true;
  const auto* tc=p+prefix+trackBytes;
  if(tc[2]&6)return true;
  const int64_t ms=base+int16_t((tc[0]<<8)|tc[1]);
  uint8_t tail[2048];
  int size=int(std::min<uint64_t>(len,sizeof(tail)));
  if(pread(fd,tail,size,cursor-size)!=size)return false;
  for(int j=size-13;j>=4;--j){
   if(tail[j]!=124||tail[j+1]!=1||tail[j+2]!=25||tail[j-4]||tail[j-3])continue;
   int count=tail[j-2]*256+tail[j-1];
   if(count<=12||count>size-j)continue;
   Profile profile{};
   if(profile.parse(tail+j+3,count-3)){
    items.push_back({ms,profile});latest=std::max(ms,latest);
    if(items.size()>128)items.erase(items.begin(),items.begin()+48);
    break;
   }
  }
  return true;
 }
 const Profile* lookup(int64_t stamp,int64_t clock){
  if(lastHint<0||clock<0)return nullptr;
  int64_t ms=stamp/1000;
  if(std::abs(ms-clock)>1000)ms=stamp/1000000;
  if(std::abs(ms-clock)>1000)ms=clock;
  if(latest>=0&&ms<latest-1100)reset(lastHint);
  if(!cursor)return nullptr;
  for(int i=0;i<2400&&latest<ms+180;i++){
   if(!step()){cursor=0;limit=0;break;}
  }
  const Item* best=nullptr;
  for(auto& x:items)if(x.ms<=ms+2&&(!best||x.ms>best->ms))best=&x;
  if(logs++%120==0||applied<0&&logs<4)OH_LOG_Print(LOG_APP,LOG_INFO,0,"YingyuDV","clock=%{public}lld pts=%{public}lld profile=%{public}lld",(long long)clock,(long long)ms,(long long)(best?best->ms:-1));
  if(!best||best->ms==applied||ms-best->ms>600)return nullptr;
  applied=best->ms;
  return &best->profile;
 }
};
