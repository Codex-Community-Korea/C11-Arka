// Sample roles without replacement and rotate difficulty equally over each three matches.
import { Engine } from '../static/engine.js'
import { items, roles, shuffle } from '../static/data.js'
let seed = 352
Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
const count = Number(process.argv[3] || 6)
const runs = Number(process.argv[2] || 1800)
if (!Number.isInteger(count) || count < 2 || count > 6 || !Number.isInteger(runs) || runs < 1)
  throw Error('Usage: node tests/balance.mjs [matches] [2-6]')
const totals = roles.map(() => ({ played: 0, lead: 0, alive: 0, score: 0 }))
const shop = items.map(() => ({ buy: 0, use: 0 }))
const lengths = [],
  tofu = []
class Match extends Engine {
  buy(p, i) {
    const ok = super.buy(p, i)
    if (ok) shop[i].buy++
    return ok
  }
  use(p, k, target) {
    const i = p.bag[k],
      ok = super.use(p, k, target)
    if (ok) shop[i].use++
    return ok
  }
  lose(...args) {
    if (this.s.game === 5) tofu.push((this.now - this.since) / 1000)
    super.lose(...args)
  }
  begin(...args) {
    this.since = this.now
    super.begin(...args)
  }
}
for (let i = 0; i < runs; i++) {
  const e = new Match(
    shuffle(roles.map(([name], role) => ({ id: 'p' + role, name, role, bot: true }))).slice(0, count),
    i % 3,
    'solo',
    0,
  )
  for (let t = 0; e.s.phase !== 'end'; t++) {
    if (t > 150000) throw Error('stalled')
    const next = Math.min(e.s.deadline + 1, ...Object.values(e.actions), e.rearm?.at || Infinity)
    e.tick(Math.max(e.now + 20, next))
  }
  const best = Math.max(...e.s.players.map((p) => p.score))
  const winners = e.s.players.filter((p) => p.score === best)
  for (const p of e.s.players) {
    const a = totals[p.role]
    if (p.score === best) a.lead += 1 / winners.length
    if (!p.ko) a.alive++
    a.played++
    a.score += p.score
  }
  lengths.push(e.s.round)
}
const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]
console.log({
  runs,
  medianRounds: median(lengths),
  medianTofuSeconds: median(tofu),
  maxRounds: lengths.at(-1),
})
console.table(
  totals.map((a, i) => ({
    role: roles[i][0],
    firstPct: +((a.lead * 100) / a.played).toFixed(1),
    alivePct: +((a.alive * 100) / a.played).toFixed(1),
    avgScore: Math.round(a.score / a.played),
  })),
)
console.table(shop.map((a, i) => ({ item: items[i][0], ...a })))
