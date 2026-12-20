import test from 'node:test'
import assert from 'node:assert/strict'
import { Engine } from '../static/engine.js'
import { items, roles, names } from '../static/data.js'
import { lines } from '../static/stations.js'
import { words } from '../static/wordbank.js'
const players = roles.map(([name], role) => ({ id: 'p' + role, name, role }))
const create = (n = 4) => new Engine(players.slice(0, n), 1, 'solo', 0)
function answer(e, id, v, seq = e.s.seq) {
  return e.input(id, { seq, v: String(v), kind: 'play' })
}
function advance(e) {
  e.tick(e.s.deadline + 1)
}
function first(i, n) {
  const e = create(n)
  assert.ok(answer(e, 'p0', i))
  if (i === 6) answer(e, 'p0', '2호선')
  advance(e)
  assert.equal(e.s.phase, 'play')
  return e
}
test('every game reaches penalty, pays survivors and rotates proposal', () => {
  for (let i = 0; i < 10; i++) {
    const e = first(i)
    do advance(e)
    while (i === 4 && e.s.phase !== 'result')
    assert.equal(e.s.phase, 'result', names[i])
    const p = e.player(e.s.lastLoser)
    assert.equal(p.score, -5)
    for (const q of e.others(p)) assert.equal(q.score, q.id === e.s.previous ? 15 : 10)
    advance(e)
    assert.equal(e.s.proposer, p.id)
    assert.equal(e.s.phase, 'choose')
  }
})
test('all 6 roles, recovery, immediate KO and shield transfer', () => {
  const e = create(6),
    [a, b, c, d, h, f] = e.active
  e.shot(a)
  e.shot(c)
  e.shot(f)
  e.tick(1000)
  assert.equal(a.drunk, 25.8)
  assert.equal(c.drunk, 16.6)
  assert.equal(f.hp, 105)
  f.bag.push(1)
  assert.ok(e.use(f, 0))
  assert.equal(f.hp, 110)
  assert.ok(e.input(a.id, { kind: 'skill', to: b.id }))
  assert.equal(e.input(a.id, { kind: 'skill', to: c.id }), false)
  b.hp = 1
  e.lose(a)
  assert.ok(b.ko)
  assert.equal(a.score, 30)
  assert.equal(e.s.phase, 'end')
  assert.equal(a.award.title, '흑기사 소환사')
  assert.equal(b.award.title, 'MT 첫차 귀가자')
  assert.equal(e.input(b.id, { kind: 'gift', to: h.id }), false)
  assert.equal(h.bag.length, 0)
  assert.equal(d.role, 3)
})
test('all items charge exact price and enforce bag limits', () => {
  for (let i = 0; i < items.length; i++) {
    const e = create(),
      p = e.active[0]
    p.score = items[i][1]
    p.hp = 10
    p.drunk = 55
    assert.ok(e.input(p.id, { kind: 'buy', i }))
    assert.equal(p.score, 0)
    assert.ok(!e.input(p.id, { kind: 'buy', i }))
    assert.ok(e.input(p.id, { kind: 'use', i: 0, to: 'p1' }))
    assert.equal(p.bag.length, 0)
  }
  const e = create(),
    p = e.active[0]
  p.score = 100
  for (let i = 0; i < 3; i++) assert.ok(e.buy(p, 0))
  assert.equal(e.buy(p, 0), false)
})
test('anti replay, turn order and score attribution', () => {
  const e = first(8),
    seq = e.s.seq
  assert.equal(e.s.curPid, 'p1')
  assert.ok(answer(e, 'p1', 0))
  assert.equal(e.s.curPid, null)
  assert.ok(!answer(e, 'p1', 0))
  advance(e)
  assert.ok(!answer(e, 'p2', 0, seq))
  assert.ok(answer(e, 'p2', 1))
  assert.equal(e.player('p1').score, 15)
})
test('timed rhythm and role bonuses', () => {
  const e = first(0)
  e.tick(e.s.start + e.g.beat * 3.6)
  assert.ok(answer(e, 'p1', 'hit'))
  assert.equal(e.s.phase, 'pause')
  advance(e)
  assert.equal(e.g.hits.length, 2)
  const g = first(5)
  assert.equal(g.g.open, 4 * g.g.beat - 0.5 * g.g.beat * 1.3)
  g.tick(g.s.start + 4 * g.g.beat)
  assert.ok(answer(g, 'p1', 3))
  assert.equal(g.s.lastLoser, 'p1')
})
test('quiz choices contain correct answer, no repeated solution', () => {
  for (const i of [3, 6]) {
    const e = first(i)
    for (let j = 0; j < 10; j++) {
      const a = e.s.prompts[e.s.curPid]
      assert.equal(a.length, 4)
      assert.equal(new Set(a.map((pair) => pair[0])).size, 4)
      const pool = (i === 3 ? words : lines)[e.g.key].split(' ')
      assert.deepEqual(
        a.filter(([v]) => pool.includes(v) && !e.g.used.includes(v)).map(([v]) => v),
        [e.correct],
      )
      assert.equal(a.filter(([v]) => e.g.used.includes(v)).length, j ? 1 : 0)
      assert.ok(a.every(([v]) => !e.g.used.includes(v) || e.g.used.slice(-5).includes(v)))
      assert.ok(!e.g.used.includes(e.correct))
      assert.ok(answer(e, e.s.curPid, e.correct))
      advance(e)
    }
  }
  for (const [initial, values] of Object.entries(words)) {
    for (const w of values.split(' '))
      assert.equal(
        [...w]
          .map((c) => 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'[Math.floor((c.charCodeAt() - 44032) / 588)])
          .join(''),
        initial,
      )
  }
})
test('simultaneous shout and two-sided support', () => {
  const e = first(2)
  answer(e, 'p0', 'call')
  answer(e, 'p1', 'call')
  assert.deepEqual(e.s.penalties, ['p1', 'p0'])
  const h = first(7)
  h.tick(h.s.start + 2 * h.g.beat)
  answer(h, 'p1', 'bunny')
  assert.equal(h.s.curPid, null)
  answer(h, 'p2', 'carrot')
  answer(h, 'p0', 'carrot')
  h.tick(h.s.start + 4 * h.g.beat)
  assert.ok(answer(h, 'p1', 'p3'))
  advance(h)
  assert.equal(h.s.curPid, 'p3')
})
test('death path, apartment stack and 31', () => {
  const d = first(1)
  for (let i = 0; i < 4; i++) answer(d, 'p' + i, 'p' + ((i + 1) % 4))
  while (d.s.phase === 'pause') {
    assert.equal(d.g.chain[d.s.event.by], d.s.event.id)
    advance(d)
  }
  assert.equal(d.s.lastLoser, 'p' + ((1 + d.g.goal) % 4))
  const e = first(4)
  const seq = e.s.seq
  const order = [1, 0, 3, 3, 1, 2, 0, 2].map((i) => 'p' + i)
  for (const id of order) {
    const side = e.g.stack.includes(id) ? 'left' : 'right'
    assert.ok(answer(e, id, side, seq))
    assert.ok(!answer(e, id, side, seq))
  }
  assert.deepEqual(e.g.stack, order)
  assert.deepEqual(
    e.g.placed,
    order.map((_, i) => e.now + 95 * i),
  )
  assert.equal(e.s.curPid, 'p0')
  assert.ok(!answer(e, 'p2', 10))
  assert.ok(!answer(e, 'p0', 31))
  assert.ok(answer(e, 'p0', 11))
  advance(e)
  const original = [...e.g.stack]
  assert.equal(original[0], 'p1')
  for (const p of e.active)
    assert.deepEqual(e.g.sides.filter((_, i) => original[i] === p.id).sort(), ['오른손', '왼손'].sort())
  while (e.s.phase === 'play') {
    const bottom = e.g.stack[0]
    assert.equal(e.s.curPid, bottom)
    assert.equal(e.s.prompts[bottom][0][1], '✋ 맨 위에 올리기')
    assert.ok(answer(e, bottom, 'hand'))
    assert.equal(e.g.stack.at(-1), bottom)
    assert.equal(e.g.movedAt, e.now)
    assert.equal(e.s.curPid, null)
    if (e.s.phase === 'pause') advance(e)
  }
  assert.equal(e.g.stack.length, 8)
  assert.equal(e.g.count, e.g.goal)
  assert.equal(e.s.lastLoser, original[(e.g.goal - 1) % 8])
  const b = first(9)
  for (let i = 0; i < 10; i++) {
    answer(b, b.s.curPid, 3)
    advance(b)
  }
  answer(b, b.s.curPid, 1)
  assert.equal(b.g.count, 31)
  assert.equal(b.s.phase, 'result')
})
test('proposal penalty, timeout, tempo cap, remote tolerance', () => {
  const e = create()
  advance(e)
  assert.equal(e.s.penalties.length, 1)
  const h = create()
  for (let i = 0; i < 2; i++) {
    answer(h, h.s.curPid, 5)
    if (i === 0) {
      advance(h)
      advance(h)
      advance(h)
    }
  }
  assert.match(h.s.notice, /노잼/)
  const a = first(8)
  a.player('p1').remote = true
  a.tick(a.s.deadline + 120)
  assert.ok(answer(a, 'p1', 0))
  a.s.round = 15
  a.choose(a.active[0])
  answer(a, 'p0', 1)
  assert.equal(a.s.tempo, 1.1)
  const b = first(8)
  for (let i = 1; i <= 12; i++) {
    answer(b, b.s.curPid, b.correct)
    advance(b)
    assert.equal(b.s.tempo, 1.1 * (1 + Math.min(0.6, i * 0.07)))
  }
  assert.ok(Math.abs(b.s.deadline - b.now - 1500 / 1.1) < 1e-6)
  advance(b)
  advance(b)
  answer(b, b.s.curPid, 9)
  assert.equal(b.s.tempo, 1.1)
  assert.equal(b.s.penalties.length, 0)
})
test('strawberry rejects residual presses until the next beat opens', () => {
  const e = first(0)
  e.tick(e.s.start + 4 * e.g.beat)
  answer(e, e.s.curPid, 'hit')
  advance(e)
  const actor = e.s.curPid
  e.tick(e.s.start + 3 * e.g.beat)
  answer(e, actor, 'hit')
  assert.equal(e.s.curPid, null)
  assert.ok(!answer(e, actor, 'hit'))
  e.tick(e.s.start + 4 * e.g.beat)
  assert.equal(e.s.curPid, actor)
  assert.ok(answer(e, actor, 'hit'))
})

test('tofu freely passes in either direction, skipping KO seats and moving the origin', () => {
  for (const [v, target] of [
    [1, 'p5'],
    [2, 'p0'],
    [4, 'p2'],
    [5, 'p4'],
  ]) {
    const e = create(6)
    answer(e, 'p0', 5)
    e.player('p3').ko = true
    advance(e)
    assert.equal(e.correct, null)
    assert.equal(e.g.target, undefined)
    const before = e.g.beat
    e.tick(e.s.start + 4 * before)
    assert.ok(answer(e, 'p1', v))
    assert.equal(e.s.event.by, 'p1')
    assert.equal(e.s.event.id, target)
    assert.equal(e.s.curPid, null)
    advance(e)
    assert.equal(e.s.curPid, target)
    assert.ok(e.g.beat < before)
    e.tick(e.s.start + 4 * e.g.beat)
    assert.ok(answer(e, target, 6 - v))
    advance(e)
    assert.equal(e.s.curPid, 'p1')
  }
  const duel = first(5, 2)
  duel.tick(duel.s.start + 4 * duel.g.beat)
  assert.ok(answer(duel, 'p1', 5))
  assert.equal(duel.s.lastLoser, 'p1')
})

test('one acceleration per group, not per supporter or beat', () => {
  const b = first(7)
  b.tick(b.s.start + 2 * b.g.beat)
  answer(b, 'p0', 'carrot')
  answer(b, 'p1', 'bunny')
  assert.equal(b.s.tempo, 1.1)
  answer(b, 'p2', 'carrot')
  assert.equal(b.s.tempo, 1.1)
  b.tick(b.s.start + 4 * b.g.beat)
  answer(b, 'p1', 'p2')
  advance(b)
  assert.equal(b.s.tempo, 1.1 * 1.07)
  const s = first(2)
  answer(s, 'p2', 'call')
  advance(s)
  assert.equal(s.s.tempo, 1.1 * 1.07)
  const a = first(4)
  advance(a)
  assert.equal(a.g.stack.length, 8)
  answer(a, 'p0', 8)
  advance(a)
  advance(a)
  assert.equal(a.g.count, 1)
  assert.equal(a.s.penalties.length, 0)
})

test('multiplayer waits for both renderers before starting the selection clock', () => {
  const roster = players.slice(0, 2)
  const e = new Engine(roster, 0, 'multi', 0)
  e.seated('p0')
  e.tick(4100)
  assert.equal(e.s.phase, 'pause')
  e.seated('p0')
  e.seated('wrong')
  e.tick(7000)
  assert.equal(e.s.phase, 'pause')
  e.seated('p1')
  e.tick(7200)
  assert.equal(e.s.phase, 'choose')
  assert.equal(e.s.deadline - e.now, 15000)
  const f = new Engine(roster, 0, 'multi', 0)
  f.tick(120000)
  assert.equal(f.s.phase, 'pause')
  assert.equal(f.s.g.loading, true)
  f.seated('p0')
  f.seated('p1')
  f.tick(125000)
  assert.equal(f.s.phase, 'choose')
  assert.equal(f.s.deadline, 140000)
})

test('bots can repeat for a penalty but cannot propose three identical games', (t) => {
  t.mock.method(Math, 'random', () => 0)
  for (let level = 0; level < 3; level++) {
    const e = new Engine(
      players.map((p) => ({ ...p, bot: true })),
      level,
      'solo',
      0,
    )
    const seen = new Set()
    for (let i = 0; i < 10; i++) {
      e.choose(e.active[0])
      e.tick(e.actions.p0)
      assert.ok(!seen.has(e.s.game))
      seen.add(e.s.game)
      const q = e.active[1]
      e.choose(q)
      e.tick(e.actions[q.id])
      assert.match(e.s.notice, /노잼/)
      assert.equal(e.s.lastLoser, q.id)
      q.drunk = 0
      q.hp = 100
    }
    assert.equal(seen.size, 10)
  }
  const e = create()
  answer(e, 'p0', 0)
  e.choose(e.player('p0'))
  advance(e)
  assert.notEqual(e.s.game, 0)
  assert.match(e.s.notice, /결정 장애/)
})

function playBerry(e, slots) {
  for (const slot of slots) {
    e.tick(e.s.start + slot * e.g.beat)
    const actor = e.s.curPid
    assert.ok(answer(e, actor, 'hit'))
    assert.equal(e.s.curPid, null)
    assert.ok(!answer(e, actor, 'hit'))
  }
  advance(e)
}
const patterns = [
  [4],
  [3, 4],
  [2, 3, 4],
  [1, 2, 3, 4],
  [1, 2, 3, 4, 8],
  [1, 2, 3, 4, 7, 8],
  [1, 2, 3, 4, 6, 7, 8],
  [1, 2, 3, 4, 5, 6, 7, 8],
]
test('strawberry rises to eight and falls to one with rests in the second bar', () => {
  const e = first(0)
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 7, 6, 5, 4, 3, 2, 1, 2]) {
    const slots = patterns[n - 1]
    assert.equal(e.g.slots, slots.at(-1))
    assert.deepEqual(
      e.g.hits.map((i) => i + 1),
      slots,
    )
    playBerry(e, slots)
    assert.equal(e.s.phase, 'play')
  }
})
test('strawberry five penalises pressing on the first rest', () => {
  const e = first(0)
  for (const slots of patterns.slice(0, 4)) playBerry(e, slots)
  const actor = e.s.curPid
  for (let i = 1; i <= 5; i++) {
    e.tick(e.s.start + i * e.g.beat)
    answer(e, actor, 'hit')
  }
  assert.equal(e.s.phase, 'result')
  assert.equal(e.s.lastLoser, actor)
})

