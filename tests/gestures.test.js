import test from 'node:test'
import assert from 'node:assert/strict'
import { Vision, MotionInput, SoundGate, W, H } from '../static/gestures.js'
import { Engine } from "../static/engine.js"

function pixels(...rects) {
  const frame = new Uint8ClampedArray(W * H * 4)
  for (const [x,y,w,h] of rects)
    for (let i = y; i < y+h; i++)
      frame.fill(255, (i*W+x)*4, (i*W+x+w)*4)
  return frame
}
function calibrated() {
  const v = new Vision()
  for (let i=0;i<14;i++) assert.ok(v.scan(pixels(),i*40).calibrate)
  return v
}
test('one side, two hands high/low, standing, clap and exposure rejection',()=>{
  for (const [type,boxes] of [
    ['left',[[10,40,14,25]]], ['right',[[95,40,14,25]]],
    ['carrot',[[10,3,16,24],[94,45,16,24]]],
    ['carrot',[[10,45,16,24],[94,3,16,24]]]
  ]) {
    const v=calibrated()
    v.scan(pixels(...boxes),600)
    const f=v.scan(pixels(...boxes),650)
    assert.ok(f.edge)
    assert.equal(f.pose,type)
    assert.ok(!v.scan(pixels(...boxes),700).edge)
    assert.equal(!!v.scan(pixels([48,42,32,24]),750).clap,false)
  }
  const v=calibrated()
  assert.ok(!v.scan(pixels([48,0,28,18]),600).rise)
  assert.ok(v.scan(pixels([48,0,28,18]),640).rise)
  assert.ok(!v.scan(pixels([48,0,28,18]),680).rise)
  assert.deepEqual(v.scan(pixels([0,0,W,H]),700),{})
})
test('separated finger silhouettes over a palm',()=>{
  for(let n=1;n<=5;n++){
    const v=calibrated()
    const hand=pixels([4,35,36,20],...Array.from({length:n},(_,i)=>[6+7*i,17,4,18]))
    v.scan(hand,600)
    assert.equal(v.scan(hand,650).fingers,0)
    assert.equal(v.scan(hand,770).fingers,n===3?0:n)
    assert.equal(v.scan(hand,805).fingers,n)
  }
})
test('sound distinguishes a transient, ambient noise and sustained voice',()=>{
  const gate=new SoundGate()
  for(let i=0;i<20;i++) assert.equal(gate.sample(.012,.5,i*17),undefined)
  assert.equal(gate.sample(.23,.7,400),'clap')
  assert.equal(gate.sample(.43,.8,420),undefined)
  for(let i=0;i<4;i++) assert.equal(gate.sample(.18,.14,800+i*17),undefined)
  assert.equal(gate.sample(.18,.14,868),'voice')
})
test('369 aggregates counts, microphone has priority, no replay across turns',()=>{
  const m=new MotionInput()
  const s={game:8,phase:'play',seq:1,prompts:{me:[['1'],['2'],['3']]}}
  const send=(t,sound)=>m.update(s,'me',t,1800-t,t,{clap:true},sound,true)
  send(100,'clap');send(220);send(350,'clap')
  assert.equal(send(690),'2')
  assert.equal(send(700),undefined)
  s.seq++
  assert.equal(send(800),undefined)
})
test('ignore out-of-turn signals, enforce rhythm gates, require an actual gesture',()=>{
  const m=new MotionInput()
  const s={phase:'play',game:7,seq:0,g:{step:2,open:500},prompts:{me:[['bunny'],['carrot']]}}
  const send=(frame,t=600)=>m.update(s,'me',t,1000,t,frame)
  assert.equal(send({pose:'carrot',edge:true},300),undefined)
  assert.equal(send({pose:'carrot',edge:true}),'carrot')
  s.seq++;s.game=5;s.prompts.me=[['2']]
  assert.equal(send({fingers:2},300),undefined)
  assert.equal(send({fingers:2}),'2')
  s.seq++;s.game=2;s.prompts.me=[['call']]
  assert.equal(send({rise:true}),'call')
  s.seq++;s.game=4;s.g.stage='count';s.prompts.me=[['hand']]
  s.g.sides=['왼손']
  assert.equal(send({pose:'right',edge:true}),undefined)
  assert.equal(send({pose:'left',edge:true}),'hand')
  s.seq++;s.game=0;s.prompts.me=[['hit']]
  assert.equal(send({clap:true}),undefined)
  s.curPid='me'
  assert.equal(send({clap:true}),'hit')
})
test('moving both hands up and down is neither a carrot nor a squeeze',()=>{
  const v=calibrated()
  for (const [i,y] of [45,44,32,22,14,10,10,16,22,38,44,45].entries()) {
    const f=v.scan(pixels([15,y,18,20],[92,y,18,20]),600+i*45)
    assert.ok(!f.squeeze && f.pose!=='carrot' && !f.clap)
  }
})
test('clap requires both hands to come together, not just movement in the middle',()=>{
  const v=calibrated(), wide=[[5,42,20,25],[103,42,20,25]], center=[50,42,30,25]
  assert.ok(!v.scan(pixels(center),600).clap)
  v.scan(pixels(...wide),700)
  assert.ok(!v.scan(pixels(...wide,center),760).clap)
  assert.ok(v.scan(pixels(center),830).clap)
  assert.ok(!v.scan(pixels(center),880).clap)
})
test('two distinct grips for self, two more for left, center or right opponent',()=>{
  for(const [x,wanted] of [[30,'a'],[64,'b'],[98,'c']]){
    const m=new MotionInput(),v=calibrated()
    const s={seq:0,phase:'play',game:7,g:{step:2,open:700,beat:500},prompts:{me:[['bunny'],['carrot']]}}
    function pair(at,center,closed){
      const w=closed?10:16
      const f=v.scan(pixels([center-15-w/2,24,w,21],[center+15-w/2,24,w,21]),at+1000)
      return m.update(s,'me',at,2400-at,at,f)
    }
    for(const [base,center,answer] of [[0,64,'bunny'],[1000,x,wanted]]){
      assert.equal(pair(base+140,center,false),undefined)
      assert.equal(pair(base+320,center,true),undefined)
      assert.equal(pair(base+510,center,true),undefined)
      assert.equal(pair(base+630,center,false),undefined)
      assert.equal(pair(base+830,center,true),answer)
      assert.equal(pair(base+880,center,true),undefined)
      s.seq++;s.g.step=4;s.g.open=1700;s.prompts.me=[['a'],['b'],['c']]
    }
  }
})
test('gesture inputs accepted by the live engine across all levels, first pair cannot select a target',()=>{
  for(const level of [0,1,2]){
    const players=['A','B','C'].map((id,role)=>({id,role,name:id}))
    const e=new Engine(players,level,'solo',0)
    const play=(id,v)=>e.input(id,{kind:'play',seq:e.s.seq,v})
    play('A','7')
    e.tick(e.s.deadline+1)
    const start=e.s.start, beat=e.g.beat
    const m=new MotionInput()
    const grip=(i,aim)=>{
      e.tick(start+i*beat)
      return m.update(e.s,'B',e.now-start,e.s.deadline-e.now,e.now,{squeeze:true,aim})
    }
    assert.equal(grip(1,.5),undefined)
    assert.ok(play('B',grip(2,.5)))
    assert.ok(play('A','carrot') && play('C','carrot'))
    assert.equal(e.g.step,4)
    assert.equal(grip(3,.92),undefined)
    const target=grip(4,.92)
    assert.equal(target,'C')
    assert.ok(play('B',target))
    e.tick(e.s.deadline+1)
    assert.equal(e.g.bunny,'C')
  }
})
