// Closed vocabulary. A 16 ms slice becomes a normalized cepstrum, never a network message.
const N=256, D=12
const wave=Float32Array.from({length:N},(_,i)=>.54-.46*Math.cos(2*Math.PI*i/(N-1)))
const cos=wave.map((_,i)=>Math.cos(2*Math.PI*i/N)), sin=wave.map((_,i)=>Math.sin(2*Math.PI*i/N))
const bands=Array.from({length:26},(_,i)=>Math.round(700*(Math.pow(10, (i+1)/27)-1)*N/16000))
const basis=Array.from({length:D},(_,i)=>Float32Array.from({length:24},(_,j)=>Math.cos(Math.PI*(i+1)*(j+.5)/24)))
export function feature(samples){
  const x=new Float32Array(N), y=new Float32Array(N)
  // Average before downsampling; the AudioContext can be 44.1 or 48 kHz.
  let prev=0
  for(let i=0,j=0;i<N;i++){
    const end=Math.floor((i+1)*samples.length/N)
    let a=0,start=j
    while(j<end) a+=samples[j++]
    a=end>start?a/(end-start):samples[start]
    x[i]=(a-.96*prev)*wave[i]; prev=a
  }
  for(let i=1,j=0;i<N;i++){
    let b=N>>1
    while(j&b){j^=b;b>>=1}
    j^=b
    if(i<j){const t=x[i];x[i]=x[j];x[j]=t}
  }
  for(let h=1;h<N;h*=2)for(let j=0;j<N;j+=2*h)for(let k=0;k<h;k++){
    const a=j+k,b=a+h,w=k*N/(2*h)
    const r=x[b]*cos[w]-y[b]*sin[w],s=x[b]*sin[w]+y[b]*cos[w]
    x[b]=x[a]-r;y[b]=y[a]-s;x[a]+=r;y[a]+=s
  }
  const log=new Float32Array(24)
  for(let j=0;j<24;j++){
    let power=0
    for(let i=bands[j]+1;i<bands[j+2];i++){
      const weight=i<=bands[j+1]?(i-bands[j])/(bands[j+1]-bands[j]):(bands[j+2]-i)/(bands[j+2]-bands[j+1])
      power+=weight*(x[i]*x[i]+y[i]*y[i])
    }
    log[j]=Math.log(1e-10+power/(bands[j+2]-bands[j]))
  }
  const row=new Float32Array(D)
  let norm=0
  for(let i=0;i<D;i++){
    for(let j=0;j<24;j++)row[i]+=basis[i][j]*log[j]
    row[i]*=i===0?.45:i===1?.8:1
    norm+=row[i]**2
  }
  norm=Math.sqrt(norm)||1
  return row.map(v=>v/norm)
}

// Dynamic time warping tolerates different syllable lengths but penalizes missing syllables.
export function distance(a,b){
  const n=a.length,m=b.length
  if(n<5||m<5||n>m*2.25||m>n*2.7)return Infinity
  const cost=new Float32Array(m+1).fill(Infinity)
  cost[0]=0
  for(let i=1;i<=n;i++){
    let diag=cost[0]
    cost[0]=Infinity
    for(let j=1;j<=m;j++){
      let dot=0
      for(let k=0;k<D;k++)dot+=a[i-1][k]*b[j-1][k]
      const last=cost[j]
      cost[j]=Math.min(diag+2*(1-dot),Math.min(last,cost[j-1])+1.08-dot)
      diag=last
    }
  }
  return cost[m]/(m+n)+.09*Math.abs(Math.log(n/m))
}
export function unpack(data){
  const bank=new Map()
  for(const [key,items] of Object.entries(data)){
    bank.set(key,items.map(item=>{
      const q=Int8Array.from(atob(item),s=>s.charCodeAt(0))
      return Array.from({length:q.length/D},(_,i)=>Float32Array.from(q.subarray(i*D,(i+1)*D),v=>v/127))
    }))
  }
  return bank
}
export const practice=['딸기','바니바니','당근당근','한모','두모','세모','네모','다섯모']
export function vocabulary(s,id){
  if(!s)return practice.map(w=>[w,w])
  const opts=s.prompts[id]||[], g=s.g
  if(s.phase!=='play'||!opts.length)return []
  switch(s.game){
    case 0:return [['hit','딸기']]
    case 1:return opts.map(([k],i)=>[k,(i+1)+'번'])
    case 2:return [['call',String(g.number)]]
    case 3:case 5:case 6:return opts
    case 4:
      if(g.stage==='place')return opts.map(([k])=>[k,k==='left'?'왼손':'오른손'])
      if(g.stage==='floor')return opts
      return [['hand',(g.count+1)+'층']]
    case 7:
      if(g.step===2)return [['bunny','바니바니'],['carrot','당근당근']]
      return opts.length===1?[[opts[0][0],'바니바니']]:opts.map(([k],i)=>[k,(i+1)+'번'])
    case 8:return [['0',String(g.count)]]
    case 9:return opts.map(([k,label])=>[k,label.replaceAll(' · ',' ')])
    default:return []
  }
}
function rank(rows,choices,bank,custom){
  if(rows.length<6||!choices.length)return
  const results=[]
  const score=word=>{
    const personal=custom.get(word)
    let best=personal?distance(rows,personal)*.83:Infinity
    const refs=word.includes(' ')?[word.split(' ').flatMap(w=>bank.get(w)?.[0]||[])]:bank.get(word)||[]
    for(const ref of refs)best=Math.min(best,distance(rows,ref))
    // Prefer a shorter count unless another numeral has audible evidence.
    // Without this penalty the end of 일 can stretch into a spurious 이.
    return best+.095*(word.split(' ').length-1)
  }
  for(const [key,word] of choices)results.push({key,word,cost:score(word)})
  results.sort((a,b)=>a.cost-b.cost)
  const pick=results[0]
  if(pick.cost>.61||results[1]?.cost-pick.cost<.018)return {ranked:results}
  // With one legal action, still compare against competing spoken words.
  if(choices.length===1){
    const num=parseInt(pick.word)
    const rivals=Number.isFinite(num)?[1,2,3,4,5,num-1,num+1].map(String):practice
    if(rivals.some(w=>w!==pick.word&&score(w)<pick.cost-.015))return
  }
  return {ranked:results,answer:pick}
}
export function match(rows,choices,bank,custom=new Map()){
  return rank(rows,choices,bank,custom)?.answer
}

