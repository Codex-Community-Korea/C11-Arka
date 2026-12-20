"""Run with a disposable local DB. No debug routes or test controls are shipped."""

import os
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:8641")
OUT = Path(os.environ.get("SHOTS", "/tmp/mt-check"))
OUT.mkdir(parents=True, exist_ok=True)
errors = []
# Advance deadlines rather than sleeping. Expose the engine only in the instrumented page.
PROBE = """
window.tableTest={
 get e(){return engine},
 draw(){publish(engine.now);lastRender='';hudAt=0;draw(performance.now(),16)},
 tick(t){engine.tick(t);this.draw()},
 next(){this.tick(engine.s.deadline+1)},
 answer(v){
   heldUntil=0;
   const b=[...document.querySelectorAll('#answers button')].find(el=>el.dataset.v===String(v))
   if(!b||b.disabled)throw Error('missing button '+v)
   b.click();this.draw()
 },
 fixture(){this.e.actions={};this.e.s.players.forEach(p=>p.bot=false)},
}
"""


def patch(route):
    res = route.fetch()
    # Freeze only the host simulation. Browser rendering and DOM events are unchanged.
    src = res.text()
    assert src.count("engine.tick(t)") == 1
    src = src.replace("engine.tick(t)", "if (engine.g.loading) engine.tick(t)")
    src = src.replace("else s.now = t", "else s.now = engine.now")
    route.fulfill(response=res, body=src + PROBE)


def page(browser, w, h, probe=False):
    pg = browser.new_page(viewport={"width": w, "height": h}, reduced_motion="reduce")
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    pg.on(
        "response",
        lambda r: errors.append((r.url, r.status)) if r.status >= 400 else None,
    )
    if probe:
        pg.route("**/static/main.js*", patch)
    pg.set_default_timeout(16000)
    pg.goto(BASE)
    return pg


def click(p, selector):
    p.locator(selector).first.evaluate("b=>b.click()")


def act(p, name, v=None):
    click(
        p,
        '[data-do="' + name + '"]' + ("" if v is None else '[data-v="' + str(v) + '"]'),
    )


def door(p, level=1):
    act(p, "door", level)
    p.wait_for_selector("#nick")


def shot(p, name):
    p.screenshot(path=OUT / (name + ".jpg"), quality=90)
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")


