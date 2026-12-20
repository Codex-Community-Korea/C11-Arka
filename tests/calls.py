"""Check real Web Audio scheduling without writing to the leaderboard."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(args=["--enable-unsafe-swiftshader"])
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("response", lambda r: errors.append(r.url) if r.status >= 400 else None)
    page.goto(os.environ.get("BASE", "http://127.0.0.1:8641"))
    page.evaluate("""async()=>{
      const a=await import('/static/audio.js')
      const index=await (await fetch('/static/calls.json')).json()
      window.played=[]
      const start=AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start=function(t,offset){
        if(this.buffer.duration>25 && offset!=null)played.push({t,offset,rate:this.playbackRate.value})
        return start.apply(this,arguments)
      }
      a.unlock()
      const wait=ms=>new Promise(done=>setTimeout(done,ms))
      const s={round:1,phase:'play',game:7,players:[{id:'me'},{id:'b',role:0,bot:true},{id:'c',role:2,bot:true}],calls:[]}
      const sync=()=>a.syncCalls(s,'me',100)
      const call=(num,id,k)=>({num,id,beat:460,keys:[k],at:100})
      await wait(900)
      s.calls=[call(1,'b','0bunny'),call(2,'c','2carrot')]
      sync();sync()
      await wait(100)
      if(played.length!==2 || played[0].offset!==index.calls['0bunny'][0] ||
        played[1].offset!==index.calls['2carrot'][0])throw Error('simultaneous calls')
      let mouth=0
      for(let i=0;i<8;i++){mouth+=a.callEnvelope('b');await wait(16)}
      if(!mouth || a.callEnvelope('me'))throw Error('lip sync')
      for(const [game,pack,key] of [[0,'calls','5berry'],[5,'calls','34mo'],[3,'words','박수'],[6,'stations','서울역']]){
        s.game=game;s.round++;s.calls=[];sync()
        if(pack!=='calls')await wait(1250)
        s.calls=[call(s.round+2,'b',key)]
        sync();await wait(120)
        if(played.at(-1).offset!==index[pack][key][0])throw Error(key)
      }
      s.phase='result'
      s.event={num:10,reply:{id:'b',at:100,keys:['0-3']}}
      sync();sync();await wait(125)
      if(played.length!==7||played.at(-1).offset!==index.replies['0-3'][0])throw Error('reaction')
      s.event={num:11,reply:{id:'c',at:100,keys:['2-1']}}
      a.toggle();s.calls=[call(99,'c','서울역')];sync();await wait(70)
      if(played.length!==7)throw Error('mute')
      a.stopCalls()
    }""")
    print("Web Audio OK", page.evaluate("played.length"), errors)
    assert not errors
    browser.close()