test('tofu keeps five ordered options and only accepts the named player on beat four', () => {
  for (let level = 0; level < 3; level++) {
    const e = new Engine(players, level, 'solo', 0)
    answer(e, 'p0', 5)
    advance(e)
    assert.deepEqual(
      e.s.prompts.p1.map((x) => x[1]),
      ['한모', '두모', '세모', '네모', '다섯모'],
    )
    const v = 4
    e.tick(e.s.start + e.g.open - 1)
    assert.ok(!answer(e, 'p1', v))
    assert.equal(e.s.curPid, 'p1')
    e.tick(e.s.start + 4 * e.g.beat)
    assert.ok(!answer(e, 'p2', v))
    assert.ok(answer(e, 'p1', v))
    assert.equal(e.s.curPid, null)
    assert.ok(!answer(e, 'p1', v))
    advance(e)
    advance(e)
    assert.equal(e.s.phase, 'result')
  }
})

test('room speed scales all ten games once and preserves the proposal clock', () => {
  const roster = players.map((p) => ({ ...p, role: 0 }))
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' != ' + b)
  for (let game = 0; game < names.length; game++) {
    const times = [0, 1, 2].map((level) => {
      const e = new Engine(roster, level, 'solo', 0)
      assert.equal(e.s.deadline, 15000)
      answer(e, 'p0', game)
      if (game === 6) answer(e, 'p0', '3호선')
      advance(e)
      const time = [0, 5].includes(game) ? e.g.beat : e.s.deadline - e.s.start
      const rate = 1.1 * [0.85, 1, 1.2][level]
      near(e.s.tempo, rate)
      for (let i = 0; i < 12; i++) e.accelerate()
      near(e.s.tempo, rate * 1.6)
      near(e.ms(500, 400), 400 / rate)
      return time
    })
    near(times[0] * 0.85, times[1])
    near(times[2] * 1.2, times[1])
    if (game === 5) near(times[1] * 4, 2500 / 1.1)
  }
})