def solo(browser, w, h):
    p = page(browser, w, h, True)
    assert "MT 시뮬레이터" not in p.locator("body").inner_text()
    notice = p.locator(".notice")
    assert notice.is_visible()
    assert "19세 이상 이용가" in notice.inner_text()
    assert "이 게임은 음주를 조장하지 않습니다." in notice.inner_text()
    assert notice.evaluate("el=>el.getBoundingClientRect().bottom<=innerHeight")
    shot(p, f"{w}-home")
    door(p)
    assert p.evaluate("""['#inside', '.door'].every((sel,i) =>
        getComputedStyle(document.querySelector(sel),i?'::before':null).backgroundImage.includes('deck.webp'))""")
    p.select_option("#count", "2")
    act(p, "role", 4)
    act(p, "start")
    p.wait_for_selector("#answers button")
    p.wait_for_function("document.querySelector('#world canvas')?.width>0")
    p.wait_for_function("""document.querySelectorAll('.seat[data-model]:not([data-model="failed"])').length===3""")
    assert p.locator(".seat:not([hidden])").count()==2
    act(p, "view")
    p.wait_for_function("document.querySelectorAll('.seat:not([hidden])').length===3")
    act(p, "view")
    p.wait_for_function("document.querySelectorAll('.seat:not([hidden])').length===2")
    assert p.locator("#world").get_attribute("data-drink") == "소주"
    frame = p.locator("#world").bounding_box()
    shot(p, f"{w}-solo")
    for game in range(10):
        # Play a fresh game as human proposer. Bots are deliberately held for timeout tests.
        result = p.evaluate(
            """game=>{
         const t=tableTest,e=t.e,s=e.s
         t.height=document.querySelector('#world').clientHeight
         t.fixture()
         e.choose(e.player('me'));t.draw();t.answer(game)
         if(game===6){
           if(document.querySelectorAll('#answers button').length!==9)throw Error('line selection')
           t.answer('7호선')
           if(e.g.key!=='7호선')throw Error('line choice')
         }
         if(!document.querySelector('.chant span')||!document.querySelector('.chant b'))throw Error('chant')
         if(game===6){
           if(document.querySelector('.chant b').textContent!=='몇 호선~ 몇 호선~')throw Error('question')
           t.line=e.g.key
         }
         t.tick(s.deadline-100)
         if(game===6 && document.querySelector('.chant b').textContent!==t.line+'!')throw Error('line reply')
         if(!document.querySelector('.chant.response'))throw Error('response')
         t.next()
         if(game===6 && !s.title.startsWith(t.line))throw Error('wrong line')
         if(s.phase!=='play'||s.game!==game)throw Error('start')
         if(document.querySelector('#world').clientHeight!==t.height)throw Error('viewport shifted')
         if(s.tempo!==1.1)throw Error("speed reset")
         if(game===0){
          for(let n=1;n<=8;n++){
            if(n===5 && e.g.hits.join()!=='0,1,2,3,7')throw Error('strawberry rests')
            if(n===6){
              const guide=[...document.querySelectorAll('#beats b')].map(b=>b.textContent)
              if(guide.join('')!=='🍓🍓🍓🍓쉼쉼🍓🍓')throw Error('beat guide '+guide)
            }
            for(const i of [...e.g.hits]){
              t.tick(s.start+(i+1)*e.g.beat)
              if(s.curPid==='me')t.answer('hit')
              else e.input(s.curPid,{kind:'play',seq:s.seq,v:'hit'})
            }
            t.next()
          }
          if(e.g.hits.length!==7)throw Error('descending beat count')
          // Time out on the descending turn.
         }
         if(game===1){
          t.answer('bot0')
          for(const pid of ['bot0','bot1'])e.input(pid,{kind:'play',seq:s.seq,v:'me'})
          while(s.phase==='pause')t.next()
         }
         if(game===2){
          t.answer('call')
          e.input('bot0',{kind:'play',seq:s.seq,v:'call'})
         }
         if(game===7){
          const send=(id,v)=>e.input(id,{kind:'play',seq:s.seq,v})
          const beat=n=>t.tick(s.start+n*e.g.beat)
          if(document.querySelectorAll('#answers.bunny button:disabled').length!==2)throw Error('early')
          if(document.querySelector('#answers .my-call')?.dataset.v!=='carrot')throw Error('neighbor cue')
          beat(2)
          t.answer('carrot')
          send('bot0','bunny');send('bot1','carrot')
          beat(4);send('bot0','me');t.next()
          if(s.curPid!=='me')throw Error('did not receive bunny')
          if(!document.querySelector('.target-banner.mine'))throw Error('missed local target')
          if(document.querySelector('#answers .my-call')?.dataset.v!=='bunny')throw Error('rabbit cue')
          beat(2);t.answer('bunny')
          send('bot0','carrot');send('bot1','carrot')
          beat(3)
          if(document.querySelector('#answers button:enabled'))throw Error('early target')
          beat(4);t.answer('bot1');t.next()
          if(e.g.bunny!=='bot1')throw Error('wrong target')
          if(document.querySelector('.target-banner.mine')||!document.querySelector('.target-banner')?.textContent.includes(e.player('bot1').name))throw Error('wrong target banner')
          beat(2);t.answer('bunny')
          if(s.lastLoser!=='me')throw Error('wrong role')
         }
         if(game===4){
           t.answer('right')
           if(!document.querySelector('#answers [data-v="right"]:disabled'))throw Error('duplicate hand')
           t.answer('left')
           for(const q of e.active.filter(q=>q.id!=='me'))
             for(const v of ['left','right'])e.input(q.id,{kind:'play',seq:s.seq,v})
           t.draw()
           document.querySelector('#answers [data-v="5"]').click()
           t.answer('17');t.next()
           if(e.g.goal!==17)throw Error('floor selection')
           const bottom=[...e.g.stack]
           while(s.phase==='play'){
             if(s.curPid==='me')t.answer('hand')
             else e.input(s.curPid,{kind:'play',seq:s.seq,v:'hand'})
             if(s.phase==='pause')t.next()
           }
           if(e.g.count!==e.g.goal || s.lastLoser!==bottom[(e.g.goal-1)%6])throw Error('floor')
         }
         if(game===5){
           const locked=()=>document.querySelectorAll('#answers.tofu button:disabled').length===5
           if(!locked())throw Error('tofu controls while waiting')
           if(e.g.target||e.correct!==null)throw Error('forced target')
           const target=e.right(e.player(s.curPid),-1).id
           t.tick(s.start+4*e.g.beat)
           e.input(s.curPid,{kind:'play',seq:s.seq,v:'2'})
           t.next()
           if(s.curPid!==target)throw Error('tofu')
           if(!locked())throw Error('tofu controls before beat')
           t.tick(s.start+4*e.g.beat)
           if(target==='me')t.answer('3')
           else e.input(target,{kind:'play',seq:s.seq,v:'3'})
         }
         if([3,6,8,9].includes(game)){
          for(let i=0;i<2;i++){
           const v=e.correct??'1'
           e.input(s.curPid,{kind:'play',seq:s.seq,v})
           t.next()
          }
          if(!s.prompts.me)throw Error('turn')
          if([3,6].includes(game)){
            const buttons=[...document.querySelectorAll('#answers button')]
            if(buttons.length!==4 || buttons[0].offsetTop!==buttons[1].offsetTop ||
               buttons[0].offsetTop===buttons[2].offsetTop || buttons[2].offsetTop!==buttons[3].offsetTop)
              throw Error('quiz layout')
          }
          if(game===3||game===6)t.answer(s.prompts.me.find(o=>o[0]!==e.correct)[0])
          if(game===8)t.answer('0')
          if(game===9)t.answer('2')
         }
         while(s.phase==='pause'||s.phase==='play')t.next()
         if(s.phase!=='result'||!s.penalties.length||!s.players.some(p=>p.score>0))throw Error('penalty')
         const loser=e.player(s.lastLoser)
         if(loser.hp>=([95,100,105,100,90,110][loser.role]))throw Error('no health loss')
         const data=[s.game,s.phase,s.round,s.lastLoser]
         t.next()
         if(s.phase!=='choose'||s.curPid!==loser.id)throw Error('rotation')
         for(const p of s.players){p.drunk=0;p.hp=[95,100,105,100,90,110][p.role]}
         return data
        }""",
            game,
        )
        assert p.locator("#world").bounding_box() == frame
        print(w, result, flush=True)
    p.evaluate(
        "()=>{let t=tableTest,p=t.e.player('me');p.score=100;p.drunk=91;t.draw()}"
    )
    assert p.locator("#board.dizzy").count() == 1 and p.is_visible("#ghost")
    act(p, "store")
    act(p, "buy", 0)
    p.evaluate("tableTest.draw()")
    act(p, "use", 0)
    assert p.evaluate(
        "tableTest.e.player('me').drunk===79 && tableTest.e.player('me').score===95"
    )
    p.evaluate(
        "()=>{let t=tableTest,e=t.e,p=e.player('me');p.drunk=99;e.lose(p,'시간 초과');t.draw()}"
    )
    assert not p.is_visible("#ghost") and not p.locator("#board.tipsy").count()
    p.wait_for_selector("dialog.end")
    assert p.evaluate("tableTest.e.s.phase==='end' && !tableTest.e.next")
    assert p.locator(".award").count() == 3
    assert p.locator(".verdict em").filter(has_text="MT 첫차 귀가자").count()==1
    assert "나 뻗음" in p.locator("dialog.end").inner_text()
    assert not p.locator('[data-do="gift"]').count()
    shot(p, f"{w}-ko")
    p.wait_for_timeout(450)
    act(p, "home")
    p.wait_for_selector("#lobby")
    p.close()


