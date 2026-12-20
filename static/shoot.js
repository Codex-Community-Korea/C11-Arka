import { Vision, SoundGate, W, H } from './gestures.js'
import { outline } from './cameras.js'

const $ = id => document.getElementById(id)
const video = document.querySelector('video')
const key = location.hash.slice(1)
const headers = {'X-Take':key}
const steps = [
  ['rest','손을 내리고 카메라 보기'],
  ['clap','딸기! 외치며 박수 한 번'],
  ['left','아파트! 왼손 올리기'],
  ['right','오른손도 올리기'],
  ['bunny','나에게 양손 오므리기 두 번!'],
  ['send','상대를 향해 두 번 더!'],
  ['carrot','당근당근! 양팔 ㄴ ㄱ 교대로'],
  ['voice','눈치게임! “하나!” 외치기'],
  ['clap','짝! 짝! 박수 두 번'],
  ['fingers','두부! 한 손으로 브이'],
  ['rest','걸렸다! 웃으며 리액션']
]
const duration=3800
const canvas=document.createElement('canvas')
canvas.width=W
canvas.height=H
const ctx=canvas.getContext('2d',{willReadFrequently:true})
let heard,grips,monitor,stream,recorder,ac,vision,frame,started,signal,step,points,claps,hit,lock
function message(title,info,action,fn) {
  $('stage').hidden=true
  document.querySelector('h1').textContent=title
  $('info').textContent=info
  $('privacy').hidden=fn!==prepare
  $('go').hidden=!action
  $('go').textContent=action
  $('go').disabled=false
  $('go').onclick=fn
}
function release(){
  clearInterval(monitor)
  cancelAnimationFrame(frame)
  stream?.getTracks().forEach(t=>t.stop())
  stream=null
  video.srcObject=null
  ac?.close().catch(()=>{})
  ac=null
  lock?.release().catch(()=>{})
  lock=null
}
function cancel(){
  if(recorder?.state==='recording'){
    recorder.onstop=null
    recorder.stop()
  }
  recorder=null
  release()
  message('다시 한 판?','녹화본은 전송하지 않았어요.','미리보기',prepare)
}
$('exit').onclick=cancel
document.addEventListener('visibilitychange',()=>{if(document.hidden && stream)cancel()})
async function prepare(){
  $('go').disabled=true
  try {
    if(!window.MediaRecorder)throw Error()
    ac=new AudioContext()
    await ac.resume()
    stream=await navigator.mediaDevices.getUserMedia({
      video:{facingMode:'user',width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30}},
      audio:{autoGainControl:true,noiseSuppression:false,echoCancellation:false}
    })
    video.srcObject=stream
    await video.play()
    const gate=new SoundGate()
    const analyser=ac.createAnalyser()
    analyser.fftSize=2048
    ac.createMediaStreamSource(stream).connect(analyser)
    const samples=new Float32Array(analyser.fftSize)
    let good=0
    const previewAt=performance.now()
    $('start').disabled=true
    $('start').textContent='마이크 확인 · “하나!”라고 말해 주세요'
    $('level').value=0
    monitor=setInterval(()=>{
      if(!stream || stream!==video.srcObject || ac?.state==='closed'){clearInterval(monitor);return}
      analyser.getFloatTimeDomainData(samples)
      let rms=0,diff=0
      for(let i=1;i<samples.length;i++){rms+=samples[i]**2;diff+=(samples[i]-samples[i-1])**2}
      const volume=Math.sqrt(rms/samples.length)
      $('level').value=Math.min(1,volume*15)
      if(volume>.006){
        if(recorder?.state==='recording') heard++
        else if(++good===3) {
          $('start').disabled=false
          $('start').textContent='동의하고 녹화 시작'
          $('flag').textContent='마이크 확인 완료'
        }
      }
      if($('start').disabled && performance.now()-previewAt>4800)
        $('flag').textContent='무음 · 통화 종료 후 마이크 권한과 음소거를 확인하세요'
      const pulse=gate.sample(volume,Math.sqrt(diff/(rms+1e-8)),performance.now())
      if(pulse)signal=pulse
    },17)
    $('stage').hidden=false
    $('start').hidden=false
    $('tip').hidden=true
    $('score').textContent=''
    $('progress').style.transform='scaleX(0)'
    $('flag').textContent='미리보기 · 가로 촬영'
    outline(document.querySelector('svg'),'rest')
  } catch {
    release()
    message('카메라와 마이크가 필요해요','Chrome이나 Safari에서 열고 두 권한을 허용한 뒤 다시 시도해 주세요.','다시 시도',prepare)
  }
}
async function upload(blob){
  message('저장하고 있어요','완료 문구가 나올 때까지 이 창을 열어 두세요.')
  try{
    const res=await fetch('/shoot',{method:'POST',headers:{...headers,'Content-Type':blob.type},body:blob})
    if(!res.ok || (await res.json()).bytes!==blob.size)throw Error()
    message('촬영 완료!', '비공개 서버에 저장했어요. 이 창을 닫고 대화에 “촬영 완료”라고 알려 주세요.')
  }catch{
    message('저장을 확인하지 못했어요','이 창을 닫지 말고 인터넷 연결을 확인해 주세요.','다시 전송',()=>upload(blob))
  }
}
function render(){
  const now=performance.now(), elapsed=now-started
  const n=Math.floor(elapsed/duration)
  if(n>=steps.length){
    recorder.stop()
    release()
    return
  }
  const [pose,text]=steps[n]
  if(step!==n){
    step=n;hit=false;claps=0;grips=0;signal=null
    $('score').textContent=''
    $('tip').textContent=text
    $('flag').textContent='● 녹화 중  '+(n+1)+' / '+steps.length
    outline(document.querySelector('svg'),pose)
  }
  if(pose==='carrot')outline(document.querySelector('svg'),Math.floor(elapsed/600)%2?'carrot':'flip')
  ctx.setTransform(-1,0,0,1,W,0)
  ctx.drawImage(video,0,0,W,H)
  const obs=vision.scan(ctx.getImageData(0,0,W,H).data,now)
  if(signal==='clap'||obs.clap){
    if(now-(vision.lastClap||0)>205){claps++;vision.lastClap=now}
  }
  if(obs.squeeze)grips++
  if(!hit && (pose===obs.pose || (['bunny','send'].includes(pose)&&grips>=2) || (pose==='clap' && claps>=(n===8?2:1)) ||
      (pose==='voice'&&signal==='voice') || (pose==='fingers'&&obs.fingers===2))){
    hit=true
    $('score').textContent='성공! +'+(++points)
  }
  signal=null
  $('progress').style.transform='scaleX('+((elapsed%duration)/duration)+')'
  frame=requestAnimationFrame(render)
}
$('start').onclick=()=>{
  if(innerWidth<innerHeight){$('flag').textContent='가로로 돌려 주세요';return}
  try {
    const mimeType=['video/webm;codecs=vp8,opus','video/mp4','video/webm'].find(t=>MediaRecorder.isTypeSupported(t))
    const chunks=[]
    recorder=new MediaRecorder(stream,{...(mimeType?{mimeType}:{}),videoBitsPerSecond:4500000})
    recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
    recorder.onerror=cancel
    heard=0
    recorder.onstop=()=>{
      if(heard<5) return message('소리가 녹음되지 않았어요','무음 영상은 전송하지 않았어요. 마이크 설정을 바꾼 뒤 다시 시도해 주세요.','다시 시도',prepare)
      upload(new Blob(chunks,{type:chunks[0]?.type||mimeType}))
    }
    recorder.start(1000)
    $('start').hidden=true
    $('tip').hidden=false
    vision=new Vision()
    step=-1;points=0
    started=performance.now()
    navigator.wakeLock?.request('screen').then(l=>{if(stream)lock=l;else l.release()}).catch(()=>{})
    render()
  }catch{cancel()}
}
fetch('/shoot',{method:'POST',headers:{...headers,'X-Preview':'1'}}).then(res=>{
  if(!res.ok)throw Error()
  $('go').disabled=false
  $('go').textContent='카메라 미리보기'
  $('go').onclick=prepare
}).catch(()=>message('링크를 확인해 주세요','이미 촬영했거나 유효 시간이 지난 링크예요.'))
