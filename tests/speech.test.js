import test from 'node:test'
import assert from 'node:assert/strict'
import {feature, match, Listener, vocabulary, resolveSpeech} from '../static/speech.js'

function choices(game,g={},opts=[['x','x']]){
 return vocabulary({game,g,phase:'play',prompts:{me:opts}},'me')
}

test('one voice vocabulary per active prompt, no hints from hidden answers',()=>{
 assert.deepEqual(choices(0),[['hit','딸기']])
 assert.deepEqual(choices(1,{},[['p1','가을'],['p2','하늘']]),[['p1','1번'],['p2','2번']])
 assert.deepEqual(choices(2,{number:3}),[['call','3']])
 assert.deepEqual(choices(3,{},[['사과','사과'],['사전','사전']]),[['사과','사과'],['사전','사전']])
 assert.deepEqual(choices(4,{stage:'count',count:5}),[['hand','6층']])
 assert.deepEqual(choices(4,{stage:'place'},[['right','손']]),[['right','오른손']])
 assert.deepEqual(choices(5,{},[['3','세모']]),[['3','세모']])
 assert.deepEqual(choices(6,{},[['1호선','1호선']]),[['1호선','1호선']])
 assert.deepEqual(choices(7,{step:4},[['p1','A']]),[['p1','바니바니']])
 assert.deepEqual(choices(8,{count:9}),[['0','9']])
 assert.deepEqual(choices(9,{},[['2','9 · 10']]),[['2','9 10']])
 assert.deepEqual(choices(0,{},[]),[])
})
test('reject a rival command, identical alternatives and very short sounds',()=>{
 const a=Array.from({length:12},()=>Float32Array.from({length:12},(_,i)=>+(i===1)))
 const b=a.map(row=>row.slice().reverse())
 const bank=new Map([['딸기',[a]],['당근당근',[b]]])
 assert.equal(match(a,choices(0),bank).key,'hit')
 assert.equal(match(b,choices(0),bank),undefined)
 assert.equal(match(a.slice(0,3),choices(0),bank),undefined)
 assert.equal(match(a,[['a','딸기'],['b','딸기']],bank),undefined)
})
test('microphone noise and partial words cannot carry over to the next turn',()=>{
 const l=new Listener(),block=new Float32Array(768)
 l.bank=new Map()
 l.focus(1,choices(0),0)
 for(let i=0;i<15;i++)l.push(block,0,i)
 assert.equal(l.rows.length,0)
 l.push(block,.08,16)
 assert.equal(l.rows.length,1)
 l.focus(2,[],0)
 assert.equal(l.rows.length,0)
 assert.equal(l.result,null)
 assert.ok(feature(block).every(Number.isFinite))
})
test('a late model cannot replace a submitted answer or cross a turn',()=>{
 const l=new Listener()
 l.game=5
 l.result={time:1,id:1,pending:true,answer:{key:'2'}}
 assert.equal(l.read(1.05,300),undefined)
 assert.equal(l.read(1.08,65).answer.key,'2')
 assert.equal(l.read(1.11,35),undefined)
 l.result={time:2,id:2,pending:true}
 l.focus(3,[],5)
 assert.equal(l.read(2.11,70),undefined)
})
test('a stalled model falls back to local word matching and discards stale audio',()=>{
 const l=new Listener()
 l.game=3
 l.result={time:1,id:3,pending:true,answer:{word:'감자'}}
 assert.equal(l.read(1.49,1200).answer.word,'감자')
 l.result={time:2,id:4,pending:true}
 assert.equal(l.read(3,600),undefined)
})
test('a clear acoustic lead beats a conflicting forced transcript for either option',()=>{
  for(const [word,other] of [['현실','가수'],['가수','현실']]){
    const answer={key:word,word,cost:.39}
    const ranked=[answer,{key:other,word:other,cost:.53}]
    assert.equal(resolveSpeech({ranked,answer},{word:other,cost:1}),answer)
  }
})
test('conflicting weak evidence cannot force an unrelated option',()=>{
  const ranked=[{word:'현실',cost:.51},{word:'가수',cost:.59}]
  assert.equal(resolveSpeech({ranked,answer:ranked[0]},{word:'가수',cost:1}),undefined)
  assert.equal(resolveSpeech({ranked},{word:'두모',cost:1}),undefined)
  assert.equal(resolveSpeech({ranked},{word:'현실',cost:1}),ranked[0])
})
test('Whisper can resolve a close tie only with sufficient acoustic evidence',()=>{
  const ranked=[{word:'고수',cost:.39},{word:'가수',cost:.4}]
  assert.equal(resolveSpeech({ranked},{word:'가수',cost:1}),ranked[1])
  assert.equal(resolveSpeech({ranked},{word:'가수',cost:5}),undefined)
  assert.equal(resolveSpeech({ranked:[{word:'가수',cost:.9}]},{word:'가수',cost:0}),undefined)
})
test('a brief clap survives trailing silence only in its original turn',()=>{
  const l=new Listener(), block=new Float32Array(768)
  l.bank=new Map()
  l.focus(1,choices(0),0)
  l.clap=1
  for(let i=0;i<6;i++)l.push(block,i<3 ? .1 : 0,1+i*.016)
  assert.equal(l.clap,1)
  assert.equal(l.result,null)
  l.focus(2,choices(0),0)
  assert.equal(l.clap,null)
})