def multi(browser, w, h):
    # Real clocks, network and unmodified page, including host input from a guest.
    hst = page(browser, w, h)
    gst = page(browser, w, h)
    door(hst, 0)
    act(hst, "tab", 1)
    hst.fill("#nick", "방장")
    hst.select_option("#count", "0")
    act(hst, "start")
    code = hst.locator(".code").inner_text()
    door(gst, 2)
    act(gst, "tab", 2)
    gst.fill("#nick", "친구")
    gst.fill("#code", code)
    act(gst, "start")
    hst.wait_for_selector("button[data-do=launch]:enabled")
    act(hst, "launch")
    hst.wait_for_selector("#answers button")
    act(hst, "answer", 5)
    gst.wait_for_selector('#answers.tofu button:disabled')
    assert gst.locator('#answers.tofu button').all_text_contents()==['한모','두모','세모','네모','다섯모']
    gst.wait_for_function('''() => {
        const b = document.querySelector('#answers.tofu [data-v="3"]:enabled')
        if (!b) return false
        b.click()
        return true
    }''')
    for pg in (hst, gst):
        assert pg.locator("#world").get_attribute("data-drink") == "맥주"
        pg.wait_for_function(
            "document.querySelector('#callout').innerText.includes('셀프')"
        )
        pg.wait_for_function(
            "document.querySelector('#roster').innerText.includes('-5P')"
        )
    gst.wait_for_selector('#answers [data-v="9"]')
    shot(gst, f"{w}-guest")
    act(hst, "leave")
    act(hst, "home")
    gst.wait_for_selector("#lobby")
    assert "방장" in gst.locator("#toast").inner_text()
    hst.close()
    gst.close()
    print(w, "multiplayer OK", flush=True)


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            args=[
                "--no-sandbox",
                "--enable-unsafe-swiftshader",
                "--disable-background-timer-throttling",
            ]
        )
        try:
            for width, height in [(1280, 720), (390, 844)]:
                if not os.environ.get("MULTI_ONLY"):
                    solo(browser, width, height)
                if not os.environ.get("SOLO_ONLY"):
                    multi(browser, width, height)
        finally:
            print("errors", errors, flush=True)
            browser.close()
        assert not errors
