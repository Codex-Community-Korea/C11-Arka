import { sensors } from './sensors.js'
import {
  chants,
  lineAnswerAt,
  roles,
  items,
  names,
  rules,
  levels,
  shuffle,
  hands,
  tofuOptions,
} from './data.js'
import { Engine } from './engine.js'
import {
  roomSound,
  speechEnvelope,
  syncCalls,
  stopCalls,
  playChant,
  stopChant,
  fx,
  music,
  unlock,
  soundReady,
  toggle,
  isMuted,
} from './audio.js'
import { makeScene } from './scene.js'

const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)]
const el = (id) => $('#' + id)
const esc = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const avatar = (r) =>
  '<i class="avatar" style="--bg:' +
  roles[r][4] +
  '44;--pos:' +
  (r % 3) * 50 +
  '% ' +
  (r > 2 ? 100 : 0) +
  '%"></i>'
const btn = (action, text, cls = 'secondary', value = '', extra = '') =>
  '<button class="' +
  cls +
  '" data-do="' +
  action +
  '" data-v="' +
  esc(value) +
  '" ' +
  extra +
  '>' +
  text +
  '</button>'
const dialog = el('dialog')
const menu = (title, body, cls = '') => {
  dialog.className = cls
  dialog.innerHTML =
    '<div class="top"><h2 id="heading">' +
    title +
    '</h2>' +
    btn('back', '×', 'close', '', 'aria-label="닫기"') +
    '</div>' +
    body +
    '<div class="warn" role="alert"></div>'
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
}
const tabs = (list, active, act) =>
  '<div class="tabs">' +
  list.map((v, i) => btn(act, v, i === active ? 'selected' : '', i)).join('') +
  '</div>'
const fmt = (n) => Math.ceil(n)
const state = { level: 1, role: 0, count: 3, name: localStorage.mtName || '나', tab: 0, code: '' }
let engine = null,
  socket = null,
  myId = 'me',
  room = null,
  s = null,
  view = null,
  wide = false,
  phase = 'lobby'
let invitationQR = null
let seated = false
let loadingSince = 0
if (/SulgameApp\/|; wv\)/.test(navigator.userAgent)) el('apk').hidden = true
let finishAt = 0,
  lastFrame = 0,
  toastUntil = 0,
  received = 0,
  lastEvent = 0,
  lastBeat = '',
  sentAt = 0,
  rtt = 180,
  ping = 0
let lastRender = '',
  hudAt = 0,
  lastHud = '',
  saved = false,
  heldUntil = 0,
  who = null,
  formToken = 0
const me = () => s?.players.find((p) => p.id === myId)
const isHost = () => room?.host === myId
const gameIcons = ['🍓', '☠️', '👀', 'ㄱ', '🏢', '◻', '🚇', '🐰', '👏', '🍦']
function show(id, visible) {
  el(id).hidden = !visible
}
function tip(t) {
  if (dialog.open) {
    $('.warn').textContent = t
    return
  }
  el('toast').textContent = t
  show('toast', true)
  toastUntil = performance.now() + 2300
}
function volume() {
  for (const b of $$('.sound')) {
    b.innerHTML =
      '<svg viewBox="0 0 24 24"><path d="M3 9h4l5-4v14l-5-4H3z"/><path d="' +
      (isMuted() ? 'M16 9l6 6M16 15l6-6' : 'M16 8q4 4 0 8M19 5q7 7 0 14') +
      '"/></svg>'
    if (!soundReady() && !isMuted()) {
      b.innerHTML =
        '<svg viewBox="0 0 24 24"><path d="M9 17V5l12-3v15M9 9l12-3"/><ellipse cx="6" cy="18" rx="3" ry="2.5"/><ellipse cx="18" cy="17" rx="3" ry="2.5"/></svg>'
    }
    b.title = !soundReady() && !isMuted() ? '시작 음악 재생' : isMuted() ? '소리 켜기' : '음소거'
    b.setAttribute('aria-label', b.title)
  }
}
volume()
const left = [17.85, 42.65, 67.4]
el('doors').innerHTML = levels
  .map(
    (l, i) =>
      '<button class="door" data-do="door" data-v="' +
      i +
      '" aria-label="' +
      l +
      '" style="--left:' +
      left[i] +
      '%;--bx:' +
      left[i] / 0.8427 +
      '%;--tint:' +
      ['#ffc453', '#72ffac', '#79dcff'][i] +
      '"><span class="leaf"><span class="plate"><b>' +
      l +
      '</b><small>' +
      ['EASY', 'NORMAL', 'HARD'][i] +
      '</small></span></span></button>',
  )
  .join('')