test('subway announces the proposer-selected line before starting the quiz clock', () => {
  const e = create()
  e.choose(e.player('p2'))
  answer(e, 'p2', 6)
  assert.equal(e.s.prompts.p2.length, 9)
  assert.ok(!answer(e, 'p0', '3호선'))
  assert.ok(answer(e, 'p2', '7호선'))
  assert.equal(e.g.key, '7호선')
  const { key, speaker } = e.snapshot().g
  assert.ok(Object.hasOwn(lines, key))
  assert.equal(speaker, 'p2')
  assert.equal(e.s.curPid, null)
  advance(e)
  for (let i = 0; i < 3; i++) {
    assert.equal(e.g.key, key)
    assert.ok(lines[key].split(' ').includes(e.correct))
    answer(e, e.s.curPid, e.correct)
    advance(e)
  }
})

test('a remote human KO ends the room after scoring both simultaneous penalties', () => {
  const e = new Engine(
    players.map((p, i) => ({ ...p, remote: i === 1, bot: i > 1 })),
    1,
    'multi',
    0,
  )
  advance(e)
  const [host, guest, bot, other] = e.active
  guest.drunk = 99
  e.lose([guest, bot], '동시에 1!', host)
  assert.equal(e.s.phase, 'end')
  assert.equal(guest.score, -5)
  assert.equal(bot.score, -5)
  assert.equal(host.score, 50)
  assert.equal(other.score, 10)
  assert.equal(e.s.curPid, null)
  assert.equal(e.next, null)
  assert.equal(host.award.title, '원샷 해결사')
  const frozen = JSON.stringify(e.snapshot())
  assert.equal(e.input(host.id, { kind: 'buy', i: 0 }), false)
  e.tick(50000)
  e.finish()
  assert.equal(JSON.stringify(e.snapshot()), frozen)
})
test('a bot KO still gives one gift and lets other seats continue', () => {
  const e = new Engine(
    players.slice(0, 4).map((p, i) => ({ ...p, bot: i === 1 })),
    1,
    'solo',
    0,
  )
  const b = e.player('p1')
  b.hp = 1
  e.lose(b)
  assert.equal(e.s.phase, 'result')
  assert.equal(e.active.flatMap((p) => p.bag).length, 1)
  advance(e)
  assert.equal(e.s.phase, 'choose')
  assert.equal(e.s.curPid, 'p2')
})
test('a fatal repeat or decision timeout cannot start another game', () => {
  for (const timeout of [true, false]) {
    const e = create()
    e.s.game = 5
    e.player('p0').hp = 1
    if (timeout) advance(e)
    else answer(e, 'p0', 5)
    assert.equal(e.s.phase, 'end')
    assert.equal(e.s.g.chant, undefined)
    assert.equal(e.next, null)
    assert.equal(e.s.players[0].score, -5)
  }
})
test('manual settlement awards actual successful tofu passes once per turn', () => {
  const e = first(5)
  for (const [id, v] of [
    ['p1', 4],
    ['p2', 2],
    ['p1', 4],
  ]) {
    e.tick(e.s.start + 4 * e.g.beat)
    assert.ok(answer(e, id, v))
    advance(e)
  }
  e.finish()
  assert.deepEqual(e.player('p1').award, { title: '두부 공장장', reason: '두부 성공 2회' })
  assert.equal(new Set(e.s.players.map((p) => p.award.title)).size, 4)
})

