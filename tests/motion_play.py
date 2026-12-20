"""Feed actual browser MediaStreams with controlled video frames and PCM."""
from browser import act, door, errors, page, shot, sync_playwright

with sync_playwright() as pw:
    b = pw.chromium.launch(args=["--no-sandbox", "--enable-unsafe-swiftshader"])
    p = page(b,1280,720,True)
    p.evaluate("""()=>{
      const c=document.createElement('canvas'),x=c.getContext('2d')
      c.width=128;c.height=80
      window.hand=(pos)=>{
        x.fillStyle='black';x.fillRect(0,0,128,80)
        x.fillStyle='white'
        if(pos)x.fillRect(pos==='left'?95:10,32,20,32)
      }
      hand()
      window.videoFeed=c.captureStream(24)
      navigator.mediaDevices.getUserMedia=async opts=>{
        if(opts.video)return videoFeed
        const ac=new AudioContext(),dest=ac.createMediaStreamDestination()
        await ac.resume()
        window.clap=()=>{
          const pulse=ac.createBufferSource()
          pulse.buffer=ac.createBuffer(1,Math.floor(ac.sampleRate*.045),ac.sampleRate)
          const d=pulse.buffer.getChannelData(0)
          for(let i=0;i<d.length;i++)d[i]=Math.random()-.5
          pulse.connect(dest);pulse.start()
        }
        window.audioFeed=dest.stream
        return audioFeed
      }
      window.paint=setInterval(()=>hand(window.pose),40)
    }""")
    p.wait_for_function("document.querySelector('#nav .senseOpen').onclick !== null")
    p.click('#nav .senseOpen')
    for device in ['cam','mic']:
        p.click('#'+device)
        p.wait_for_selector('#'+device+'[aria-pressed=true]')
    p.wait_for_timeout(1100)
    p.click('#sense .primary')
    door(p,0)
    p.select_option('#count','1')
    act(p,'start')
    p.wait_for_selector('#answers button')
    p.evaluate("""()=>{
      const t=tableTest
      t.fixture();t.answer(4);t.next()
    }""")
    p.wait_for_selector('#senseHint')
    shot(p,'motion-apartment')
    for side,n in [('left',1),('right',2)]:
        p.evaluate('side=>window.pose=side',side)
        p.wait_for_function('n=>tableTest.e.g.stack.length===n',arg=n)
        assert p.evaluate('tableTest.e.g.sides.at(-1)') == ('왼손' if n==1 else '오른손')
    p.evaluate("""()=>{
      window.pose=null
      const t=tableTest,e=t.e
      e.choose(e.player('bot0'));e.begin(0);t.draw()
      t.next();if(e.s.curPid!=='me')throw Error('wrong seat')
      t.tick(e.s.start+e.g.beat*4)
    }""")
    p.wait_for_function("document.querySelector('#senseHint').textContent.includes('박자')")
    p.wait_for_timeout(400)
    p.evaluate('clap()')
    try:
        p.wait_for_function("tableTest.e.g.answers?.me?.text==='딸기!'", timeout=4500)
    except Exception:
        print(errors, p.evaluate('''()=>[tableTest.e.s.phase, tableTest.e.s.curPid,
           document.querySelector('#senseHint').textContent, document.querySelector('#reaction').textContent,
           document.querySelector('#mic').textContent,document.querySelector('#answers').innerText]'''))
        raise
    assert p.evaluate("tableTest.e.s.phase==='pause'")
    act(p,'leave')
    act(p,'home')
    assert p.evaluate("""[...audioFeed.getTracks(),...videoFeed.getTracks()].every(t=>t.readyState==='ended')""")
    p.evaluate('clearInterval(paint)')
    b.close()
    assert not errors,errors
    print('Camera left/right + microphone strawberry + track release OK')
