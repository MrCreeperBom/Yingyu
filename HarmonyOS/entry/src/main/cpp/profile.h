#pragma once
#include <vector>
#include <cstring>
#include <cstdint>
#include <cmath>
#include <unistd.h>

// Profile 5, uncompressed polynomial reshaping. Reject other RPU layouts.
struct Bits {
    std::vector<unsigned char> bytes;
    size_t pos=0;
    bool valid=true;
    unsigned take(int n) {
        if(n<0 || n>32 || pos+n>bytes.size()*8){ valid=false; return 0; }
        unsigned v=0;
        while(n--){v=(v<<1)|((bytes[pos/8]>>(7-pos%8))&1); ++pos;}
        return v;
    }
    unsigned ue(){
        int n=0;
        while(!take(1)) if(++n>20){valid=false;return 0;}
        return (1u<<n)-1+take(n);
    }
    float coeff(int d){
        int a=ue();
        return (a%2?(a+1)/2:-a/2)+std::ldexp(float(take(d)),-d);
    }
};

struct Profile {
    float curve[24][4]={},matrix[9]={},offset[3]={},trim[9]={};
    bool parse(const unsigned char* p,size_t n){
        Bits b;
        for(size_t i=0;i<n;i++){
            if(i>=2 && !p[i-1] && !p[i-2] && p[i]==3)continue;
            b.bytes.push_back(p[i]);
        }
        if(b.take(6)!=2 || b.take(11)!=18 || b.take(4)!=0)return false;
        b.take(4);
        if(!b.take(1))return false;
        b.take(1);
        if(b.take(2))return false;
        int d=b.ue();
        if(d>30 || !(b.take(3)&1) || b.ue()!=2)return false;
        b.ue();b.ue();
        if(b.take(6)!=1 || b.take(2)!=2)return false;
        b.ue();b.ue();b.ue();
        int pieces[3];
        for(int j=0;j<3;++j){
            int count=pieces[j]=b.ue()+1;
            if(count>8)return false;
            int x=b.take(10);
            for(int i=0;i<count;++i){
                x+=b.take(10);
                curve[j*8+i][3]=x/1023.f;
            }
            if(x>1023 || x<=0)return false;
            curve[j*8+count-1][3]=1.f;
        }
        b.ue();b.ue();
        for(int j=0;j<3;++j)for(int i=0;i<pieces[j];++i){
            if(b.ue())return false;
            int degree=b.ue()+1;
            if(degree>2 || (degree==1&&b.take(1)))return false;
            for(int k=0;k<=degree;k++)curve[j*8+i][k]=b.coeff(d);
        }
        b.ue();b.ue();b.ue();
        for(float& a:matrix)a=int16_t(b.take(16))/8192.f;
        for(float& a:offset)a=b.take(32)/268435456.f;
        for(float& a:trim)a=int16_t(b.take(16))/16384.f;
        return b.valid && matrix[0]==1 && matrix[3]==1 && matrix[6]==1;
    }
    bool probe(int fd){
        std::vector<unsigned char> buf(65536);
        ssize_t n=pread(fd,buf.data(),buf.size(),0);
        bool dv=false;
        for(ssize_t i=4;i+9<n;++i){
            if(memcmp(buf.data()+i,"dvcC",4)&&memcmp(buf.data()+i,"dvvC",4))continue;
            int config=i+4;
            if(buf[config]==0x41 && buf[config+1]==0xed && buf[config+2]>=0x80)config+=3;
            if(buf[config]==1 && (buf[config+2]>>1)==5){dv=true;break;}
        }
        if(!dv)return false;
        return scene(fd,0);
    }
    bool scene(int fd,off_t off){
        thread_local std::vector<unsigned char> buf(256*1024);
        // Read in chunks, including a short overlap for split NAL headers.
        for(ssize_t start=0;start<2048*1024;start+=buf.size()-16){
            ssize_t n=pread(fd,buf.data(),buf.size(),off+start);
            if(n<=0)break;
            const unsigned char* cur=buf.data()+4;
            const unsigned char* end=buf.data()+n;
            while(cur+3<end){
                auto p=static_cast<const unsigned char*>(memchr(cur,124,end-cur-2));
                if(!p)break;
                cur=p+1;
                if(p[1]!=1 || p[2]!=25 || p[-4] || p[-3])continue;
                int len=p[-2]*256+p[-1];
                if(len<=12)continue;
                if(end-p>=len){
                    if(parse(p+3,len-3))return true;
                }else{
                    std::vector<unsigned char> tail(len);
                    if(pread(fd,tail.data(),len,off+start+(p-buf.data()))==len && parse(tail.data()+3,len-3))return true;
                }
            }
            if(n<ssize_t(buf.size()))break;
        }
        return false;
    }
};
