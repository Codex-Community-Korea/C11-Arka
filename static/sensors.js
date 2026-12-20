import { Listener, practice, spokenGuide, unpack, vocabulary } from './speech.js'
import { cameraRail } from './cameras.js'
import { Vision, MotionInput, SoundGate, W, H } from './gestures.js'

const el = id => document.getElementById(id)
const panel = el('sense'), video = panel.querySelector('video'), hint = el('senseHint')
const buttons = document.querySelectorAll('.senseOpen')
const canvas = document.createElement('canvas')
canvas.width = W
canvas.height = H
const ctx = canvas.getContext('2d', { willReadFrequently: true })
const rail = cameraRail(canvas, el('shareCam'))
const devices = {}
// Store device choices only. Sharing and voice samples never persist.
const preferred = new Set(['cam','mic'].filter(name=>localStorage.getItem('mtEnable.'+name)==='yes'))
el('appSettings').hidden=!/SulgameApp\/1\.[5-9]/.test(navigator.userAgent)
let playing=false, generation=0
function saveChoice(name,on){
  if(on) preferred.add(name)
  else preferred.delete(name)
  localStorage.setItem('mtEnable.'+name,on?'yes':'no')
}
async function connect(){
  const token=++generation
  for(const name of ['cam','mic']){
    if(generation!==token || document.hidden)return
    if(preferred.has(name)&&!devices[name])await toggleDevice(name)
  }
  if(generation===token && playing && !panel.open && [...preferred].some(name=>!devices[name])){
    el('reaction').textContent='실감 모드 권한을 확인해 주세요'
    if(!document.querySelector('dialog[open]'))panel.showModal()
  }
}
function join(){
  playing=true
  connect()
}
const names = { cam: '카메라', mic: '마이크' }
const labels = { left:'왼손', right:'오른손', bunny:'바니바니', carrot:'당근당근', clap:'박수', voice:'외침', rise:'일어서기' }
let feedbackGame, moves, gradeUntil = 0, reactionUntil = 0, cheerUntil = 0, lastFrame = -1
for (const word of practice) el('sampleWord').add(new Option(word,word))
function status() {
  for (const name of Object.keys(names)) {
    const device = devices[name]
    el(name).textContent = names[name] + (device?.active ? ' 끄기' : device ? ' 요청 취소' : ' 켜기')
    el(name).setAttribute('aria-pressed', !!device?.active)
  }
  panel.querySelector('.primary').disabled=Object.values(devices).some(d=>!d.active)
  el('tune').hidden = !devices.mic?.active
  el('micTip').textContent = devices.mic?.active
    ? (devices.mic.stt || 'Whisper 준비 중 · 32 MB') + ' · 이어폰 권장'
    : '기기를 고정하고 손을 내려 주세요. 이어폰을 권장해요.'
  el('resetPose').disabled = !devices.cam?.active
  for (const button of buttons) {
    button.classList.toggle('live', !!(devices.cam?.active || devices.mic?.active))
    button.title = Object.keys(devices).map(k => names[k]).join(' · ') || '실감 모드'
    if(button.closest('#nav'))button.textContent=preferred.size?'실감 모드 ✓':'실감 모드'
  }
}
function off(name) {
  const device = devices[name]
  if (!device) return
  delete devices[name]
  device.stream?.getTracks().forEach(track => track.stop())
  if (device.node) {
    device.node.port.onmessage = null
    device.node.disconnect()
  }
  device.ac?.close().catch(() => {})
  if (name === 'cam') {
    rail.halt()
    video.srcObject = null
    video.hidden = true
    ctx.clearRect(0, 0, W, H)
    lastFrame = -1
  } else {
    device.listener?.close()
    device.abort?.abort()
    el('sampleVoice').textContent='내 발음 등록'
    cheerUntil = 0
    el('loud').value = 0
    el('play').classList.remove('cheer')
  }
  hint.hidden = true
  gradeUntil = reactionUntil = 0
  moves = null
  status()
}
function feedback(text, duration = 650) {
  el('reaction').textContent = text
  reactionUntil = performance.now() + duration
}
async function toggleDevice(name) {
  el('senseError').textContent = ''
  if (devices[name]) return off(name)
  const camera = name === 'cam'
  const device = devices[name] = {}
  status()
  try {
    if (!camera) {
      device.ac = new AudioContext()
      await device.ac.resume()
      if (devices[name] !== device) return
    }
    const stream = await navigator.mediaDevices.getUserMedia(camera
      ? { video: { facingMode:'user', width:320, height:200, frameRate:{ideal:24} } }
      : { audio: { echoCancellation:true, autoGainControl:true, noiseSuppression:false } })
    if (devices[name] !== device) return stream.getTracks().forEach(track => track.stop())
    device.stream = stream
    stream.getTracks()[0].onended = () => {
      if (devices[name] === device) off(name)
    }
    if (camera) {
      video.srcObject = stream
      await video.play()
      if (devices[name] !== device) return
      video.hidden = false
      device.vision = new Vision()
    } else {
      const { ac } = device
      await ac.audioWorklet.addModule(import.meta.resolve('./level-worklet.js'))
      if (devices[name] !== device) return
      const gate = new SoundGate()
      const listener = device.listener = new Listener()
      listener.enableSTT(ac.sampleRate,label=>{
        if(devices.mic===device){device.stt=label;status()}
      })
      device.abort = new AbortController()
      el('sampleVoice').disabled = true
      fetch('/static/voice-bank.json'+new URL(import.meta.url).search,{signal:device.abort.signal})
        .then(r=>r.json()).then(data=>{
          if(devices.mic!==device)return
          listener.bank=unpack(data)
          el('sampleVoice').disabled=false
          feedback('구호를 말해 보세요',1250)
        }).catch(()=>{
          if(devices.mic===device)el('senseError').textContent='발음 자료를 못 받았어요. 박수·터치로 참여해 주세요.'
        })
      device.queue = []
      const node = device.node = new AudioWorkletNode(ac, 'sulgame-levels')
      node.port.onmessage = ({ data: [rms, sharp, time, samples] }) => {
        if (devices.mic !== device || ac.currentTime - time > .35) return
        const signal = gate.sample(rms, sharp, time * 1000)
        device.level = rms
        if (rms > .001) device.sinceSound = performance.now()
        if(samples && time>=device.since) listener.push(samples,rms,time)
        if (signal) {
          if (device.queue.length >= 3) device.queue.shift()
          device.queue.push({ signal, time })
          if (signal === 'voice') cheerUntil = performance.now() + 360
        }
      }
      ac.createMediaStreamSource(stream).connect(node).connect(ac.destination)
    }
    if(document.hidden){off(name);return}
    device.sinceSound = performance.now()
    device.active = true
    status()
  } catch (error) {
    if (devices[name] !== device) return
    off(name)
    const why=error.name==='NotAllowedError'?'권한이 차단됐어요. 앱 또는 사이트 설정에서 허용한 뒤 다시 켜 주세요.'
      :error.name==='NotReadableError'?'다른 앱에서 사용 중일 수 있어요. 사용 중인 앱을 닫고 다시 시도하세요.'
      :error.name==='NotFoundError'?'연결된 장치를 찾지 못했어요.':'장치를 시작하지 못했어요. 터치로 계속할 수 있어요.'
    el('senseError').textContent = names[name]+' · '+why
  }
}
function stop() {
  playing=false
  generation++
  rail.clear()
  el('shareCam').checked = false
  off('cam')
  off('mic')
  panel.close()
}
for (const button of buttons) button.onclick = () => {
  el('senseError').textContent = ''
  panel.showModal()
  connect()
}
for (const name of Object.keys(names)) el(name).onclick = () => {
  generation++
  if(devices[name])saveChoice(name,false)
  toggleDevice(name)
}
panel.querySelector('.close').onclick = () => panel.close()
panel.querySelector('.primary').onclick = () => {
  for(const name of Object.keys(names))saveChoice(name,!!devices[name]?.active)
  status()
  panel.close()
}
panel.querySelector('.senseActions .secondary').onclick = () => {
  for(const name of Object.keys(names))saveChoice(name,false)
  stop()
  status()
}
status()
el('resetPose').onclick = () => { devices.cam.vision = new Vision() }
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    // Android overlays the OS permission sheet. Keep pending requests alive.
    for(const name of Object.keys(devices))if(devices[name].active)off(name)
  } else if(playing||panel.open)connect()
})
window.addEventListener('pagehide', stop)
el('sampleVoice').onclick=()=>{
  const mic=devices.mic
  if(!mic?.listener?.bank)return
  mic.enroll=mic.enroll?null:el('sampleWord').value
  mic.listener.reset()
  el('sampleVoice').textContent=mic.enroll?'등록 취소':'내 발음 등록'
  feedback(mic.enroll?mic.enroll+' 한 번 말해요':'등록 취소',2500)
}
panel.onclose = () => {
  if(devices.mic)devices.mic.enroll=null
  el('sampleVoice').textContent='내 발음 등록'
  for (const name of Object.keys(devices)) if (!devices[name].active) off(name)
}
function guide(s, cam, mic) {
  switch (s.game) {
    case 0: return '빨간 박자에 박수'
    case 2: return cam && mic ? '일어서거나 외치기' : cam ? '일어서기' : '소리 내어 외치기'
    case 4: return cam && s.g.stage !== 'floor' ? '한 손씩 화면 양옆으로' : ''
    case 5: return cam ? '옆에 손가락 펴기 · 3모 주의' : ''
    case 7: return !cam ? '' : s.g.step === 4 ? '상대 쪽 두 번 · 또는 이름 터치' : '바니는 내 쪽 두 번 · 당근은 ㄴ ㄱ'
    case 8: return '박수 횟수만큼 · 숫자는 터치'
    default: return ''
  }
}
function poll(t, s, id, now, room, send) {
  const { cam, mic } = devices
  if (!cam?.active && !mic?.active) {
    rail.update(t, s, id, false, room, send, false)
    if (panel.open) el('reaction').textContent = cam || mic ? '권한 요청 중' : '터치 모드'
    return
  }
  const currentGame = panel.open ? 'preview' : s?.game
  if (currentGame !== feedbackGame) {
    feedbackGame = currentGame
    reactionUntil = gradeUntil = 0
  }
  let frame = {}
  if (cam?.active && video.readyState >= 2 && video.currentTime !== lastFrame) {
    lastFrame = video.currentTime
    ctx.setTransform(-1, 0, 0, 1, W, 0)
    try {
      ctx.drawImage(video, 0, 0, W, H)
      frame = cam.vision.scan(ctx.getImageData(0, 0, W, H).data, t)
    } catch {
      off('cam')
      el('senseError').textContent = '카메라 연결이 끊겼어요. 터치로 계속할 수 있어요.'
      return
    }
  }
  rail.update(t, s, id, !!cam?.active, room, send, Object.keys(frame).length > 0)
  let audio, spoken
  const quiet = mic?.active && t-mic.sinceSound>2500
  if (mic?.active) {
    // A slow renderer can stall for multiple audio blocks. Keep onsets only
    // within the visible prompt, never replay them on the following turn.
    const listening=panel.open || (s?.phase==='play' && s.prompts[id]?.length)
    const seq = panel.open ? 'test' : listening ? s.seq : null
    const listener=mic.listener
    if (mic.seq !== seq) {
      listener.focus(seq, !listening?[]:vocabulary(panel.open?null:s,id),panel.open?-1:s?.game)
      mic.seq = seq
      mic.since = mic.ac.currentTime
    }
    if(listener.result)listener.result.elapsed ??= now - (s?.start ?? 0)
    const result=listener.read(mic.ac.currentTime,s?.deadline-now)
    if(result){
      mic.spokenAt=result.elapsed
      if(panel.open&&mic.enroll){
        listener.custom.set(mic.enroll,result.rows)
        feedback(mic.enroll+' 등록 완료',1400)
        mic.enroll=null
        el('sampleVoice').textContent='내 발음 등록'
      }else if(result.answer){
        spoken=result.answer.key
        feedback('🎙 '+result.answer.word,900)
      }else feedback('다시 말해 주세요',480)
    }
    while (mic.queue.length) {
      const { signal, time } = mic.queue.shift()
      if (time >= mic.since && mic.ac.currentTime - time <= .35) {
        if(signal==='clap' && listener.bank && (s?.game===0||s?.game===8)){
          listener.clap=time
          continue
        }
        if(signal==='voice' && listener.bank && !panel.open)continue
        audio = signal
        break
      }
    }
    if(listener.clap!=null && mic.ac.currentTime-listener.clap>.064){
      if(mic.ac.currentTime-listener.clap<=.35 && listener.rows.length-listener.quiet<=4 && !spoken)audio='clap'
      listener.clap=null
    }
    if (quiet && panel.open && t>=reactionUntil) feedback('무음 · 마이크 확인',400)
    if (panel.open) el('loud').value = Math.min(1, (mic.level || 0) * 6)
    el('play').classList.toggle('cheer', t < cheerUntil)
  }
  const event = audio || (frame.squeeze && s?.game===7 ? 'bunny' : frame.clap ? 'clap' : frame.rise ? 'rise' : frame.edge && frame.pose)
  // Camera hints must not replace a spoken option or leak into word games.
  const preview = panel.open && t >= reactionUntil
  const relevant = !panel.open && (
    (event==='clap' && [0,8].includes(s?.game)) ||
    (event==='rise' && s?.game===2) ||
    (['left','right'].includes(event) && s?.game===4) ||
    (['bunny','carrot'].includes(event) && s?.game===7))
  if (!spoken && event && (preview || relevant) && t >= gradeUntil) feedback(labels[event])
  else if (!spoken && frame.fingers && (preview || (!panel.open && s?.game===5)) && t >= gradeUntil)
    feedback(frame.fingers + '모', 260)
  else if (t >= reactionUntil && panel.open)
    el('reaction').textContent = cam?.vision?.frames < 14 ? '잠시 멈춰 주세요' : '동작을 시험해 보세요'
  if (panel.open || !s || s.phase !== 'play' || !s.prompts[id]?.length) {
    hint.hidden = !s || panel.open || s.game !== 0 || t >= gradeUntil
    moves = null
    return
  }
  moves ??= new MotionInput()
  const message = mic?.listener?.bank ? spokenGuide(s.game,s.g) : quiet && [0,2,8].includes(s.game)
    ? (cam?.active ? '무음 · ' + guide(s,true,false) : '무음 · 버튼으로 입력')
    : guide(s, cam?.active, mic?.active)
  hint.hidden = !message
  const elapsed = now - s.start
  const validSpeech = spoken && mic.spokenAt >= (s.game===5||s.game===7?s.g.open:0) && now<=s.deadline
  const key = validSpeech ? spoken : moves.update(s, id, elapsed, s.deadline - now, t, frame, audio, mic?.active && !quiet)
  if (s.game === 7 && cam?.active && frame.squeeze && moves.squeezes) {
    const target = s.g.step === 4 ? s.prompts[id][Math.floor(moves.aim*s.prompts[id].length)]?.[1] : '나'
    feedback((target || '지목') + ' · ' + Math.min(moves.squeezes,2) + '/2', 450)
  } else if (s.game === 7 && s.g.step === 4 && frame.aim !== undefined && !moves.squeezes) {
    const choices = s.prompts[id]
    feedback('지목 → ' + choices[Math.floor(frame.aim*choices.length)][1], 170)
  }
  if(spoken && !validSpeech)feedback('박자를 기다려요')
  if (key === 'hit') {
    const diff = Math.abs(elapsed - (s.g.hits[0] + 1) * s.g.beat)
    const width = s.g.window * (s.players.find(p => p.id === id)?.calm ? 1.4 : 1)
    feedback(diff < s.g.beat * .13 ? 'PERFECT' : diff <= width ? 'GOOD' : 'MISS', 320)
    gradeUntil = reactionUntil
  }
  const text = s.game === 8 && moves.count ? '박수 ' + moves.count + '번'
    : t < reactionUntil ? el('reaction').textContent : message
  if (hint.textContent !== text) hint.textContent = text
  return key
}
export const sensors = { poll, stop, join, receive:rail.receive }
