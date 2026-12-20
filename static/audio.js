import { chants, lineAnswerAt } from './data.js'
let ac, master
export const soundReady = () => !!ac
let muted = localStorage.mtSound === 'off'
export function unlock() {
  if (!window.AudioContext) return
  if (!ac) {
    ac = new AudioContext()
    master = ac.createGain()
    const limiter = ac.createDynamicsCompressor()
    limiter.threshold.value = -12
    limiter.ratio.value = 4
    limiter.attack.value = 0.004
    limiter.release.value = 0.17
    master.connect(limiter).connect(ac.destination)
    if (!muted) prepareTitle()
    cacheVoices()
    callIndex = fetch('/static/calls.json' + version)
      .then((r) => r.json())
      .catch(() => null)
    coreCalls = loadClip('sounds/calls')
    replies = loadClip('sounds/replies')
    cacheRoom()
    master.gain.value = muted ? 0 : 0.32
  }
  if (ac.state === 'suspended') ac.resume().catch(() => {})
}
export function toggle() {
  unlock()
  muted = !muted
  localStorage.mtSound = muted ? 'off' : 'on'
  if (master) master.gain.setTargetAtTime(muted ? 0 : 0.32, ac.currentTime, 0.01)
  if (muted) silenceCalls()
  if (!muted) fx('glass')
}
export const isMuted = () => muted
function tone(f, d = 0.2, a = 0.25, delay = 0, wave = 'sine', end = f) {
  const t = ac.currentTime + delay,
    g = ac.createGain(),
    o = ac.createOscillator()
  o.type = wave
  o.frequency.setValueAtTime(f, t)
  o.frequency.exponentialRampToValueAtTime(end, t + d)
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(a, t + 0.008)
  g.gain.exponentialRampToValueAtTime(0.0001, t + d)
  o.connect(g).connect(master)
  o.start(t)
  o.stop(t + d + 0.01)
}
function noise(d, f, a, delay = 0) {
  const len = Math.floor(ac.sampleRate * d),
    b = ac.createBuffer(1, len, ac.sampleRate),
    v = b.getChannelData(0)
  for (let i = 0; i < len; i++) v[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 4
  const o = ac.createBufferSource(),
    filter = ac.createBiquadFilter(),
    gain = ac.createGain()
  o.buffer = b
  filter.type = 'bandpass'
  filter.frequency.value = f
  gain.gain.value = a
  o.connect(filter).connect(gain).connect(master)
  o.start(ac.currentTime + delay)
}
const recordings = new Map()
const live = new Set()
let ambience,
  roomGain,
  roomTarget = 0
const version = new URL(import.meta.url).search
function loadClip(path, priority = 'low') {
  return fetch('/static/' + path + '.mp3' + version, { priority })
    .then((r) => {
      if (!r.ok) throw Error('sound')
      return r.arrayBuffer()
    })
    .then((data) => ac.decodeAudioData(data))
    .catch(() => null)
}
function cacheRoom() {
  for (const name of ['room', 'laugh', 'chuckle', 'pour', 'clink'])
    loadClip('sounds/' + name).then((buffer) => {
      if (buffer) recordings.set(name, buffer)
    })
}
function sample(name, level, pan = 0, delay = 0, rate = 1) {
  const buffer = recordings.get(name)
  if (!buffer || muted) return false
  const source = ac.createBufferSource(),
    gain = ac.createGain(),
    position = ac.createStereoPanner()
  source.buffer = buffer
  source.playbackRate.value = rate
  gain.gain.value = level
  position.pan.value = pan
  source.connect(gain).connect(position).connect(master)
  live.add(source)
  source.onended = () => {
    live.delete(source)
    source.disconnect()
    gain.disconnect()
    position.disconnect()
  }
  source.start(ac.currentTime + delay)
  return true
}
export function roomSound(inside, quiet, level) {
  if (!ac) return
  if (!inside) {
    if (ambience) {
      ambience.stop()
      ambience.disconnect()
      roomGain.disconnect()
      ambience = null
    }
    for (const node of live) node.stop()
    live.clear()
    return
  }
  if (!ambience && recordings.has('room')) {
    roomGain = ac.createGain()
    roomGain.gain.value = roomTarget = 0
    ambience = ac.createBufferSource()
    ambience.buffer = recordings.get('room')
    ambience.loop = true
    ambience.connect(roomGain).connect(master)
    ambience.start()
  }
  const target = quiet ? 0.048 : ([0.16, 0.2, 0.24][level] ?? 0.2)
  if (ambience && roomTarget !== target) {
    roomTarget = target
    roomGain.gain.setTargetAtTime(target, ac.currentTime, quiet ? 0.05 : 0.32)
  }
}
export function speechEnvelope() {
  if (!voice || !playing) return 0
  const time = ac.currentTime - playing.at + playing.offset
  const samples = playing.samples
  const i = Math.floor(voice.buffer.sampleRate * time)
  let power = 0
  for (let j = i; j < i + 1024; j += 8) power += (samples[j] || 0) ** 2
  return Math.min(1, Math.sqrt(power / 128) * 5.9)
}
export function fx(type, pan = 0, chant = false) {
  if (!ac || muted) return
  switch (type) {
    case 'door':
      noise(0.25, 580, 0.9)
      tone(175, 0.33, 0.24, 0.08, 'triangle', 57)
      noise(1, 410, 0.32, 0.13)
      tone(90, 0.4, 0.55, 0.96, 'sine', 31)
      break
    case 'intro':
      noise(0.09, 1240, 0.44)
      tone(260, 0.16, 0.14, 0.05, 'triangle', 440)
      break
    case 'glass':
      if (sample('pour', 0.36, -0.4)) {
        sample('clink', 0.85, 0.28, 0.57)
        sample('clink', 0.42, -0.48, 0.74, 1.09)
        break
      }

    case 'end':
      if (type === 'end') sample('laugh', 0.62, 0.22, 0.18)
      ;[1120, 1670, 2840, 3340].forEach((v, i) => tone(v, 0.85, 0.19 / (1 + i), i * 0.012))
      tone(1380, 0.72, 0.14, 0.14)
      break
    case 'good':
      tone(660)
      tone(880, 0.28, 0.26, 0.095)
      break
    case 'wrong':
      tone(184, 0.38, 0.43, 0, 'triangle', 68)
      break
    case 'clap':
      tone(142, 0.085, 0.15, 0, 'sine', 71)
      for (const t of [0, 0.018, 0.035]) noise(0.14, 1150, 0.9, t)
      break
    case 'beat':
      tone(440, 0.13, 0.36)
      noise(0.08, 3500, 0.42)
      break
    case 'point':
      noise(0.25, 2800, 0.4)
      tone(310, 0.21, 0.32, 0, 'sine', 870)
      break
    case 'streak':
      for (let i = 0; i < 3; i++) tone([659, 831, 988][i], 0.135, 0.14, 0.052 * i)
      break
    case 'shot':
      tone(187, 0.38, 0.36, 0, 'triangle', 68)
      if (!chant)
        sample(Math.random() < 0.5 ? 'laugh' : 'chuckle', 0.61, -pan * 0.72, 0.37, 0.95 + Math.random() * 0.1)
      sample('clink', chant ? 0.27 : 0.62, pan, 1.48, 0.88)
      noise(0.13, 310, 0.61, 1.49)
      break
    default:
      tone(620, 0.09, 0.18)
  }
}
// Last Train, 104 BPM. The audio clock keeps the loop running across slow frames.
let titleBuffer,
  titleSource,
  titleGain,
  titleLoading = false,
  retryMusic = 0
function prepareTitle() {
  if (titleLoading || titleBuffer || ac.currentTime < retryMusic) return
  titleLoading = true
  loadClip('sounds/last-train', 'auto').then((buffer) => {
    titleLoading = false
    titleBuffer = buffer
    if (!buffer) retryMusic = ac.currentTime + 12
  })
}
export function music(enabled) {
  if (!ac) return
  if (!enabled || muted || document.hidden) {
    if (titleSource) {
      titleGain.gain.setTargetAtTime(0, ac.currentTime, 0.075)
      titleSource.stop(ac.currentTime + 0.42)
      titleSource = null
    }
    return
  }
  if (!titleBuffer) return prepareTitle()
  if (titleSource) return
  const source = (titleSource = ac.createBufferSource())
  const gain = (titleGain = ac.createGain())
  source.buffer = titleBuffer
  source.loop = true
  source.loopEnd = Math.min(titleBuffer.duration, (64 * 60) / 104)
  gain.gain.value = 0
  gain.gain.setTargetAtTime(0.8, ac.currentTime, 0.1)
  source.connect(gain).connect(master)
  source.onended = () => {
    source.disconnect()
    gain.disconnect()
  }
  source.start()
}

const voices = new Map()
let voice = null,
  playing = null
function cacheVoices() {
  chants.forEach((_, i) => voices.set(i, loadClip('chants/' + i)))
  for (let i = 1; i <= 9; i++) voices.set(i + '호선', loadClip('chants/line' + i))
}
export function stopChant() {
  playing = null
  if (voice) {
    voice.stop()
    voice.disconnect()
    voice = null
  }
}
// Align delayed network/audio loads to the host's current point in the chant.
export async function playChant(game, offset, line) {
  stopChant()
  if (!ac) return
  const token = (playing = { at: ac.currentTime, offset: offset / 1000 })
  const [intro, reply] = await Promise.all([voices.get(game), game === 6 ? voices.get(line) : null])
  if (playing !== token || !intro) return
  let buffer = intro
  if (reply) {
    // Keep the line call on the audio clock even if a frame stalls.
    const start = Math.round((ac.sampleRate * lineAnswerAt) / 1000)
    buffer = ac.createBuffer(intro.numberOfChannels, start + reply.length, ac.sampleRate)
    for (let i = 0; i < buffer.numberOfChannels; i++) {
      buffer.copyToChannel(intro.getChannelData(i), i)
      buffer.copyToChannel(reply.getChannelData(i), i, start)
    }
  }
  const from = Math.max(0, offset / 1000 + ac.currentTime - token.at)
  if (from >= buffer.duration) return
  token.samples = buffer.getChannelData(0).slice()
  voice = ac.createBufferSource()
  voice.buffer = buffer
  const gain = ac.createGain()
  gain.gain.value = 1.76
  voice.connect(gain).connect(master)
  voice.start(0, from)
}

// One shared clip bank for short calls. Keep at most one quiz bank decoded.
let callIndex,
  coreCalls,
  replies,
  heard = 0,
  quizCalls,
  bank,
  round = -1,
  lastCall = 0,
  generation = 0
const speaking = new Set()
function silenceCalls() {
  generation++
  for (const clip of speaking) clip.node.stop()
  speaking.clear()
}
export function stopCalls() {
  silenceCalls()
  round = -1
  lastCall = 0
  heard = 0
  quizCalls = bank = null
}
export function syncCalls(s, id, now) {
  if (!ac || !s.calls || s.phase === 'end') return
  if (round !== s.round) {
    silenceCalls()
    round = s.round
    const pack = s.game === 3 ? 'words' : s.game === 6 ? 'stations' : null
    if (pack !== bank) {
      bank = pack
      quizCalls = pack ? loadClip('sounds/' + pack) : null
    }
  }
  const reply = s.phase === 'result' && s.event?.reply
  const fresh = reply && s.event.num !== heard
  if (!fresh && (!s.calls.length || s.calls.at(-1).num <= lastCall)) return
  const local = s.players.findIndex((p) => p.id === id)
  if (fresh) heard = s.event.num
  for (const call of fresh ? [...s.calls, reply] : s.calls) {
    if (call !== reply) {
      if (call.num <= lastCall) continue
      lastCall = call.num
    }
    if (muted || now - call.at > 450) continue
    const seat = s.players.findIndex((p) => p.bot && p.id === call.id)
    if (seat < 0) continue
    const pan = (((seat - local + s.players.length) % s.players.length) / (s.players.length - 1) - 0.5) * 1.36
    playCall(
      call,
      call === reply ? -1 : s.game,
      s.players[seat].role,
      pan,
      ac.currentTime + (call.at - now) / 1000,
      generation,
    )
  }
}
async function playCall(call, game, role, pan, when, token) {
  const pack = game === -1 ? 'replies' : bank || 'calls'
  const [index, buffer] = await Promise.all([callIndex, game === -1 ? replies : quizCalls || coreCalls])
  if (!buffer || !index || token !== generation || muted || ac.currentTime - when > 0.45) return
  const pitch = [1.04, 0.99, 0.95, 1.01, 1.06, 0.97][role]
  const rate =
    game === -1 ? 1 : [0, 5, 7].includes(game) ? Math.max(1, Math.min(1.12, 460 / call.beat)) : pitch
  when = Math.max(when, ac.currentTime)
  for (const key of call.keys) {
    const region = index[pack]?.[key]
    if (!Array.isArray(region)) continue
    const [offset, length] = region
    const node = ac.createBufferSource(),
      level = ac.createGain(),
      stereo = ac.createStereoPanner()
    node.buffer = buffer
    // Compress only when the current call would actually spill into the next beat.
    const speed = game === 0 ? Math.max(rate, length / (call.beat / 1000)) : rate
    node.playbackRate.value = speed
    level.gain.value = game === 7 && key.endsWith('carrot') ? 0.84 : 1.45
    stereo.pan.value = pan
    node.connect(level).connect(stereo).connect(master)
    // Retain only the speaking interval for the lip envelope.
    const samples = new Float32Array(Math.ceil(length * buffer.sampleRate))
    buffer.copyFromChannel(samples, 0, Math.floor(offset * buffer.sampleRate))
    const clip = { node, when, samples, rate: speed, id: call.id, end: when + length / speed }
    speaking.add(clip)
    node.onended = () => {
      speaking.delete(clip)
      node.disconnect()
      level.disconnect()
      stereo.disconnect()
    }
    node.start(when, offset)
    node.stop(clip.end)
    when = clip.end + 0.018
  }
}
export function callEnvelope(id) {
  for (const c of speaking) {
    if (c.id !== id || ac.currentTime < c.when || ac.currentTime >= c.end) continue
    const buf = c.node.buffer,
      x = c.samples
    const start = Math.floor(buf.sampleRate * (ac.currentTime - c.when) * c.rate)
    let power = 0
    for (let i = start; i < start + 768; i += 8) power += (x[i] || 0) ** 2
    return Math.min(1, Math.sqrt(power / 96) * 5)
  }
  return 0
}