test('bunny and neighbors choose roles on beat two and pass only on beat four', () => {
  for (const n of [2, 3, 6]) {
    const e = first(7, n)
    const { start, seq } = e.s
    const beat = e.g.beat
    assert.equal(Object.keys(e.s.prompts).length, Math.min(n, 3))
    for (const opts of Object.values(e.s.prompts))
      assert.deepEqual(
        opts.map((o) => o[0]),
        ['bunny', 'carrot'],
      )
    e.tick(start + e.g.open - 1)
    assert.ok(!answer(e, 'p1', 'bunny'))
    e.tick(start + beat * 2)
    assert.ok(answer(e, 'p0', 'carrot'))
    assert.ok(!answer(e, 'p0', 'carrot'))
    assert.ok(answer(e, 'p1', 'bunny'))
    if (n > 2) assert.ok(answer(e, 'p2', 'carrot'))
    assert.equal(e.g.step, 4)
    assert.equal(e.s.start, start)
    assert.ok(!answer(e, 'p1', 'p0'))
    e.tick(start + beat * 4)
    assert.ok(!answer(e, 'p1', 'p0', seq))
    assert.ok(!answer(e, 'p1', 'p1'))
    assert.ok(answer(e, 'p1', 'p0'))
    assert.equal(e.s.curPid, null)
    advance(e)
    assert.equal(e.g.bunny, 'p0')
    assert.ok(e.g.beat < beat)
    assert.ok(e.s.prompts['p' + (n - 1)])
  }
})
test('wrong role, late support, and missed pass penalize the responsible player', () => {
  for (const [id, v] of [
    ['p1', 'carrot'],
    ['p0', 'bunny'],
    ['p2', 'bunny'],
  ]) {
    const e = first(7)
    e.tick(e.s.start + 2 * e.g.beat)
    assert.ok(answer(e, id, v))
    assert.equal(e.s.lastLoser, id)
  }
  for (const missed of [2, 4]) {
    const e = first(7)
    e.tick(e.s.start + 2 * e.g.beat)
    answer(e, 'p1', 'bunny')
    answer(e, 'p2', 'carrot')
    if (missed === 4) answer(e, 'p0', 'carrot')
    advance(e)
    assert.equal(e.s.lastLoser, missed === 4 ? 'p1' : 'p0')
    assert.match(e.s.notice, new RegExp(missed + '박'))
  }
})

