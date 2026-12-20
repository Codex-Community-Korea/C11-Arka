import { words } from './wordbank.js'
import { lines, decoys } from './stations.js'
import { pick, shuffle, hands, tofuOptions } from './data.js'

function game(start, onInput) {
  return {
    start,
    onInput,
    stop(e) {
      e.actions = {}
      e.next = null
      e.s.curPid = null
    },
  }
}
const options = (players) => players.map((p) => [p.id, p.name])
function strawberry(e, p) {
  const n = 8 - Math.abs(7 - (e.g.count % 14)),
    slots = n > 4 ? 8 : 4,
    beat = e.ms(680, 400)
  e.g.beat = beat
  e.g.slots = slots
  // Finish the first bar before resting at the beginning of the second.
  e.g.hits = Array.from({ length: n }, (_, i) => (n > 4 && i < 4 ? i : slots - n + i))
  e.g.pattern = [...e.g.hits]
  const extra = p.role === 1 ? 1.4 : 1
  const cue = n > 4 ? '4번 + 마지막 ' + (n - 4) + '번' : '마지막 ' + n + '번'
  e.turn(p, beat * slots + 340, '딸기 ' + n + '번 · ' + cue, [['hit', '🍓 딸기']], null)
  e.g.window = beat * 0.31 * extra
}
function berryHit(e, p, v, t) {
  const g = e.g,
    target = (g.hits[0] + 1) * g.beat
  if (Math.abs(t - target) > g.window * (p.calm ? 1.4 : 1)) return e.lose(p, '박자를 놓쳤어요')
  g.hits.shift()
  if (g.hits.length) e.again(p, 'clap')
  else {
    g.count++
    e.pass(p, strawberry)
  }
}
function death(e, p) {
  e.g.goal = 3 + Math.floor(Math.random() * 12)
  e.g.chain = {}
  e.group(e.active, e.ms(5000, 2400), '모두 지목! 목표 ' + e.g.goal + '번째', (q) => options(e.others(q)))
  e.g.first = p.id
}
function point(e, p, v) {
  e.g.chain[p.id] = v
  e.done(p, 'point', v)
  if (Object.keys(e.s.prompts).length) return
  let i = 0,
    id = e.g.first
  const step = () => {
    const prev = e.player(id)
    id = e.g.chain[id]
    if (i > 0) e.accelerate()
    i++
    e.s.focus = id
    e.s.title = i + ' / ' + e.g.goal + '  ·  ' + prev.name + ' → ' + e.player(id).name
    e.event('point', id)
    e.s.event.by = prev.id
    e.wait(e.ms(300, 180), () => (i === e.g.goal ? e.lose(e.player(id), '지목 당첨', prev) : step()))
  }
  step()
}
function sense(e) {
  const g = e.g
  g.waiting = e.active.map((p) => p.id)
  g.number = 1
  const call = () =>
    e.group(
      g.waiting.map((id) => e.player(id)),
      e.ms(4300, 1900),
      '눈치껏 외쳐요',
      () => [['call', g.number + ' !']],
    )
  g.advance = () => {
    if (g.waiting.length === 1) return e.lose(e.player(g.waiting[0]), '마지막 한 명', e.player(g.caller))
    e.accelerate()
    g.number++
    g.caller = null
    call()
  }
  call()
}
function shout(e, p) {
  const g = e.g
  if (g.caller) return e.lose([p, e.player(g.caller)], '동시에 ' + g.number + '!')
  g.caller = p.id
  g.waiting = g.waiting.filter((id) => id !== p.id)
  e.done(p, 'clap')
  e.s.title = p.name + ' · ' + g.number + '!'
  e.s.deadline = e.now + e.ms(320, 220)
}
function quiz(e, p) {
  const g = e.g,
    train = e.s.game === 6,
    bank = train ? lines : words
  if (!g.key) g.key = pick(Object.keys(bank))
  const pool = bank[g.key].split(' '),
    fresh = pool.filter((w) => !g.used.includes(w))
  if (!fresh.length) return e.lose(p, '남은 답이 없어요')
  const answer = pick(fresh),
    old = shuffle(g.used.slice(-5)).slice(0, 1)
  const other = train ? decoys : Object.values(bank).join(' ').split(' ')
  const traps = shuffle([...new Set(other.filter((w) => !pool.includes(w)))]).slice(0, 3 - old.length)
  e.turn(
    p,
    e.ms(train ? 3000 : 6000, train ? 1550 : 2700),
    g.key + ' · ' + (train ? '다음 역은?' : '맞는 단어는?'),
    shuffle([answer, ...old, ...traps]).map((w) => [w, w]),
    answer,
  )
}
function quizInput(e, p, v) {
  if (e.g.stage === 'line') {
    e.g.key = v
    e.g.stage = 'quiz'
    return e.intro()
  }
  if (v !== e.correct)
    return e.lose(p, (e.g.used.includes(v) ? '이미 나왔어요' : '오답') + ' · 정답 ' + e.correct)
  e.g.used.push(v)
  e.pass(p, quiz)
}
function tower(e) {
  const g = e.g
  g.stage = 'place'
  g.sides = []
  g.placed = []
  g.total = e.active.length * 2
  e.group(e.active, e.ms(12000, 8000), '두 손을 올려요 · 0 / ' + g.total, () => hands)
}
function place(e, p, v) {
  const { s, g } = e
  g.placed.push(Math.max(e.now, (g.placed.at(-1) ?? -Infinity) + 95))
  g.stack.push(p.id)
  g.sides.push(v === 'left' ? '왼손' : '오른손')
  // Keep the same sequence for simultaneous submissions, consume each side once.
  const remaining = s.prompts[p.id].filter(([key]) => key !== v)
  if (remaining.length) {
    s.prompts[p.id] = remaining
    if (p.bot) e.actions[p.id] = e.now + 350 + Math.random() * 1400
  } else {
    delete s.prompts[p.id]
    delete e.actions[p.id]
  }
  e.event('clap', p.id)
  s.title = '손 쌓기 · ' + g.stack.length + ' / ' + g.total
  if (g.stack.length < g.total) return
  g.stage = 'floor'
  const proposer = e.player(s.proposer),
    chooser = proposer.ko ? e.right(proposer) : proposer
  e.turn(
    chooser,
    e.ms(12000, 8000),
    chooser.name + ' · 목표 층 선택',
    Array.from({ length: 30 }, (_, i) => [String(i + 1), i + 1 + '층']),
    null,
  )
}
function floorTurn(e) {
  const g = e.g
  const bottom = e.player(g.stack[0])
  e.turn(
    bottom,
    e.ms(2100, 900),
    g.count + 1 + '층 / 목표 ' + g.goal + '층 · ' + g.sides[0],
    [['hand', '✋ 맨 위에 올리기']],
    'hand',
  )
}
function stack(e, p, v) {
  const g = e.g
  if (g.stage === 'place') return place(e, p, v)
  if (g.stage === 'floor') {
    g.goal = Number(v)
    g.stage = 'count'
    e.s.title = p.name + ' · 목표 ' + v + '층!'
    e.s.notice = e.s.title
    e.event('good', p.id)
    return e.wait(Math.max(1100, g.placed.at(-1) + 430 - e.now), () => {
      e.s.notice = ''
      floorTurn(e)
    })
  }
  g.movedAt = e.now
  g.placed.push(g.placed.shift())
  g.stack.push(g.stack.shift())
  g.sides.push(g.sides.shift())
  g.count++
  if (g.count === g.goal) return e.lose(p, g.goal + '층 도착 · ' + g.sides.at(-1))
  e.pass(p, floorTurn, 'clap', e.player(g.stack[0]))
}
function tofu(e, p) {
  const g = e.g
  g.beat = e.ms(625, 390)
  const hit = 4 * g.beat
  const tolerance = Math.max(200, g.beat * 0.5) * (p.role === 1 ? 1.3 : 1)
  g.open = hit - tolerance
  e.turn(p, hit + tolerance, '다음 사람을 골라요 · 몇 모?', tofuOptions, null)
}
function move(e, p, v) {
  if (v === '3') return e.lose(p, '3모 셀프 원샷', null)
  const to = e.right(p, Number(v) - 3)
  if (to === p) return e.lose(p, '돌고 돌아 내 자리 · 셀프 원샷', null)
  e.g.count++
  e.pass(p, tofu, 'point', to)
}
function bunny(e, p) {
  const g = e.g
  const near = [...new Set([e.right(p), e.right(p, -1)])]
  g.bunny = p.id
  g.neighbors = near.map((q) => q.id)
  g.beat = e.ms(720, 450)
  g.origin = e.now
  g.slots = 4
  bunnyBeat(e, p, 2, [p, ...near])
}
function bunnyBeat(e, rabbit, beat, players) {
  const g = e.g
  g.step = beat
  const hit = beat * g.beat
  const window = g.beat * 0.48
  g.open = hit - window
  g.hitAt = g.origin + hit
  const send = beat === 4
  e.group(
    players,
    g.hitAt + window - e.now,
    rabbit.name + (send ? ' → 다음 토끼 지목' : ' · 바니바니!'),
    () =>
      send
        ? options(e.others(rabbit))
        : [
            ['bunny', '🐰 바니바니'],
            ['carrot', '🥕 당근당근'],
          ],
  )
  // The second prompt shares the first prompt's clock, even with late supporters.
  e.s.start = g.origin
  e.s.curPid = e.s.focus = rabbit.id
}
function hop(e, p, v) {
  const rabbit = e.player(e.g.bunny)
  if (e.g.step === 4) return e.pass(p, bunny, 'point', e.player(v))
  const self = p === rabbit
  if (v !== (self ? 'bunny' : 'carrot')) return e.lose(p, self ? '토끼는 바니바니!' : '양옆은 당근당근!')
  e.done(p, self ? 'good' : 'clap')
  if (!Object.keys(e.s.prompts).length) bunnyBeat(e, rabbit, 4, [rabbit])
}
function clap(e, p) {
  const number = ++e.g.count
  const n = String(number).match(/[369]/g)?.length || 0
  e.turn(
    p,
    e.ms(2400, 1050),
    '지금 숫자  ' + number,
    [
      ['0', String(number)],
      ['1', '👏 한 번'],
      ['2', '👏 두 번'],
      ['3', '👏 세 번'],
    ],
    String(n),
  )
}
function count(e, p, v) {
  if (v !== e.correct) return e.lose(p, '박수 ' + e.correct + '번이 정답!')
  e.pass(p, clap, v === '0' ? 'good' : 'clap')
}
function ice(e, p) {
  const n = e.g.count
  e.turn(
    p,
    e.ms(3900, 1850),
    '다음은 ' + (n + 1) + ' · 31을 피하세요',
    Array.from({ length: Math.min(3, 31 - n) }, (_, i) => [
      String(i + 1),
      Array.from({ length: i + 1 }, (_, j) => n + 1 + j).join(' · '),
    ]),
    null,
  )
}
function scoop(e, p, v) {
  e.g.count += Number(v)
  if (e.g.count === 31) return e.lose(p, '31을 외쳤어요')
  e.pass(p, ice)
}
export const games = [
  game(strawberry, berryHit),
  game(death, point),
  game(sense, shout),
  game(quiz, quizInput),
  game(tower, stack),
  game(tofu, move),
  game(quiz, quizInput),
  game(bunny, hop),
  game(clap, count),
  game(ice, scoop),
]
