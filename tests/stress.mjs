import { Engine } from '../static/engine.js'
const values = []
let seed = 47
Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
for (let k = 0; k < 500; k++) {
  let count = (k % 5) + 2
  let e = new Engine(
    Array.from({ length: count }, (_, i) => ({
      id: 'p' + i,
      name: 'Test' + i,
      role: (k + i) % 6,
      bot: true,
    })),
    k % 3,
    'solo',
    0,
  )
  let ticks = 0
  while (e.s.phase !== 'end' && ticks++ < 100000) {
    let next = Math.min(e.s.deadline + 1, ...Object.values(e.actions), e.rearm?.at || Infinity)
    e.tick(Math.max(e.now + 20, next))
    if (!e.s.players.every((p) => isFinite(p.hp + p.score + p.drunk))) throw Error('nan')
  }
  if (e.s.phase !== 'end') throw Error('stuck')
  values.push(e.s.round)
}
values.sort((a, b) => a - b)
if (values.at(-1) >= 1000) throw Error('one or more matches hit the safety cap')
console.log({
  runs: values.length,
  rounds: values.reduce((a, b) => a + b, 0),
  max: values.at(-1),
  median: values[250],
  caps: values.filter((x) => x === 1000).length,
})