test('bot strawberry speaks four times, rests for three beats and speaks on eight', () => {
  const e = first(0)
  const p = e.player('p1')
  // Play four normal turns before enabling the bot on the five-hit pattern.
  for (let i = 1; i <= 4; i++) {
    const who = e.s.curPid
    for (const slot of e.g.pattern) {
      e.tick(e.s.start + (slot + 1) * e.g.beat)
      assert.ok(answer(e, who, 'hit'))
    }
    advance(e)
  }
  assert.equal(e.s.curPid, p.id)
  assert.equal(e.s.calls.length, 0)
  const { start } = e.s,
    beat = e.g.beat
  p.bot = true
  for (let i = 1; i <= 8; i++) {
    e.actions = {}
    e.tick(start + i * beat)
    if (i <= 4 || i === 8) assert.ok(answer(e, p.id, 'hit'))
    assert.equal(e.s.calls.length, i === 8 ? 5 : Math.min(i, 4))
    assert.equal(e.g.answers[p.id].at, start + (i === 8 ? i : Math.min(i, 4)) * beat)
    assert.equal(e.g.answers[p.id].beat, beat)
  }
  assert.deepEqual(
    e.s.calls.map((c) => c.at),
    [1, 2, 3, 4, 8].map((i) => start + i * beat),
  )
  assert.ok(e.s.calls.every((c) => c.keys[0] === '1berry'))
})
test('bot calls match accepted tofu numbers and simultaneous bunny voices', () => {
  for (let v = 1; v <= 5; v++) {
    const e = first(5, 6)
    e.player('p1').bot = true
    assert.ok(!answer(e, 'p1', v))
    assert.equal(e.s.calls.length, 0)
    e.tick(e.s.start + 4 * e.g.beat)
    assert.ok(answer(e, 'p1', v))
    assert.deepEqual(e.s.calls[0].keys, ['1' + v + 'mo'])
  }
  const e = first(7)
  for (const p of e.active) p.bot = true
  const start = e.s.start,
    beat = e.g.beat
  e.tick(start + beat * 2)
  answer(e, 'p1', 'bunny')
  answer(e, 'p0', 'carrot')
  answer(e, 'p2', 'carrot')
  e.actions = {}
  e.tick(start + beat * 4)
  answer(e, 'p1', 'p3')
  assert.deepEqual(
    e.snapshot().calls.map((c) => [c.keys[0], c.at]),
    ['1bunny', '0carrot', '2carrot', '1bunny'].map((k, i) => [k, start + beat * (i === 3 ? 4 : 2)]),
  )
})

