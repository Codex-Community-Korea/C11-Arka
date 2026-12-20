from browser import *
with sync_playwright() as pw:
 b=pw.chromium.launch(args=['--no-sandbox','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'])
 p=page(b,844,390,True)
 p.set_default_timeout(55000)

 p.evaluate("""async()=>{
 const a=new AudioContext(),out=a.createMediaStreamDestination()
 navigator.mediaDevices.getUserMedia=async()=>out.stream
 const ix=await (await fetch('/static/calls.json')).json()
 const buf={}
 for(const pack of ['calls','words','stations']) buf[pack]=await a.decodeAudioData(await (await fetch('/static/sounds/'+pack+'.mp3')).arrayBuffer())
 window.say=(keys,pack='calls')=>{
   let when=a.currentTime+.05
   for(const key of keys){
    let src=a.createBufferSource()
    src.buffer=buf[pack];src.connect(out)
    src.start(when,...ix[pack][key]);when+=ix[pack][key][1]+.08
   }
 }
 }""")
 p.click('#nav .senseOpen');p.click('#mic');p.wait_for_selector('#mic[aria-pressed=true]')
 p.wait_for_function("!document.querySelector('#sampleVoice').disabled")
 p.wait_for_function("document.querySelector('#micTip').textContent.includes('Whisper 준비 완료')",timeout=15000)
 p.wait_for_timeout(500);p.click('#sense .primary');door(p,1);p.select_option('#count','1');act(p,'start')
 p.wait_for_selector('#answers.games button')
 p.evaluate("tableTest.fixture()")
 for g,num in [(0,1),(5,1),(5,2),(5,4),(5,5),(9,1),(9,2),(9,3),(7,1),(3,1),(6,1),(8,1),(2,1),(5,3)]:
  result=p.evaluate("""g=>{
  const t=tableTest,e=t.e
  e.s.game=-1;e.choose(e.player('bot0'));e.begin(g);t.draw()
  if(g===6){e.input('bot0',{kind:'play',seq:e.s.seq,v:'2호선'});t.draw()}
  const random=Math.random
  if(g===3||g===6)Math.random=()=>.12
  try{t.next()}finally{Math.random=random}
  if([0,5,7].includes(g))t.tick(e.s.start+e.g.beat*(g===7?2:4))
  return [e.correct,e.s.seq,e.s.prompts.me]
  }""",g)
  p.wait_for_function("document.querySelector('#senseHint').offsetWidth>0")
  p.wait_for_timeout(670)
  key={0:'1berry',5:f'1{num}mo',3:result[0],6:result[0],2:'1',8:'1',9:'1',7:'1bunny'}[g]
  keys=[str(i+1) for i in range(num)] if g==9 else [key]
  print("test",g,keys,flush=True)
  p.evaluate('a=>say(...a)',[keys,{3:'words',6:'stations'}.get(g,'calls')])
  p.wait_for_function("g=>tableTest.e.g.answers?.me?.seq===g",arg=result[1],timeout=5500)
  answer=p.evaluate("tableTest.e.g.answers.me.text")
  want={0:'딸기!',5:['','한모','두모','세모','네모','다섯모'][num],3:key,6:key,2:'1!',8:'1',9:' · '.join(keys),7:'바니바니!'}[g]
  print(g,keys,answer,flush=True)
  assert answer==want,(g,answer,want)
 assert not errors,errors
 b.close()
