#include "whisper.h"
#include <vector>
#include <string>
#include <algorithm>
#include <cmath>
#include <cstring>
static whisper_context *ctx;
using Seq=std::vector<whisper_token>;
struct Options { std::vector<Seq> words; float deficit=0; int len=0; };
static void restrict_words(whisper_context* c,whisper_state*,const whisper_token_data* given,int n,float* logits,void* opaque){
 auto &list=*static_cast<Options*>(opaque);
 int size=whisper_n_vocab(c),end=whisper_token_eot(c);
 float top=*std::max_element(logits,logits+size);
 std::vector<float> next(size,-INFINITY);
 for(auto &w:list.words){
   if(n>(int)w.size())continue;
   int i=0;
   while(i<n&&given[i].id==w[i])i++;
   if(i<n)continue;
   int id=n==(int)w.size()?end:w[n];
   next[id]=logits[id];
 }
 float best=*std::max_element(next.begin(),next.end());
 if(!std::isfinite(best))next[end]=0;
 else if(next[end]!=best){list.deficit+=top-best;list.len++;}
 std::copy(next.begin(),next.end(),logits);
}
extern "C" int open_model(void* data,int size){
 auto p=whisper_context_default_params();
 p.use_gpu=false;
 ctx=whisper_init_from_buffer_with_params(data,size,p);
 return ctx!=nullptr;
}
extern "C" const char *hear(const float* data,int n,char* alternatives,int width){
 static std::string text;
 if(!ctx||n<1600||n>48000)return "";
 Options list;
 for(char* w=strtok(alternatives,"|");w;w=strtok(nullptr,"|")){
  Seq ids(64);
  int count=whisper_tokenize(ctx,(std::string(" ")+w).c_str(),ids.data(),ids.size());
  if(count>0){ids.resize(count);list.words.push_back(ids);}
 }
 auto p=whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
 p.n_threads=1;p.greedy.best_of=1;p.language="ko";
 p.single_segment=true;p.no_context=true;p.no_timestamps=true;
 p.print_progress=false;p.print_realtime=false;p.print_timestamps=false;
 p.temperature_inc=0;p.max_tokens=20;p.audio_ctx=width;
 if(!list.words.empty()){p.logits_filter_callback=restrict_words;p.logits_filter_callback_user_data=&list;}
 if(whisper_full(ctx,p,data,n)!=0)return "";
 text.clear();
 for(int i=0;i<whisper_full_n_segments(ctx);i++)text+=whisper_full_get_segment_text(ctx,i);
 text+="|"+std::to_string(list.deficit/std::max(1,list.len));
 return text.c_str();
}