// Whisper is constrained to the displayed choices, so even a poor recording
// can yield a plausible word. Require acoustic support for a substitution.
export function resolveSpeech(r,data){
  const [best,second]=r.ranked
  const candidate=r.ranked.find(item=>item.word===data.word)
  if(!candidate || !Number.isFinite(data.cost) || data.cost>=3)return r.answer
  const gap=second ? second.cost-best.cost : Infinity
  if(r.answer && (best.cost<=.33 || (best.cost<=.48 && gap>=.07)))return r.answer
  if(candidate.cost<=.61 && candidate.cost-best.cost<=.035)return candidate
  // Conflicting weak evidence: invite another attempt instead of guessing.
  return undefined
}

// Only utterances wholly inside the current prompt can produce an answer.
export class Listener {
  custom=new Map()
  floor=.002
  serial=0
  enableSTT(rate,notify){
    this.rate=rate
    const fallback=()=>{
      this.close()
      notify('기본 발음 인식')
    }
    try{
      const worker=this.worker=new Worker(new URL('./stt-worker.js'+new URL(import.meta.url).search,import.meta.url))
      worker.onerror=e=>{e.preventDefault();fallback()}
      worker.onmessage=({data})=>{
        if(worker!==this.worker)return
        if(data.ready===false)return fallback()
        if(data.ready){
          this.ready=true
          notify('Whisper 준비 완료')
          return
        }
        if(data.id!==this.busy)return
        this.busy=null
        const r=this.result
        if(!r||r.id!==data.id)return
        r.pending=false
        r.answer=resolveSpeech(r,data)
      }
    }catch{fallback()}
  }
  close(){
    this.worker?.terminate()
    this.worker=null
    this.ready=false
    if(this.result)this.result.pending=false
  }
  read(time,remaining){
    const r=this.result
    if(!r)return
    const age=time-r.time
    if(r.pending && remaining>75 && age<(this.game===5 ? .16 : .48))return
    this.result=null
    if(age<(r.id ? .75 : .35))return r
  }
  reset(){
    this.blocks=[]
    this.rows=[]
    this.levels=[]
    this.quiet=0
    this.peak=0
    this.result=null
    this.clap=null
  }
  focus(token,choices,game){
    if(token===this.token)return
    this.token=token
    this.choices=choices
    this.game=game
    this.reset()
  }
  push(samples,rms,time){
    if(!this.choices?.length||!this.bank)return
    const gate=Math.max(.008,this.floor*3,this.peak*.065)
    if(rms<gate&&!this.rows.length){
      this.floor+=.06*(rms-this.floor)
      return
    }
    this.peak=Math.max(rms,this.peak)
    if(this.ready && [3,5,6].includes(this.game))this.blocks.push(samples)
    this.rows.push(feature(samples))
    this.levels.push(rms)
    this.quiet=rms<gate?this.quiet+1:0
    const pause=this.game===0?3:this.game===9?17:this.game===5||this.game===7?5:8
    if(this.rows.length>165){this.reset();return}
    if(this.quiet<pause)return
    const n=this.rows.length-this.quiet
    const rows=this.rows.slice(0,n)
    const ok=this.levels.filter(v=>v>=Math.max(.009,this.peak*.095)).length>=6
    const blocks=this.blocks
    // A short clap can end between render frames. Preserve it only within
    // this prompt; focus() still clears all pending inputs on a turn change.
    const clap=n<=4?this.clap:null
    this.reset()
    this.clap=clap
    if(!ok)return
    const r=this.result={rows,time,...rank(rows,this.choices,this.bank,this.custom)}
    if(!r.ranked || !this.ready || this.busy || blocks.length!==n+pause)return
    const pcm=new Float32Array(Math.round(blocks.length*blocks[0].length*16000/this.rate))
    let i=0
    for(const block of blocks)for(let j=0;j<block.length;j++){
      pcm[Math.floor(i++*16000/this.rate)]+=block[j]*16000/this.rate
    }
    r.id=this.busy=++this.serial
    r.pending=true
    this.worker.postMessage({id:r.id,pcm,words:this.choices.map(([,word])=>word)},[pcm.buffer])
  }
}
export function spokenGuide(game,g){
  return [
    '박자에 딸기! 또는 박수','왼쪽 보기부터 일 번, 이 번…','숫자를 외치거나 일어서기',
    '보기 단어를 말해요',g.stage==='place'?'왼손 · 오른손':g.stage==='floor'?'원하는 층을 말해요':'이번 층을 외쳐요',
    '4박에 한모~다섯모',g.stage==='line'?'원하는 호선을 말해요':'역 이름을 말해요',
    g.step===4?'한 명이면 바니바니 · 여럿이면 보기 번호':'바니바니 또는 당근당근',
    '숫자를 말하거나 박수','숫자를 이어 말한 뒤 잠깐 쉬세요',
  ][game]
}