test('remote proposer can complete the tower during latency grace and pick the first floor', () => {
  const e = create(3)
  const proposer = e.player('p2')
  proposer.remote = true
  e.choose(proposer)
  answer(e, 'p2', 4)
  advance(e)
  const seq = e.s.seq
  assert.ok(answer(e, 'p2', 'left'))
  advance(e)
  assert.equal(e.g.stack.length, 5)
  assert.ok(answer(e, 'p2', 'right', seq))
  assert.equal(e.s.curPid, 'p2')
  assert.ok(answer(e, 'p2', 1))
  advance(e)
  e.tick(e.s.deadline + e.grace(proposer) + 1)
  assert.equal(e.s.lastLoser, 'p2')
  assert.equal(e.g.count, 1)
})
test('no choice defaults to a valid subway line and floor without a penalty', () => {
  for (const game of [4, 6]) {
    const e = create()
    answer(e, 'p0', game)
    if (game === 4) {
      advance(e)
      advance(e)
    }
    advance(e)
    assert.equal(e.s.phase, 'pause')
    assert.equal(e.s.penalties.length, 0)
    if (game === 4) assert.ok(e.g.goal >= 1 && e.g.goal <= 30)
    else assert.ok(Object.hasOwn(lines, e.g.key))
  }
})

test('trainer gains 24 per shot with 110 HP, shield halves both penalties', () => {
  const e = create(6),
    p = e.player('p5')
  assert.equal(p.hp, 110)
  e.shot(p)
  assert.deepEqual([p.hp, p.drunk], [105, 24])
  p.shield = true
  e.shot(p)
  assert.deepEqual([p.hp, p.drunk], [102.5, 36])
})
test('the host picks a single non-penalized voice and reports a lead change or knight', () => {
  const e = first(8),
    [a, b, c, d] = e.active
  b.bot = c.bot = d.bot = true
  a.score = 23
  b.score = 22
  e.lose(a)
  assert.equal(e.s.event.highlight, b.name + ' · 1위 역전!')
  assert.equal(e.s.event.reply.at, e.now + 1440)
  assert.ok(e.s.event.reply.keys[0].endsWith('-2'))
  assert.equal(e.s.event.reply.id, b.id)
  advance(e)
  answer(e, a.id, 4)
  advance(e)
  a.knight = b.id
  e.lose(a)
  assert.ok(e.s.event.highlight.includes('흑기사'))
  assert.ok(!e.s.event.losers.includes(e.s.event.reply.id))
  assert.ok(e.s.event.reply.keys[0].endsWith('-3'))
})
test('role targeting respects allowed candidates and prior targeting', () => {
  const e = first(5, 6),
    [a, b, c, d, f, h] = e.active
  const ids = [b.id, c.id, h.id]
  h.score = 34
  b.score = 2
  c.score = 7
  assert.equal(e.targetFor(f, ids), h.id)
  assert.equal(e.targetFor(f, [b.id, c.id]), c.id)
  assert.equal(e.targetFor(c, [b.id, h.id]), b.id)
  e.g.rivals = { [a.id]: c.id }
  assert.equal(e.targetFor(a, ids), c.id)
  e.g.targets = { [b.id]: 1, [h.id]: 2 }
  assert.equal(e.targetFor(d, ids), c.id)
})