el('lobby').append($('#hall h1').cloneNode(true))
const tools = document.createElement('div')
tools.id = 'playTools'
tools.append(el('senseHint'), el('pocket'))
el('controls').prepend(tools)
function enter(i) {
  if (phase !== 'lobby') return
  phase = 'door'
  state.level = i
  fx('door')
  el('hall').style.transformOrigin = left[i] + 7.8 + '% 57%'
  $$('.door')[i].classList.add('open')
  el('hall').classList.add('enter')
  show('nav', false)
  finishAt = performance.now() + (matchMedia('(prefers-reduced-motion: reduce)').matches ? 60 : 1430)
}
function setup() {
  phase = 'setup'
  show('lobby', false)
  show('inside', true)
  const faces = roles
    .map(([name], i) => btn('role', avatar(i) + name, state.role === i ? 'selected' : '', i))
    .join('')
  const level = levels[state.level]
  const extra =
    state.tab === 2
      ? '<label for="code">방 코드</label><input id="code" autocomplete="off" maxlength="4" value="' +
        esc(state.code) +
        '" placeholder="영문과 숫자 4자리" style="text-transform:uppercase">'
      : '<div class="row"><label for="nick">닉네임</label><label for="count">함께할 봇</label></div>'
  const min = state.tab === 0 ? 1 : 0
  state.count = Math.max(min, Math.min(state.tab === 0 ? 5 : 4, state.count))
  const count =
    '<select id="count">' +
    Array.from(
      { length: 5 },
      (_, i) =>
        '<option value="' +
        (i + min) +
        '" ' +
        (state.count === i + min ? 'selected' : '') +
        '>' +
        (i + min) +
        '명</option>',
    ).join('') +
    '</select>'
  const nick =
    '<input id="nick" maxlength="10" aria-label="닉네임" autocomplete="off" value="' +
    esc(state.name) +
    '" placeholder="닉네임">'
  menu(
    level + '방 <span class="gold">' + ['· 쉬움', '· 보통', '· 어려움'][state.level] + '</span>',
    tabs(['혼자 하기', '방 만들기', '방 입장'], state.tab, 'tab') +
      (state.tab === 2
        ? '<label for="nick">닉네임</label>' +
          nick +
          extra +
          '<p class="note">방장의 난이도로 입장해요. · 19세 이상 · 실제 음주를 조장하지 않습니다.</p>'
        : extra + '<div class="row">' + nick + count + '</div>') +
      '<span class="lbl">캐릭터 선택</span><div class="faces">' +
      faces +
      '</div><div class="detail"></div>' +
      btn('start', ['자리에 앉기', '방 만들기', '방 입장하기'][state.tab], 'primary'),
    'setup',
  )
  describe()
}
function describe() {
  const r = roles[state.role]
  $('.detail').innerHTML = '<b>체력 ' + r[1] + ' &nbsp;·&nbsp; 잔당 취기 +' + r[2] + '</b><p>' + r[3] + '</p>'
  $$('.faces button').forEach((b, i) => b.classList.toggle('selected', i === state.role))
}
function back() {
  const type = dialog.className
  if (type === 'end') return home()
  if (type === 'setup' || type === 'room') return home()
  dialog.close()
}
function home(reason) {
  sensors.stop()
  stopCalls()
  stopChant()
  formToken++
  dialog.close()
  phase = 'lobby'
  show('preparing', false)
  engine = null
  s = null
  view?.reset()
  const sock = socket
  socket = null
  if (sock) {
    if (sock.readyState === 1) sock.send(JSON.stringify({ type: 'leave' }))
    sock.close()
  }
  room = null
  invitationQR = null
  myId = 'me'
  heldUntil = 0
  finishAt = 0
  show('nav', true)
  show('inside', false)
  show('lobby', true)
  show('play', false)
  show('toast', false)
  el('hall').classList.remove('enter')
  $('.open')?.classList.remove('open')
  if (reason) tip(reason)
}
async function ranking(tab = 0) {
  const token = ++formToken
  menu(
    '명예의 전당',
    tabs(['솔로', '멀티'], tab, 'ranking') + '<div class="list" id="records">기록을 불러오는 중…</div>',
  )
  try {
    const rows = await (await fetch('/api/leaderboard?mode=' + (tab ? 'multi' : 'solo'))).json()
    if (token !== formToken || !el('records')) return
    el('records').innerHTML =
      rows
        .map(
          (p, i) =>
            '<div class="rankrow">' +
            (i + 1) +
            avatar(p.role) +
            esc(p.name) +
            '<small>' +
            p.rounds +
            '판</small><strong>' +
            p.score +
            ' P</strong></div>',
        )
        .join('') || '<p>아직 기록이 없어요. 첫 순위에 도전하세요!</p>'
  } catch {
    tip('랭킹을 불러올 수 없어요.')
  }
}
function help() {
  menu(
    '게임 방법',
    '<p>원하는 난이도의 문을 열고 캐릭터를 고르세요. 혼자 봇과 겨루거나 방 코드를 친구에게 공유할 수 있어요.</p><br><p>제안자 오른쪽부터 반시계로 진행해요. 벌칙에 걸리면 다음 게임을 고릅니다. 선택 시간은 15초, 같은 게임을 두 번 연속 고르면 노잼샷! 봇은 아직 안 나온 게임부터 골라요. 새 게임은 1배속으로 시작하고 차례가 넘어갈수록 빨라져요.</p><br><p>생존 +10P · 지목 성공 +5P · 상대 KO +30P · 벌칙 −5P. 취기 100 또는 체력 0이면 뻗어요. 사람이 한 명이라도 뻗으면 모두 즉시 정산해요. 봇만 뻗으면 한 명이 남을 때까지 계속해요. 점수 순위와 오늘의 별명을 확인하세요.</p><div class="list">' +
      names
        .map(
          (n, i) =>
            '<article><div><b>' + gameIcons[i] + ' ' + n + '</b><p>' + rules[i] + '</p></div></article>',
        )
        .join('') +
      '</div><p>모든 벌칙은 게임 속에서만 진행됩니다. 실제 음주는 필요 없어요.</p><br><small>웃음소리 · <a style="color:inherit" href="https://freesound.org/people/Ch0cchi/sounds/15294/" target="_blank" rel="noopener">Ch0cchi, SMALL GROUP LAUGHTER.wav</a> · <a style="color:inherit" href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noopener">CC BY 3.0</a> · 발췌 및 음량 조절</small>',
  )
}
function send(m) {
  if (socket?.readyState === 1) socket.send(JSON.stringify(m))
}
// A peer, rather than the relay, produced this snapshot. Never trust HTML or CSS values.
function validFrame(d) {
  if (!Array.isArray(d?.players) || d.players.length > 6 || !d.players.some((p) => p?.id === myId))
    return false
  if (
    !Number.isInteger(d.round) ||
    !Number.isInteger(d.seq) ||
    !Number.isFinite(d.tempo) ||
    !Number.isInteger(d.game)
  )
    return false
  if (
    !d.event ||
    !d.prompts ||
    !d.g ||
    !Array.isArray(d.warning) ||
    !['choose', 'play', 'pause', 'result', 'end'].includes(d.phase)
  )
    return false
  if (
    !d.players.every(
      (p) =>
        p &&
        Number.isInteger(p.role) &&
        roles[p.role] &&
        [p.hp, p.drunk, p.score, p.calm].every(Number.isFinite) &&
        typeof p.name === 'string' &&
        Array.isArray(p.bag) &&
        p.bag.length <= 3 &&
        p.bag.every((i) => Number.isInteger(i) && items[i]),
    )
  )
    return false
  if (
    d.phase === 'end' &&
    d.players.some(
      (p) => !p.left && (typeof p.award?.title !== 'string' || typeof p.award.reason !== 'string'),
    )
  )
    return false
  if (
    d.calls &&
    (!Array.isArray(d.calls) ||
      d.calls.length > 8 ||
      d.calls.some(
        (c) =>
          !Number.isInteger(c?.num) ||
          !Number.isFinite(c.at) ||
          !Array.isArray(c.keys) ||
          c.keys.length > 3 ||
          c.keys.some((k) => typeof k !== 'string') ||
          ([0, 5, 7].includes(d.game) && !(Number.isFinite(c.beat) && c.beat > 0)),
      ))
  )
    return false
  const options = d.prompts[myId] || []
  if (
    !Array.isArray(options) ||
    options.length > 10 ||
    !options.every((o) => Array.isArray(o) && o.length === 2 && o.every((x) => typeof x === 'string'))
  )
    return false
  if (d.g.stack && (!Array.isArray(d.g.stack) || d.g.stack.some((id) => !d.players.some((p) => p.id === id))))
    return false
  if (
    d.phase === 'play' &&
    d.game === 0 &&
    (![4, 8].includes(d.g.slots) ||
      !Array.isArray(d.g.pattern) ||
      !Array.isArray(d.g.hits) ||
      !Number.isFinite(d.g.beat))
  )
    return false
  return !d.g.used || Array.isArray(d.g.used)
}
function connect() {
  const ws = (socket = new WebSocket(
    (location.protocol === 'https:' ? 'wss' : 'ws') + '://' + location.host + '/ws',
  ))
  const type = state.tab === 1 ? 'create' : 'join'
  if (type === 'create' && state.name === '나') state.name = '방장'
  if (type === 'join' && state.name === '나') state.name = '친구' + Math.floor(100 + Math.random() * 900)
  $('button[data-do=start]').disabled = true
  ws.onopen = () => {
    if (ws === socket)
      send({ type, profile: { name: state.name, role: state.role }, code: state.code, level: state.level })
  }
  ws.onclose = () => {
    if (ws === socket && s?.phase !== 'end') home('연결이 끊겼어요. 다시 입장해 주세요.')
  }
  ws.onmessage = (ev) => {
    if (ws !== socket || s?.phase === 'end') return
    const m = JSON.parse(ev.data)
    if (m.type === 'error' || m.type === 'closed') return home(m.message)
    if (m.type === 'welcome') {
      myId = m.id
      invitationQR = m.qr || null
    }
    if (m.type === 'camera' && phase === 'play' && !saved) sensors.receive(m,room)
    if (m.type === 'room') {
      room = m
      state.level = m.level ?? state.level
      if (phase === 'play') {
        if (engine)
          for (const p of engine.s.players)
            if (!p.bot && !m.players.some((q) => q.id === p.id)) engine.leave(p.id)
      } else waiting()
    }
    if (m.type === 'locked' && isHost() && !engine) start(m.players)
    if (m.type === 'input' && engine) {
      if (m.data?.kind === 'seated') {
        engine.seated(m.from)
        return
      }
      if (m.data?.kind === 'lag') {
        engine.lags[m.from] = Math.max(130, Math.min(300, Number(m.data.ms) || 180))
        return
      }
      engine.tick(performance.now())
      const accepted = engine.input(m.from, m.data)
      // Send accepted moves immediately, even if a slow phone is still drawing.
      if (accepted || m.data?.kind === 'play') publish(performance.now())
    }
    if (m.type === 'pong') {
      rtt = Math.min(300, Math.max(130, performance.now() - m.ts + 110))
      if (!isHost() && s) send({ type: 'input', data: { kind: 'lag', ms: rtt } })
    }
    if (m.type === 'state' && !isHost()) {
      if (!validFrame(m.data)) return home('방 상태를 읽을 수 없어요.')
      if (phase !== 'play') mount()
      received = performance.now()
      const changed = s?.seq !== m.data.seq
      s = m.data
      // The guest's buttons must not wait for the next GPU frame.
      if (changed) draw(received, 0, true)
    }
  }
}
function inviteLink() {
  return location.origin + '/?room=' + room.code + '&level=' + room.level
}
function waiting() {
  phase = 'waiting'
  const host = isHost(),
    n = room.players.length
  const count = Math.min(state.count, 6 - n)
  const seatRows = room.players
    .map((p, i) => {
      const move = (d, label) =>
        btn(
          'swap',
          label,
          'move',
          i + ',' + (i + d),
          'aria-label="' + esc(p.name) + (d < 0 ? ' 앞자리로' : ' 뒷자리로') + '"',
        )
      const buttons = host && i > 0 ? (i > 1 ? move(-1, '↑') : '') + (i < n - 1 ? move(1, '↓') : '') : ''
      return (
        '<div class="chair' +
        (p.id === myId ? ' self' : '') +
        '"><b>' +
        (i + 1) +
        '</b>' +
        avatar(p.role) +
        '<span>' +
        esc(p.name) +
        '</span><small>' +
        (i === 0 ? '방장' : p.id === myId ? '나' : roles[p.role][0]) +
        '</small>' +
        buttons +
        '</div>'
      )
    })
    .join('')
  const qr =
    host && invitationQR
      ? '<img alt="친구 초대 QR 코드" class="invite-qr" src="data:image/svg+xml;base64,' + invitationQR + '">'
      : ''
  menu(
    levels[room.level] + '방 <span class="gold"> · ' + n + ' / 6명</span>',
    '<div class="gather"><section>' +
      qr +
      '<div class="code">' +
      room.code +
      '</div><div class="share">' +
      btn('copy', '코드 복사') +
      btn('link', '초대 링크') +
      '</div></section>' +
      '<section><p>방장부터 오른쪽으로 앉은 순서</p><div class="chairs">' +
      seatRows +
      '</div>' +
      '<p>' +
      (host
        ? n < 2
          ? 'QR 또는 링크로 친구를 초대하세요.'
          : count
            ? '빈자리에 봇 ' + count + '명이 합류해요.'
            : '친구끼리만 플레이해요.'
        : '방장이 시작하면 함께 착석해요.') +
      '</p>' +
      (host ? btn('launch', '모두 자리에 앉기', 'primary', '', n < 2 ? 'disabled' : '') : '') +
      '</section></div>',
    'room',
  )
}
function mount() {
  phase = 'play'
  sensors.join()
  seated = false
  loadingSince = performance.now()
  show('preparing', true)
  el('play').inert = true
  el('loadStatus').textContent = '참가자를 확인하고 있어요'
  el('loadDetail').textContent = '모두 준비되면 시작해요'
  el('loadBar').value = 0
  dialog.close()
  show('inside', false)
  show('nav', false)
  show('play', true)
  if (!view) view = makeScene(el('world'))
  lastRender = lastHud = lastBeat = ''
  hudAt = lastEvent = sentAt = 0
  saved = false
  wide = false
  el('view').textContent = '전체 보기'
  who = null
}
function start(humans) {
  const taken = new Set(humans.map((p) => p.role))
  const list = shuffle(roles.map((_, i) => i).filter((i) => !taken.has(i)))
  const roster = humans.map((p) => ({ ...p, remote: p.id !== myId }))
  const botNames = ['다영', '민준', '준호', '윤슬', '지우', '현수']
  for (let i = 0; i < Math.min(6 - humans.length, state.count); i++) {
    const role = list[i]
    let name = botNames[role]
    if (humans.some((p) => p.name === name)) name += '봇'
    roster.push({ id: 'bot' + i, name, role, bot: true })
  }
  mount()
  engine = new Engine(roster, state.level, socket ? 'multi' : 'solo', performance.now(), true)
  engine.lags = {}
  s = engine.snapshot()
  engine.dirty = true
}
function input(m) {
  if (engine) {
    const accepted = engine.input(myId, m)
    if (accepted) publish(performance.now())
    return accepted
  }
  send({ type: 'input', data: m })
  return true
}
function publish(t) {
  s = engine.snapshot()
  sentAt = t
  if (socket) send({ type: 'state', data: s })
}
function showStore() {
  const p = me()
  menu(
    '🛒 상점 · ' + p.score + 'P',
    '<p>가방 ' +
      p.bag.length +
      '/3 · 구매한 만큼 점수와 순위가 내려가요. 이곳에서도 시간은 흘러요.</p><div class="list">' +
      items
        .map(
          ([name, price, desc, icon], i) =>
            '<article><span>' +
            icon +
            '</span><div><b>' +
            name +
            '</b><p>' +
            desc +
            '</p></div>' +
            btn('buy', price + 'P', 'secondary', i, p.score < price || p.bag.length >= 3 ? 'disabled' : '') +
            '</article>',
        )
        .join('') +
      '</div>',
    'store',
  )
}
function targets(kind, slot) {
  who = { kind, i: slot }
  menu(
    '흑기사 지목',
    '<p>다음 벌칙을 대신 받을 사람을 선택하세요.</p><div class="list">' +
      s.players
        .filter((p) => !p.left && !p.ko && p.id !== myId)
        .map((p) => btn('target', esc(p.name) + ' · ' + roles[p.role][0], 'secondary', p.id))
        .join('') +
      '</div>',
    'target',
  )
}
function end() {
  if (saved) return
  saved = true
  sensors.stop()
  stopCalls()
  stopChant()
  const all = s.players.filter((p) => !p.left).sort((a, b) => b.score - a.score)
  if (engine && s.round)
    for (const p of all.filter((p) => !p.bot)) {
      const body = JSON.stringify({
        name: p.name,
        role: p.role,
        mode: s.mode,
        score: p.score,
        rounds: s.round,
      })
      fetch('/api/leaderboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
      })
        .then((r) => {
          if (!r.ok) throw Error()
        })
        .catch(() => tip('점수를 저장하지 못했어요.'))
    }
  menu(
    '오늘의 술자리 결산',
    '<p>' +
      (s.notice ? esc(s.notice) + ' · ' : '') +
      s.round +
      '판 · 포인트 순위</p><div class="awards">' +
      all
        .map((p) => {
          const rank = all.findIndex((q) => q.score === p.score) + 1
          return (
            '<div class="award' +
            (rank === 1 ? ' winner' : '') +
            '"><span class="place">' +
            (rank === 1 ? '🥇' : rank + '위') +
            '</span>' +
            avatar(p.role) +
            '<div class="verdict"><b>' +
            esc(p.name) +
            (p.ko ? ' 💤' : '') +
            '</b>' +
            '<em>' +
            esc(p.award.title) +
            '</em><small>' +
            esc(p.award.reason) +
            '</small></div>' +
            '<strong>' +
            p.score +
            ' P</strong></div>'
          )
        })
        .join('') +
      '</div>' +
      btn('home', '로비로 돌아가기', 'primary'),
    'end',
  )
}
function roster(t) {
  const p = me()
  const top = s.players.filter((q) => !q.left).sort((a, b) => b.score - a.score)[0]
  const out = s.players
    .map((q) => {
      const hp = fmt(q.hp),
        dr = fmt(q.drunk)
      return (
        '<div class="person ' +
        (q.id === s.focus ? 'on ' : '') +
        (q.ko || q.left ? 'out' : '') +
        '" title="' +
        roles[q.role][0] +
        ' · ' +
        q.bag.map((i) => items[i][0]).join(' ') +
        '">' +
        avatar(q.role) +
        '<div><div class="pname"><b>' +
        (q === top ? '🥇' : '') +
        (q.id === myId ? '나' : esc(q.name)) +
        '</b><strong>' +
        (q.left ? '퇴장' : q.ko ? '💤 ' : '') +
        q.score +
        'P</strong></div>' +
        '<div class="stats"><span><em>체력</em><i>♥</i> ' +
        hp +
        '</span><span>취<em>기</em> ' +
        dr +
        '</span><span>' +
        q.bag.map((i) => items[i][3]).join('') +
        '</span></div>' +
        '<div class="meters"><i style="--c:#fc896c;--p:' +
        (hp / roles[q.role][1]) * 100 +
        '%"></i><i style="--c:#60dabc;--p:' +
        dr +
        '%"></i></div></div></div>'
      )
    })
    .join('')
  const pocket = p.ko
    ? ''
    : (p.knight
        ? '<span>🛡️ ' + esc(s.players.find((q) => q.id === p.knight)?.name) + '</span>'
        : p.skill
          ? btn('skill', '흑기사 지목', '')
          : '') +
      (p.calm ? '<span>안정 ' + fmt(p.calm) + '초</span>' : '') +
      (p.honey ? '<span>🍯</span>' : '') +
      (p.shield ? '<span>방어</span>' : '') +
      p.bag.map((i, k) => btn('use', items[i][3] + ' ' + items[i][0], '', k)).join('')
  const key = out + pocket
  if (key !== lastHud) {
    if (el('roster').innerHTML !== out) el('roster').innerHTML = out
    if (el('pocket').dataset.value !== pocket) {
      el('pocket').innerHTML = pocket
      el('pocket').dataset.value = pocket
    }
    lastHud = key
  }
  el('store').disabled = p.ko
  hudAt = t
}
// Keep the recipient legible even if the 3D renderer skips a frame.
const targetBanner = document.createElement('div')
targetBanner.className = 'target-banner'
targetBanner.setAttribute('role', 'status')
function showTarget() {
  const ev = s.event
  const from = ev.type === 'point' && s.players.find((q) => q.id === ev.by)
  const to = from && s.players.find((q) => q.id === ev.id)
  if (!to || !['pause', 'play'].includes(s.phase) || s.g.chant) {
    if (targetBanner.isConnected) targetBanner.remove()
    return
  }
  const name = (q) => (q.id === myId ? '나' : q.name === '나' ? '방장' : q.name)
  const label = s.game === 1 && s.phase === 'pause' ? s.title.split('·')[0].trim() : '지목'
  const text = label + '   ' + name(from) + '  →  ' + name(to) + (to.id === myId ? '  ·  내가 지목됐다!' : '')
  if (targetBanner.textContent !== text) targetBanner.textContent = text
  targetBanner.classList.toggle('mine', to.id === myId)
  if (!targetBanner.isConnected) el('world').append(targetBanner)
}
function draw(t, dt, uiOnly = false) {
  const p = me()
  if (!p) return
  const now = engine ? s.now : s.now + Math.max(0, t - received) + rtt * 0.35
  const active = s.phase === 'play',
    choose = s.phase === 'choose'
  const opts = s.prompts[myId] || []
  const remaining = Math.max(0, s.deadline - now)
  const g = s.g,
    berry = active && s.game === 0
  const chant = s.phase === 'pause' && g.chant && chants[s.game]
  const elapsed = Math.max(0, now - s.start)
  const tofu = s.game === 5 && (active || s.phase === 'pause') && !g.loading
  const bunny = active && s.game === 7
  const rabbit = bunny && g.bunny === myId
  const neighbor = bunny && g.neighbors?.includes(myId)
  const myCall = rabbit ? '바니바니' : neighbor ? '당근당근' : ''
  const placing = active && g.stage === 'place'
  const floorPicker = active && g.stage === 'floor' && opts.length > 0
  const linePicker = active && g.stage === 'line' && opts.length > 0
  const ready =
    (bunny || (tofu && active && s.curPid === myId)) && !!opts.length && elapsed >= g.open && remaining > 0
  const response = chant && elapsed >= chant[2]
  const lineReply = chant && s.game === 6 && elapsed >= lineAnswerAt
  const key = [
    lineReply,
    response,
    ready,
    s.seq,
    s.phase,
    s.curPid,
    opts.length,
    g.hits?.length,
    s.notice,
    s.giftNote,
    placing ? '' : s.title,
    p.ko,
    s.warning?.join(),
  ].join('/')
  if (key !== lastRender) {
    lastRender = key
    hudAt = 0
    if (p.ko && dialog.open && dialog.className === 'store') dialog.close()
    if (dialog.open && dialog.className === 'store' && opts.length && active) dialog.close()
    const name = s.players.find((q) => q.id === s.curPid)?.name
    const headline = bunny
      ? g.step === 4
        ? rabbit
          ? '🐰 4박에 다음 토끼를 선택하세요'
          : (name || '토끼') + ' 님이 다음 토끼를 고릅니다'
        : !myCall
          ? '이번 박자는 쉬어요'
          : !opts.length
            ? myCall + ' 성공!'
            : (rabbit ? '🐰 나는 토끼' : '🥕 나는 옆자리') + ' · ' + (ready ? '지금 ' : '2박에 ') + myCall
      : tofu && !active
        ? chant
          ? '두부 · 네 번째 박에 눌러요'
          : '다음 지목 준비'
        : choose
          ? opts.length
            ? '무슨 게임을 할까요?'
            : s.title
          : s.title
    el('round').textContent = g.loading ? '' : 'R' + String(s.round + (choose ? 1 : 0)).padStart(2, '0')
    el('game').textContent = g.loading
      ? '착석 중'
      : choose
        ? '게임 선택'
        : (names[s.game] || '결과') +
          (active || (s.phase === 'pause' && s.steps > 0) ? ' ×' + s.tempo.toFixed(2) : '')
    const note =
      s.phase === 'pause' && s.event.streak
        ? s.event.streak + '연속 성공!'
        : p.role === 3 && s.warning?.length
          ? '👀 ' +
            s.players
              .filter((q) => s.warning.includes(q.id))
              .map((q) => q.name)
              .join(' · ') +
            ' 움찔!'
          : ''
    const callout = chant
      ? '<div class="chant' +
        (response ? ' response' : '') +
        '"><small>' +
        esc(lineReply ? s.players.find((q) => q.id === g.speaker)?.name || s.title : s.notice || s.title) +
        '</small><span>' +
        esc(lineReply ? chant[1] : chant[0]) +
        '</span> <b>' +
        esc(lineReply ? g.key + '!' : chant[1]) +
        '</b></div>'
      : s.phase === 'result'
        ? esc(s.title) +
          '<small>' +
          esc(s.notice) +
          '</small>' +
          (s.event.highlight ? '<strong>' + esc(s.event.highlight) + '</strong>' : '')
        : s.phase === 'pause' && s.notice
          ? esc(s.notice)
          : s.phase === 'pause' && s.event.type === 'intro'
            ? esc(s.title)
            : esc(note)
    if (el('callout').innerHTML !== callout) {
      el('callout').innerHTML = callout
      el('callout').className = callout ? 'pop' : ''
    }
    const status = s.g.loading
      ? '첫 화면 준비 중'
      : p.ko
        ? '💤 뻗음'
        : opts.length
          ? tofu || bunny
            ? ready
              ? '지금!'
              : '내 차례 · 준비'
            : '내 차례'
          : name
            ? name + ' 차례'
            : '모두의 차례'
    el('prompt').innerHTML =
      '<span>' + esc(headline) + '</span><small>' + esc(status) + '</small><time></time>'
    const panel = el('answers')
    panel.classList.toggle('games', choose && opts.length > 0)
    panel.classList.toggle('floor', floorPicker)
    panel.classList.toggle('lines', linePicker)
    panel.classList.toggle('tofu', tofu)
    panel.classList.toggle('bunny', bunny)
    const columns =
      placing && opts.length
        ? 2
        : linePicker
          ? 3
          : floorPicker
            ? 5
            : tofu
              ? 5
              : choose
                ? innerWidth <= 760
                  ? 3
                  : 5
                : opts.length === 4 && (s.game === 3 || s.game === 6)
                  ? 2
                  : Math.min(opts.length, innerWidth <= 760 ? 3 : 5) || 1
    panel.style.setProperty('--cols', columns)
    el('play').classList.toggle('expanded', opts.length > columns || berry || tofu || bunny)
    el('play').classList.toggle('grid9', linePicker || (choose && opts.length > 0 && innerWidth <= 760))
    const idle = placing
      ? '두 손 완료! 다른 손을 기다려요'
      : active && g.stage === 'floor'
        ? '제안자가 목표 층을 정하고 있어요'
        : active && g.stage === 'line'
          ? '제안자가 호선을 고르고 있어요'
          : bunny
            ? g.step === 4
              ? '지목을 기다려요'
              : rabbit
                ? '다음은 4박에 친구 지목!'
                : neighbor
                  ? '입력 완료 ✓'
                  : '토끼와 양옆만 눌러요'
            : s.phase === 'result'
              ? s.giftNote || s.notice
              : s.phase === 'pause'
                ? '잠시 후 이어집니다'
                : p.ko
                  ? '경기 종료'
                  : choose
                    ? '게임을 고르는 중…'
                    : name
                      ? name + ' 차례예요'
                      : '다른 참가자를 기다리는 중…'
    panel.innerHTML =
      placing && opts.length
        ? hands
            .map(([v, label]) => {
              const done = !opts.some(([side]) => side === v)
              return btn(
                'answer',
                done ? label.replace('올리기', '완료 ✓') : label,
                'secondary',
                v,
                'data-seq="' + s.seq + '"' + (done ? ' disabled' : ''),
              )
            })
            .join('')
        : floorPicker
          ? [-5, -1, 0, 1, 5]
              .map((delta) =>
                delta
                  ? btn('floor', (delta > 0 ? '+' : '') + delta, 'secondary', String(delta))
                  : btn('answer', '12층 결정', 'mainkey', '12', 'data-seq="' + s.seq + '"'),
              )
              .join('')
          : tofu || opts.length
            ? (tofu ? tofuOptions : opts)
                .map(([v, label], i) => {
                  const nextRabbit = bunny && g.step === 4 && s.players.find((q) => q.id === v)
                  const cue = bunny && g.step === 2 && v === (rabbit ? 'bunny' : 'carrot')
                  const hint =
                    p.role === 4 &&
                    !choose &&
                    (!tofu || opts.length > 0) &&
                    (s.answer === v || (s.game === 9 && (g.count + Number(v)) % 4 === 2))
                  return btn(
                    'answer',
                    (choose
                      ? '<small>' + gameIcons[i] + '</small>'
                      : nextRabbit
                        ? avatar(nextRabbit.role)
                        : '') +
                      (active && (s.game===1 || (nextRabbit && opts.length>1)) ? '<span class="sayNumber">'+(i+1)+'번</span>' : '') +
                      esc(label) +
                      (hint ? ' 📚' : ''),
                    cue
                      ? 'my-call'
                      : choose && i === s.game
                        ? 'repeat'
                        : opts.length === 1
                          ? 'mainkey'
                          : label.length > 5
                            ? 'long'
                            : '',
                    v,
                    'data-seq="' + s.seq + '"' + ((tofu || bunny) && !ready ? ' disabled' : ''),
                  )
                })
                .join('')
            : '<div class="idle">' + esc(idle) + '</div>'
    show('beats', bunny || tofu || (berry && opts.length))
    el('beats').classList.toggle('tofu', tofu)
    if (bunny) {
      const cell = (n, label) => {
        const current = g.step === n && opts.length
        return (
          '<b' +
          (current ? ' class="hit"' : '') +
          '>' +
          (current && ready ? '지금!' : n + ' · ' + label) +
          '</b>'
        )
      }
      const second =
        g.step === 4 || (myCall && !opts.length)
          ? '<b>' + (myCall ? '✓ ' + myCall : '쉼') + '</b>'
          : cell(2, myCall || '관전')
      el('beats').innerHTML = '<b>1</b>' + second + '<b>3</b>' + cell(4, rabbit ? '지목' : '대기') + '<u></u>'
    } else if (tofu) {
      const cue = ready ? '지금!' : opts.length ? '내 차례' : '4'
      el('beats').innerHTML = '<b>1</b><b>2</b><b>3</b><b>' + cue + '</b><u></u>'
    } else if (berry && opts.length)
      el('beats').innerHTML =
        Array.from({ length: g.slots }, (_, i) => i)
          .map(
            (i) =>
              '<b class="' +
              (g.hits.includes(i) ? 'hit' : '') +
              '">' +
              (g.hits.includes(i) ? '🍓' : g.pattern.includes(i) ? '✓' : '쉼') +
              '</b>',
          )
          .join('') + '<u></u>'
  }
  // A remote placement must not replace a button between pointerdown and click.
  if (placing) {
    const progress = $('#prompt span')
    if (progress.textContent !== s.title) progress.textContent = s.title
  }
  if (lastEvent !== s.event.num) {
    lastEvent = s.event.num
    const seat = s.players.findIndex((q) => q.id === s.event.id)
    const local = s.players.indexOf(p)
    const pan =
      seat < 0
        ? 0
        : (((seat - local + s.players.length) % s.players.length) / (s.players.length - 1) - 0.5) * 1.36
    fx(s.event.type, pan, !!chant)
    if (s.event.streak || s.event.highlight) fx('streak')
    if (chant) playChant(s.game, elapsed, g.key)
    if (s.event.type === 'shot' && s.event.id === myId) navigator.vibrate?.([55, 50, 100])
  }
  if (!chant) stopChant()
  syncCalls(s, myId, now)
  if (tofu && !active) $('#beats u').style.left = '0%'
  if (bunny || berry || (tofu && active)) {
    const slots = tofu ? 4 : g.slots
    const beat = Math.floor(elapsed / g.beat)
    if (beat > 0 && beat <= slots && lastBeat !== s.start + '-' + beat) {
      lastBeat = s.start + '-' + beat
      fx('beat')
    }
    if (bunny || tofu || opts.length)
      $('#beats u').style.left = Math.min(100, (elapsed / (g.beat * slots)) * 100) + '%'
  }
  const frac = Math.min(1, remaining / Math.max(1, s.deadline - s.start))
  $('#timing i').style.transform = 'scaleX(' + frac + ')'
  $('#timing i').style.background = frac < 0.24 ? '#ff7259' : 'var(--gold)'
  $('#prompt time').textContent = choose || active ? (remaining / 1000).toFixed(1) + 's' : ''
  if (t - hudAt > 120 || hudAt === 0) roster(t)
  const drunk = s.phase === 'end' || p.ko || p.calm ? 0 : p.drunk
  el('board').classList.toggle('tipsy', drunk >= 35)
  el('board').classList.toggle('dizzy', drunk >= 50)
  el('answers').classList.toggle('shake', drunk >= 50 && !!opts.length)
  if (uiOnly) return
  const rendered = view.frame(
    s,
    myId,
    t,
    dt,
    drunk >= 50,
    wide,
    chant ? speechEnvelope() : 0,
    !!response && !lineReply,
    now,
  )
  showTarget()
  if (s.g.loading) {
    const total = s.players.filter((q) => !q.left).length
    const ready = view.loaded?.(s.players) ?? 0
    const waiting = s.players.filter((q) => s.g.waiting?.includes(q.id) && q.id !== myId)
    const slow = t - loadingSince > 15000
    el('loadBar').max = total
    el('loadBar').value = ready
    const status = !view.canvas
      ? '이 기기에서 3D 화면을 열지 못했어요'
      : seated && waiting.length
        ? waiting.map((q) => q.name).join(' · ') + ' 님을 기다려요'
        : '캐릭터 준비 중  ' + ready + ' / ' + total
    const detail = !view.canvas
      ? '최신 브라우저에서 다시 열어 주세요'
      : slow && !seated
        ? '연결이 느려요. 멈춘 다운로드는 자동으로 다시 시도해요'
        : '모두 준비되면 시작해요'
    if (el('loadStatus').textContent !== status) el('loadStatus').textContent = status
    if (el('loadDetail').textContent !== detail) el('loadDetail').textContent = detail
  } else if (!el('preparing').hidden) {
    show('preparing', false)
    el('play').inert = false
    fx('glass')
  }
  if (s.g.loading && !seated && rendered) {
    seated = true
    if (engine) engine.seated(myId)
    else send({ type: 'input', data: { kind: 'seated' } })
  }
  const ghost = el('ghost')
  ghost.hidden = drunk < 85 || !view.canvas
  if (!ghost.hidden) {
    if (ghost.width !== view.canvas.width || ghost.height !== view.canvas.height) {
      ghost.width = view.canvas.width
      ghost.height = view.canvas.height
      ghost.style.width = view.canvas.style.width
      ghost.style.height = view.canvas.style.height
      ghost.style.top = '0px'
      ghost.style.left = '0px'
    }
    const c = ghost.getContext('2d')
    c.clearRect(0, 0, ghost.width, ghost.height)
    c.drawImage(view.canvas, 0, 0)
  }
  if (s.phase === 'end') end()
}
function relayCamera(frame) {
  if (socket && (!frame || socket.bufferedAmount < 16000)) send({type:'camera',frame})
}
function loop(t) {
  const dt = Math.max(0, t - lastFrame)
  lastFrame = t
  if (phase === 'door' && t >= finishAt) setup()
  if (t > toastUntil) show('toast', false)
  if (socket && t - ping > 2400) {
    ping = t
    send({ type: 'ping', ts: t })
  }
  if (phase === 'play' && !saved) {
    if (engine) {
      engine.tick(t)
      if (engine.dirty || t - sentAt > 220) publish(t)
      else s.now = t
    }
    if (s) draw(t, dt)
  }
  const key = sensors.poll(t, phase === 'play' && !saved && !dialog.open && !me()?.ko ? s : null,
    myId, engine ? s?.now : s?.now + Math.max(0, t - received) + rtt * 0.35,
    phase === 'play' && !saved && s && !s.g.loading ? room : null, relayCamera)
  if (key && performance.now() >= heldUntil) {
    const button = $$('#answers [data-do=answer]').find(b => b.dataset.v === key && Number(b.dataset.seq) === s.seq)
    if (button && !button.disabled) button.click()
    else if (!button && s.game===4 && s.g.stage==='floor' && s.prompts[myId]?.some(([v])=>v===key)) {
      input({kind:'play',seq:s.seq,v:key})
    }
  }
  roomSound(phase === 'play' && !saved, s?.g?.chant || s?.phase === 'play', s?.level ?? 1)
  music(phase !== 'play')
  requestAnimationFrame(loop)
}
document.addEventListener('visibilitychange', () => music(phase !== 'play'))
document.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-do]')
  const first = !soundReady()
  if (first || (b && !b.disabled)) unlock()
  if (first) volume()
  if (!b || b.disabled) return
  const a = b.dataset.do,
    v = b.dataset.v,
    i = Number(v)
  if (a !== 'answer' && a !== 'sound') fx('tick')
  if (a === 'sound') {
    if (!first || isMuted()) toggle()
    volume()
    return
  }
  if (a === 'door') enter(i)
  if (a === 'back') back()
  if (a === 'home') home()
  if (a === 'help') help()
  if (a === 'rank') ranking()
  if (a === 'ranking') ranking(i)
  if (a === 'tab') {
    if (i !== state.tab && i !== 2) state.count = i === 1 ? 0 : 3
    state.tab = i
    setup()
  }
  if (a === 'role') {
    state.role = i
    describe()
  }
  if (a === 'start') {
    state.name = el('nick').value.trim()
    if (!/^[가-힣ㄱ-ㅎㅏ-ㅣa-zA-Z0-9 _-]{1,10}$/.test(state.name))
      return tip('닉네임은 한글·영문·숫자 등 1~10자로 입력해 주세요.')
    localStorage.mtName = state.name
    if (state.tab === 2) {
      state.code = el('code').value.trim().toUpperCase()
      if (!/^[A-Z0-9]{4}$/.test(state.code)) return tip('네 자리 코드를 입력해 주세요.')
    }
    if (!state.tab) start([{ id: myId, name: state.name, role: state.role }])
    else connect()
  }
  if (a === 'copy' || a === 'link') {
    const value = a === 'copy' ? room.code : inviteLink()
    if (navigator.clipboard)
      navigator.clipboard
        .writeText(value)
        .then(() => tip('복사했어요.'))
        .catch(() => tip(value))
    else tip(value)
  }
  if (a === 'swap' && isHost()) {
    const [from, to] = v.split(',').map(Number)
    send({ type: 'swap', a: room.players[from].id, b: room.players[to].id })
  }
  if (a === 'launch') {
    b.disabled = true
    send({ type: 'lock' })
  }
  if (a === 'floor') {
    const ok = $('#answers [data-do=answer]')
    const floor = Math.min(30, Math.max(1, Number(ok.dataset.v) + i))
    ok.dataset.v = String(floor)
    ok.textContent = floor + '층 결정'
    return
  }
  if (a === 'answer') {
    if (s.g.stage === 'place' && s.phase === 'play' && Number(b.dataset.seq) === s.seq) {
      if (input({ kind: 'play', seq: s.seq, v })) b.disabled = true
      return
    }
    if (performance.now() < heldUntil || Number(b.dataset.seq) !== s.seq) return
    heldUntil = performance.now() + 155
    if (input({ kind: 'play', seq: s.seq, v })) $$('#answers button').forEach((x) => (x.disabled = true))
  }
  if (a === 'view') {
    wide = !wide
    b.textContent = wide ? '1인칭 보기' : '전체 보기'
  }
  if (a === 'leave')
    menu(
      '술자리를 떠날까요?',
      '<p>' +
        (isHost() ? '방장이 나가면 모두 로비로 돌아갑니다.' : '그냥 나가면 점수를 저장하지 않아요.') +
        '</p>' +
        (engine && s.round ? btn('settle', '여기서 정산하고 순위 보기', 'primary') : '') +
        btn('home', '저장 없이 나가기', 'secondary exit'),
    )
  if (a === 'settle' && engine && s.round) {
    engine.finish()
    publish(performance.now())
    end()
  }
  if (a === 'store' && !me().ko) showStore()
  if (a === 'buy') {
    if (input({ kind: 'buy', i })) {
      dialog.close()
      tip('가방에 넣었어요. 아래에서 눌러 사용하세요.')
    } else tip('구매할 수 없어요.')
  }
  if (a === 'skill') targets(a)
  if (a === 'use') {
    if (me().bag[i] === 7) targets('use', i)
    else if (input({ kind: 'use', i })) tip('아이템 사용!')
  }
  if (a === 'target') {
    if (input({ ...who, to: v })) {
      dialog.close()
      tip('지목했어요.')
    } else tip('다른 생존자를 선택하세요.')
  }
})
dialog.addEventListener('input', (e) => {
  if (e.target.id === 'nick') state.name = e.target.value
  if (e.target.id === 'code') state.code = e.target.value
  if (e.target.id === 'count') state.count = Number(e.target.value)
})
dialog.addEventListener('cancel', (e) => {
  e.preventDefault()
  back()
})
window.addEventListener('resize', () => {
  lastRender = ''
})
window.addEventListener('pagehide', () => socket?.close())
const invitation = new URLSearchParams(location.search)
const invitedCode = invitation.get('room')?.toUpperCase()
if (/^[A-HJ-NP-Z2-9]{4}$/.test(invitedCode || '')) {
  state.code = invitedCode
  state.tab = 2
  state.level = ['0', '1', '2'].includes(invitation.get('level')) ? Number(invitation.get('level')) : 1
  if (state.name === '나' || state.name === '방장') state.name = ''
  show('nav', false)
  setup()
  history.replaceState(null, '', location.pathname)
  if (window !== top && window.frameElement?.id === 'landscape') parent.history.replaceState(null, '', '/')
}
requestAnimationFrame(loop)
