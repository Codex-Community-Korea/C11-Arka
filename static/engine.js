import { lines } from './stations.js'
import { games } from './games.js'
import { chants, items, roles, names, pick, shuffle, personalities } from './data.js'

const roomSpeed = [0.85, 1, 1.2]
const initial = (p) => ({
  ...p,
  hp: roles[p.role][1],
  drunk: 0,
  score: 0,
  bag: [],
  calm: 0,
  honey: 0,
  shield: false,
  ko: false,
  knight: null,
  skill: p.role === 0,
})
const bots = [
  { delay: 1.15, accuracy: 0.69, shop: 0.2 },
  { delay: 0.83, accuracy: 0.84, shop: 0.5 },
  { delay: 0.54, accuracy: 0.94, shop: 0.85 },
]
export class Engine {
  constructor(roster, level = 1, mode = 'solo', now = performance.now(), waitForSeats = mode === 'multi') {
    this.baseTempo = 1.1 * roomSpeed[level]
    this.now = now
    this.s = {
      players: roster.map(initial),
      level,
      mode,
      round: 0,
      seq: 0,
      phase: '',
      game: -1,
      tempo: this.baseTempo,
      prompts: {},
      curPid: null,
      focus: null,
      lastLoser: null,
      steps: 0,
      event: { num: 0 },
      penalties: [],
      notice: '',
      g: {},
    }
    // Keep counters on the host. Only the final awards travel over the socket.
    this.records = new Map(
      roster.map((p) => [
        p.id,
        {
          shots: 0,
          transfers: 0,
          knockouts: 0,
          purchases: 0,
          repeats: 0,
          safe: 0,
          passes: names.map(() => 0),
        },
      ]),
    )
    this.callId = 0
    this.ai = bots[level]
    this.played = new Set()
    this.recent = []
    this.shopAfter = new Map()
    this.actions = {}
    if (waitForSeats) {
      this.pendingSeats = new Set(roster.filter((p) => !p.bot).map((p) => p.id))
      this.s.g.loading = true
      this.s.title = '모두 자리에 앉는 중…'
      this.reset('pause')
      this.s.g.waiting = [...this.pendingSeats]
    } else this.choose(this.active[0])
  }
  seated(id) {
    if (!this.s.g.loading || !this.pendingSeats.delete(id)) return
    this.s.g.waiting = [...this.pendingSeats]
    this.dirty = true
  }
  get g() {
    return this.s.g
  }
  get active() {
    return this.s.players.filter((p) => !p.ko && !p.left)
  }
  others(p) {
    return this.active.filter((q) => q !== p)
  }
  player(id) {
    return this.s.players.find((p) => p.id === id)
  }
  right(p, n = 1) {
    const a = this.s.players
    let i = a.indexOf(p)
    if (!this.active.length) return null
    for (let j = 0; j < Math.abs(n); ) {
      i = (i + Math.sign(n) + a.length) % a.length
      if (!a[i].ko && !a[i].left) j++
    }
    return a[i]
  }
  accelerate() {
    this.s.tempo = this.baseTempo * (1 + Math.min(0.6, ++this.s.steps * 0.07))
  }
  ms(base, floor) {
    return Math.max(floor / this.baseTempo, base / this.s.tempo)
  }
  event(type, id = null) {
    this.s.event = { type, id, num: this.s.event.num + 1 }
    this.dirty = true
  }
  reset(phase) {
    games[this.s.game]?.stop(this)
    this.s.phase = phase
    this.s.seq++
    this.s.prompts = {}
    this.s.curPid = null
    this.s.start = this.s.deadline = this.now
    this.actions = {}
    this.correct = null
    this.next = null
    this.rearm = null
    this.dirty = true
  }
  wait(ms, fn) {
    this.reset('pause')
    this.s.deadline = this.now + ms
    this.next = fn
  }
  choose(p) {
    if (this.active.length <= 1 || this.s.round >= 1000) return this.finish()
    if (!p || p.ko || p.left) p = this.right(p)
    this.reset('choose')
    const s = this.s
    s.tempo = this.baseTempo
    s.steps = 0
    s.proposer = s.curPid = s.focus = p.id
    s.g = {}
    s.title = p.name + '의 게임 선택'
    s.notice = ''
    s.prompts[p.id] = names.map((n, i) => [String(i), n])
    s.deadline = this.now + 15000
    if (p.bot) this.actions[p.id] = this.now + 1100 * this.ai.delay
  }
  autoGame(bot = false, player) {
    const last = this.recent.at(-1)
    if (bot && last !== undefined && last !== this.recent.at(-2) && Math.random() < 0.1) return last
    const unseen = names.map((_, i) => i).filter((i) => !this.played.has(i))
    const fresh = unseen.filter((i) => !this.recent.includes(i))
    const pool = fresh.length ? fresh : unseen
    if (player && Math.random() < 0.48) {
      const preferred = pool.filter((i) => personalities[player.role].games.includes(i))
      if (preferred.length) return pick(preferred)
    }
    return pick(pool)
  }
  begin(index, slow = false) {
    this.played.add(index)
    if (this.played.size === names.length) this.played.clear()
    this.recent.push(index)
    if (this.recent.length > 3) this.recent.shift()
    const s = this.s,
      p = this.player(s.proposer)
    const repeat = s.game === index
    s.game = index
    s.round++
    s.calls = []
    s.steps = 0
    s.tempo = this.baseTempo
    s.penalties = []
    s.g = { count: 0, used: [], stack: [], chant: true }
    s.previous = null
    s.notice = ''
    if (slow || repeat) {
      if (!slow) this.records.get(p.id).repeats++
      this.shot(p, null, slow ? '결정 장애 원샷' : '노잼샷')
      if (this.humanKO) return this.finish()
    }
    if (index === 6 && this.active.length > 1) {
      const chooser = p.ko ? this.right(p) : p
      s.g.chant = false
      s.g.stage = 'line'
      s.g.speaker = chooser.id
      return this.turn(
        chooser,
        this.ms(11000, 7000),
        chooser.name + ' · 노선 선택',
        Object.keys(lines).map((line) => [line, line]),
        null,
      )
    }
    this.intro()
  }
  intro() {
    const s = this.s,
      index = s.game,
      p = this.player(s.proposer)
    s.g.chant = true
    s.title = names[index]
    if (!s.penalties.length || index === 6) this.event('intro')
    this.wait(chants[index][3], () => {
      s.g.chant = false
      if (this.active.length <= 1) return this.finish()
      s.notice = ''
      games[index].start(this, this.right(p))
    })
  }
  group(ps, duration, title, opts) {
    this.reset('play')
    const s = this.s
    s.title = title
    s.deadline = this.now + duration
    s.focus = ps.length === 1 ? ps[0].id : null
    for (const p of ps) {
      s.prompts[p.id] = opts(p)
      if (!p.bot) continue
      let d = duration * (0.28 + Math.random() * 0.52) * this.ai.delay
      if (['line', 'floor'].includes(this.g.stage)) d = 1200 + Math.random() * 900
      if (this.g.stage === 'place') d = 400 + Math.random() * 1800
      if (s.game === 2) d = ((350 + Math.random() * 2100) * this.ai.delay) / s.tempo
      if (s.game === 0) d = this.berryDelay()
      if (s.game === 5) d = this.g.beat * (4 + (Math.random() - 0.5) * 0.5 * this.ai.delay)
      if (s.game === 7) {
        d = this.g.hitAt - this.now + (Math.random() - 0.5) * this.g.beat * 0.45 * this.ai.delay
        if (this.g.step === 4 && Math.random() > this.ai.accuracy) d = duration + 2000
      }
      this.actions[p.id] = this.now + d
    }
  }
  berryDelay() {
    const g = this.g
    return (
      (g.hits[0] + 1) * g.beat +
      (Math.random() > 0.94 * this.ai.accuracy ? -(0.33 + Math.random() * 0.3) : Math.random() * 0.2 - 0.1) *
        g.beat
    )
  }
  turn(p, duration, title, opts, answer) {
    if (p.role === 1 && this.g.stage === 'count') duration *= 1.3
    this.group([p], duration, title, () => opts)
    this.s.curPid = p.id
    this.correct = answer
  }
  again(p, type) {
    this.s.seq++
    this.rearm = { id: p.id, at: this.now + 130 }
    if (p.bot) this.actions[p.id] = this.s.start + this.berryDelay()
    this.event(type, p.id)
  }
  done(p, type, id = p.id) {
    if (this.s.game === 1) this.records.get(p.id).passes[this.s.game]++
    delete this.s.prompts[p.id]
    this.event(type, id)
    if (type === 'point') this.s.event.by = p.id
  }
  pass(p, fn, type = 'good', to = this.right(p)) {
    this.records.get(p.id).passes[this.s.game]++
    this.s.previous = p.id
    this.s.focus = type === 'point' ? to.id : p.id
    this.event(type, this.s.focus)
    if (type === 'point') {
      this.s.event.by = p.id
      this.g.rivals ??= {}
      this.g.targets ??= {}
      this.g.rivals[to.id] = p.id
      this.g.targets[to.id] = (this.g.targets[to.id] || 0) + 1
    }
    this.accelerate()
    if (this.s.steps % 5 === 0) this.s.event.streak = this.s.steps
    this.wait(this.ms(420, 230), () => fn(this, to))
  }
  shot(p, by, reason) {
    if (!p || p.ko || p.left) return
    const alt = this.player(p.knight)
    if (alt && !alt.ko && !alt.left) {
      this.records.get(p.id).transfers++
      p.knight = null
      by = p
      p = alt
      reason += ' · 흑기사'
    }
    const amount = p.shield ? 0.5 : 1
    p.shield = false
    p.hp = Math.max(0, p.hp - (p.role === 5 ? 5 : 10) * amount)
    p.drunk = Math.min(100, p.drunk + roles[p.role][2] * amount)
    this.records.get(p.id).shots++
    p.score -= 5
    const s = this.s
    s.lastLoser = p.id
    s.penalties.push(p.id)
    s.focus = p.id
    if (p.drunk >= 100 || p.hp <= 0) {
      p.ko = true
      if (!p.bot) this.humanKO = true
      if (p.bot && this.active.length) this.give(p, pick(this.active))
    }
    if (by && by !== p && !by.left) {
      by.score += 5 + (p.ko ? 30 : 0)
      if (p.ko) this.records.get(by.id).knockouts++
    }
    s.notice = reason + ' · ' + p.name + (p.ko ? ' 뻗음!' : ' 원샷!')
    this.event('shot', p.id)
    if (alt === p) this.s.event.saved = by.id
  }
  give(p, to) {
    const i = pick(items.map((_, i) => i))
    if (to.bag.length === 3) to.bag.shift()
    to.bag.push(i)
    this.s.giftNote = p.name + ' → ' + to.name + ' · ' + items[i][0]
    this.dirty = true
    return true
  }
  lose(losers, why = '벌칙', by = this.player(this.s.previous)) {
    const list = Array.isArray(losers) ? losers : [losers]
    this.reset('result')
    const s = this.s
    const before = s.penalties.length
    const high = Math.max(...this.active.map((p) => p.score))
    const leaders = this.active.filter((p) => p.score === high)
    const saved = []
    for (const p of list) {
      const previous = s.event.num
      this.shot(p, by, why)
      if (s.event.num !== previous && s.event.saved) saved.push(s.event.saved)
    }
    for (const p of this.active)
      if (!s.penalties.includes(p.id)) {
        p.score += 10
        this.records.get(p.id).safe++
      }
    // Settle simultaneous penalties together, before starting any new timer.
    if (this.humanKO) return this.finish()
    s.title =
      s.penalties
        .slice(before)
        .map((id) => this.player(id).name)
        .join(' · ') + ' 원샷!'
    const losersNow = s.penalties.slice(before)
    const winners = this.active.filter((p) => this.active.every((q) => q.score <= p.score))
    const lead = winners.length === 1 && !leaders.includes(winners[0]) ? winners[0] : null
    const reaction = saved.length ? 3 : lead ? 2 : s.round % 2
    const voices = this.active.filter((p) => p.bot && !losersNow.includes(p.id))
    const speaker = voices.length ? voices[(s.round - 1) % voices.length] : null
    s.event.losers = losersNow
    if (saved.length) s.event.highlight = this.player(saved[0]).name + ' · 흑기사 발동'
    else if (lead) s.event.highlight = lead.name + ' · 1위 역전!'
    if (speaker)
      s.event.reply = { id: speaker.id, at: this.now + 1440, keys: [speaker.role + '-' + reaction] }
    s.deadline = this.now + 2900
    this.next = () => {
      if (this.active.length <= 1) return this.finish()
      for (const p of this.active)
        if (p.bot) {
          const target = pick(this.others(p))
          if (p.skill && !p.knight && (p.drunk >= 25 || p.hp < 80))
            this.input(p.id, { kind: 'skill', to: target.id })
          if (Math.random() >= this.ai.shop) continue
          if (!p.bag.length && (p.drunk > 48 || p.hp < 36) && s.round >= (this.shopAfter.get(p.id) || 0)) {
            const choices = []
            if (!p.knight && !p.shield && (p.hp <= 20 || p.drunk >= 68)) choices.push(7)
            if (p.hp < 36) choices.push(p.drunk > 30 ? 6 : 1)
            if (p.drunk >= 70) choices.push(4)
            if (!p.calm && p.drunk < 65 && p.hp >= 36) choices.push(5)
            if (!p.shield && !p.knight) choices.push(3)
            if (!p.honey) choices.push(2)
            if (p.drunk < 60 && p.hp >= 36) choices.push(0)
            const affordable = choices.filter((i) => items[i][1] <= p.score)
            const option =
              pick(p.hp <= 20 || p.drunk >= 70 ? affordable.slice(0, 2) : affordable) ?? (p.hp < 36 ? 1 : 0)
            if (this.buy(p, option)) this.shopAfter.set(p.id, s.round + 8)
          }
          if (p.bag.length) this.use(p, 0, target)
        }
      s.giftNote = ''
      this.choose(this.player(s.lastLoser))
    }
  }
  finish() {
    const s = this.s
    if (s.phase === 'end') return
    this.reset('end')
    s.g = {}
    s.title = '오늘의 술자리 끝!'
    const ranked = s.players.filter((p) => !p.left).sort((a, b) => b.score - a.score)
    const down = ranked.filter((p) => p.ko && !p.bot)
    s.notice = down.length ? down.map((p) => p.name).join(' · ') + ' 뻗음' : ''
    s.focus = ranked[0]?.id
    const gameTitles = [
      '딸기 농장주',
      '지목의 달인',
      '눈치 백단',
      '초성 박사',
      '고층 건축가',
      '두부 공장장',
      '인간 노선도',
      '토끼 대장',
      '박수 장인',
      '숫자 설계자',
    ]
    const taken = new Set()
    const loneSurvivor = this.active.length === 1 ? this.active[0] : null
    for (const p of ranked) {
      const r = this.records.get(p.id)
      const best = r.passes.indexOf(Math.max(...r.passes))
      const count = r.passes[best]
      const action = { 1: '지목', 2: '단독 외침', 4: '손 이동' }[best] || '성공'
      const activity = names[best] + ' ' + action + ' ' + count + '회'
      const rank = ranked.findIndex((q) => q.score === p.score) + 1
      const choices = [
        [
          p.ko && (!p.bot || !down.length),
          'MT 첫차 귀가자',
          '벌칙 ' + r.shots + '회 · ' + (p.hp <= 0 ? '체력 소진' : '취기 100'),
        ],
        [r.transfers, '흑기사 소환사', '벌칙 넘기기 ' + r.transfers + '회'],
        [r.knockouts, '원샷 해결사', '상대 KO ' + r.knockouts + '회'],
        [r.repeats, '한 우물 장인', '노잼샷 유발 ' + r.repeats + '회'],
        [count >= 2, gameTitles[best], activity],
        [r.purchases, '매점 단골', '아이템 구매 ' + r.purchases + '회'],
        [!r.shots && r.safe, '철벽 수비수', r.safe + '판 무벌칙'],
        [p === loneSurvivor, '최후의 생존자', '남은 인원 1명'],
        [p.score === ranked[0].score && s.round, '포인트 부자', '최고 점수 ' + p.score + 'P'],
        [count, gameTitles[best], activity],
        [r.safe, '위기 탈출왕', '무벌칙 생존 ' + r.safe + '판'],
        [r.shots, '잔 수집가', '벌칙 ' + r.shots + '회'],
        [p.ko, '꿈나라 단골', '벌칙 ' + r.shots + '회'],
        [
          true,
          ['금빛 주인공', '은빛 스타', '동메달리스트', '행운의 4번', '다섯 번째 별', '육각형 인재'][rank - 1],
          '점수 ' + rank + '위',
        ],
        [true, '공동 ' + rank + '위 메이트', p.score + 'P 동점'],
      ]
      const [, title, reason] = choices.find(([ok, name]) => ok && name && !taken.has(name)) ?? choices.at(-1)
      taken.add(title)
      p.award = { title, reason }
    }
    this.event('end')
  }
  buy(p, i) {
    if (!Number.isInteger(i) || !items[i] || p.score < items[i][1] || p.bag.length >= 3) return false
    this.records.get(p.id).purchases++
    p.score -= items[i][1]
    p.bag.push(i)
    this.dirty = true
    return true
  }
  use(p, slot, to) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= p.bag.length) return false
    const i = p.bag[slot],
      mult = p.role === 5 ? 1.5 : 1
    if (i === 7) {
      if (!to || to === p || to.ko || to.left || p.knight) return false
      p.knight = to.id
    }
    if (i === 3 && p.shield) return false
    p.drunk = Math.max(0, p.drunk - [12, 0, 20, 8, 35, 0, 18, 0][i] * mult)
    p.hp = Math.min(roles[p.role][1], p.hp + [0, 18, 0, 0, 0, 0, 35, 0][i] * mult)
    if (i === 2) p.honey = 12
    if (i === 3) p.shield = true
    if (i === 5) p.calm = 20
    p.bag.splice(slot, 1)
    this.dirty = true
    return true
  }
  grace(p) {
    if (this.s.phase !== 'play') return 0
    return (p.remote ? Math.min(300, Math.max(130, this.lags?.[p.id] || 180)) : 0) + (p.calm ? 300 : 0)
  }
  input(id, m) {
    const p = this.player(id),
      s = this.s
    if (!p || p.left || !m || s.g.loading || s.phase === 'end') return false
    const to = this.player(m.to)
    if (p.ko) return false
    if (m.kind === 'buy') return this.buy(p, m.i)
    if (m.kind === 'use') return this.use(p, m.i, to)
    if (m.kind === 'skill' && p.skill && to && to !== p && !to.ko && !to.left && !p.knight) {
      p.knight = to.id
      p.skill = false
      this.dirty = true
      return true
    }
    if (this.rearm || m.kind !== 'play' || m.seq !== s.seq || !s.prompts[id]?.some(([k]) => k === m.v))
      return false
    if (this.now > s.deadline + this.grace(p)) return false
    if (s.phase === 'play' && s.game === 5 && (s.curPid !== id || this.now - s.start < this.g.open))
      return false
    if (s.phase === 'play' && s.game === 7 && this.now - s.start < this.g.open) return false
    if (s.phase === 'play') {
      // Capture the accepted choice before onInput changes the prompts or the count.
      const v = m.v,
        g = this.g
      let text = s.prompts[id].find(([key]) => key === v)[1]
      if (s.game === 0) text = '딸기!'
      if (s.game === 1) text = '→ ' + text
      if (s.game === 2) text = g.number + '!'
      if (s.game === 4 && g.stage === 'count') text = g.count + 1 + '층!'
      if (s.game === 4 && g.stage === 'place') text = v === 'left' ? '왼손!' : '오른손!'
      if (s.game === 7) text = g.step === 4 ? '바니바니 → ' + text : v === 'bunny' ? '바니바니!' : '당근당근!'
      if (s.game === 8 && v !== '0') text = '👏'.repeat(Number(v))
      const at = p.bot && !['line', 'place', 'floor'].includes(g.stage) ? this.call(p, v) : this.now
      g.answers ??= {}
      g.answers[id] = { text, at, seq: s.seq }
      if (s.game === 7) g.answers[id].gesture = g.step === 4 ? { kind: 'send', to: v } : { kind: v }
      if (s.game === 0) g.answers[id].beat = g.beat
    }
    if (s.curPid === id) s.curPid = null
    delete this.actions[id]
    if (s.phase === 'choose') this.begin(Number(m.v))
    else
      games[s.game].onInput(
        this,
        p,
        m.v,
        Math.max(0, this.now - s.start - (p.remote ? this.grace(p) - (p.calm ? 300 : 0) : 0)),
      )
    this.dirty = true
    return true
  }
  // Save actual accepted moves, including mistakes. Several bots can speak
  // during one frame, so the single animation event cannot carry the audio.
  call(p, v) {
    const { game, g, start, calls } = this.s
    let at = this.now,
      keys
    switch (game) {
      case 0:
        at = start + (g.hits[0] + 1) * g.beat
        keys = [p.role + 'berry']
        break
      case 1:
        keys = [p.role + 'you']
        break
      case 2:
        keys = [String(g.number)]
        break
      case 3:
      case 6:
        keys = [v]
        break
      case 4:
        keys = [String(g.count + 1)]
        break
      case 5:
        at = start + 4 * g.beat
        keys = [p.role + v + 'mo']
        break
      case 7:
        at = g.hitAt
        keys = [p.role + (g.step === 4 ? 'bunny' : v)]
        break
      case 8:
        keys = [v === '0' ? String(g.count) : 'clap' + v]
        break
      case 9:
        keys = Array.from({ length: Number(v) }, (_, i) => String(g.count + i + 1))
        break
      default:
        return
    }
    calls.push({ num: ++this.callId, id: p.id, at: Math.min(this.now + 220, at), keys, beat: g.beat })
    if (calls.length > 8) calls.shift()
    return calls.at(-1).at
  }
  targetFor(p, options) {
    const candidates = this.others(p).filter((q) => options.includes(q.id))
    if (!candidates.length) return pick(options)
    const style = personalities[p.role].target
    // The last person who pointed at this player is a legal revenge target only on a later turn.
    const rank = (q) =>
      style === 'leader'
        ? q.score
        : style === 'rival'
          ? -Math.abs(q.score - p.score)
          : style === 'revenge'
            ? Number(this.g.rivals?.[p.id] === q.id)
            : -(this.g.targets?.[q.id] || 0)
    const best = Math.max(...candidates.map(rank))
    return pick(candidates.filter((q) => rank(q) === best)).id
  }
  bot(p) {
    const s = this.s,
      opts = s.prompts[p.id]?.map((a) => a[0])
    if (!opts?.length) return
    let v = s.phase === 'choose' ? String(this.autoGame(true, p)) : pick(opts)
    const smart = Math.random() < this.ai.accuracy + (p.calm ? 0.06 : 0)
    if (s.phase === 'play') {
      if (this.correct !== null && opts.length > 1)
        v = smart ? this.correct : pick(opts.filter((x) => x !== this.correct))
      if (s.game === 1 || (s.game === 7 && this.g.step === 4)) v = this.targetFor(p, opts)
      if (s.game === 5) {
        const choices = opts.filter((x) => this.right(p, Number(x) - 3) !== p)
        const target = this.targetFor(
          p,
          choices.map((x) => this.right(p, Number(x) - 3).id),
        )
        v = smart ? pick(choices.filter((x) => this.right(p, Number(x) - 3).id === target)) : '3'
      }
      if (s.game === 7 && this.g.step === 2) {
        const rabbit = p.id === this.g.bunny
        v = rabbit === smart ? 'bunny' : 'carrot'
      }
      if (s.game === 9 && smart) {
        const safe = opts.filter((x) => Number(x) + this.g.count !== 31)
        v = safe.find((x) => (Number(x) + this.g.count) % 4 === 2) || pick(safe) || v
      }
    }
    this.input(p.id, { kind: 'play', seq: s.seq, v })
  }
  leave(id) {
    const p = this.player(id)
    if (!p || p.left || this.s.phase === 'end') return
    p.left = true
    this.dirty = true
    for (const q of this.active) if (q.knight === id) q.knight = null
    if (p.ko) return
    if (this.active.length < 2) return this.finish()
    if (this.s.g.loading) return this.seated(id)
    this.s.notice = p.name + ' 퇴장 · 다시 선택'
    this.wait(1000, () => this.choose(this.right(p)))
  }
  tick(now) {
    if (this.s.phase === 'end') return
    if (this.s.g.loading) {
      this.now = now
      if (!this.pendingSeats.size) this.choose(this.active[0])
      return
    }
    if (this.rearm && now >= this.rearm.at) {
      this.s.curPid = this.rearm.id
      this.rearm = null
      this.dirty = true
    }
    const dt = Math.max(0, (now - this.now) / 1000)
    this.now = Math.max(this.now, now)
    for (const p of this.active) {
      p.drunk = Math.max(
        0,
        p.drunk - dt * (p.role === 2 ? 0.4 : 0.2) - Math.min(dt, p.honey) * (p.role === 5 ? 1.5 : 1),
      )
      p.honey = Math.max(0, p.honey - dt)
      p.calm = Math.max(0, p.calm - dt)
    }
    const s = this.s
    if (this.next) {
      if (now >= s.deadline) this.next()
      return
    }
    if (s.phase === 'choose' && now >= s.deadline) return this.begin(this.autoGame(), true)
    if (s.phase === 'play') {
      if (s.game === 2 && this.g.caller && now >= s.deadline) {
        this.records.get(this.g.caller).passes[2]++
        return this.g.advance()
      }
      if (s.game !== 2 || !this.g.caller) {
        const late = this.active.filter((p) => s.prompts[p.id] && now > s.deadline + this.grace(p))
        if (late.length && ['line', 'floor'].includes(this.g.stage)) {
          s.curPid = null
          return games[s.game].onInput(this, late[0], pick(s.prompts[late[0].id])[0])
        }
        if (late.length && s.game === 4) {
          if (this.g.stage === 'place') {
            for (const p of shuffle(late))
              for (const [side] of s.prompts[p.id]) games[4].onInput(this, p, side)
            return
          }
          // A missed cue advances the hand. Only the target floor decides the loser.
          s.curPid = null
          return games[4].onInput(this, late[0], 'hand')
        }
        if (late.length && s.game === 7) return this.lose(pick(late), this.g.step + '박을 놓쳤어요')
        if (late.length) return this.lose(pick(late), '시간 초과')
      }
    }
    for (const [id, t] of Object.entries(this.actions)) {
      if (now >= t && this.actions[id] === t && !this.rearm) this.bot(this.player(id))
    }
  }
  snapshot() {
    const s = this.s
    this.dirty = false
    return {
      ...s,
      now: this.now,
      answer: this.correct,
      warning:
        s.game === 2 && s.phase === 'play'
          ? Object.keys(this.actions).filter((id) => this.actions[id] - this.now < 370)
          : [],
    }
  }
}