test('speech captures simultaneous players and the actual wrong choice, resets for the next game', () => {
  const e = first(7)
  assert.ok(!answer(e, 'p1', 'bunny'))
  assert.equal(e.g.answers, undefined)
  e.tick(e.g.hitAt)
  assert.ok(answer(e, 'p1', 'bunny'))
  assert.ok(answer(e, 'p0', 'carrot'))
  assert.ok(answer(e, 'p2', 'bunny'))
  assert.equal(e.s.phase, 'result')
  assert.deepEqual(
    Object.values(e.g.answers).map((a) => a.text),
    ['바니바니!', '당근당근!', '바니바니!'],
  )
  advance(e)
  assert.equal(e.g.answers, undefined)
})
test('speech reflects the numbered floor, quiz choice and actual numbers called', () => {
  const a = first(4)
  assert.ok(answer(a, 'p2', 'right'))
  assert.equal(a.g.answers.p2.text, '오른손!')
  advance(a)
  assert.equal(Object.keys(a.g.answers).length, 1)
  answer(a, 'p0', 7)
  assert.equal(a.g.answers.p0.text, '7층')
  advance(a)
  answer(a, 'p2', 'hand')
  assert.equal(a.g.answers.p2.text, '1층!')
  for (const game of [3, 6]) {
    const q = first(game)
    const wrong = q.s.prompts.p1.find(([v]) => v !== q.correct)[0]
    assert.ok(answer(q, 'p1', wrong))
    assert.equal(q.g.answers.p1.text, wrong)
  }
  const b = first(9)
  answer(b, 'p1', 3)
  assert.equal(b.g.answers.p1.text, '1 · 2 · 3')
})
test('bot speech and audio share a timestamp on the fourth tofu beat', () => {
  const e = first(5)
  e.player('p1').bot = true
  e.tick(e.s.start + 4 * e.g.beat - 100)
  assert.ok(answer(e, 'p1', 2))
  assert.equal(e.g.answers.p1.text, '두모')
  assert.equal(e.g.answers.p1.at, e.s.calls[0].at)
})

test('room creation never spends a solo turn or penalizes a slow participant', () => {
  const e = new Engine(players.slice(0,2).map((p,i)=>({...p,bot:i>0})),0,'solo',0,true)
  e.tick(180000)
  assert.equal(e.s.g.loading,true)
  assert.equal(answer(e,'p0','0'),false)
  e.seated('p0')
  e.tick(180001)
  assert.equal(e.s.phase,'choose')
  assert.equal(e.s.deadline-e.now,15000)
  assert.equal(e.player('p0').drunk,0)
  const f = new Engine(players.slice(0,3),1,'multi',0)
  f.seated('p0')
  f.leave('p1')
  f.tick(60000)
  assert.deepEqual(f.g.waiting,['p2'])
  f.seated('p2')
  f.tick(60001)
  assert.equal(f.s.phase,'choose')
})
