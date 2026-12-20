"""Verify the lobby and match use separate audio, including the mobile unlock."""
from browser import BASE, errors, door, act, sync_playwright


def run(b, width, height):
    p = b.new_page(viewport=dict(width=width, height=height), has_touch=width<1000)
    p.on("pageerror", lambda err: errors.append(str(err)))
    p.on("response", lambda r: errors.append(r.url) if r.status>=400 else None)
    p.add_init_script("""window.tracks=[];
        const orig=AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start=function(){
          if(this.loop&&this.buffer.duration>35){
            tracks.push(this);
            this.addEventListener('ended',()=>this.done=true)
          }
          return orig.apply(this,arguments)
        }""")
    p.goto(BASE)
    button = p.locator("#nav .sound")
    assert button.get_attribute("title") == "시작 음악 재생"
    if width < 1000:
        button.tap()
    else:
        p.locator('#hall h1').click(force=True)
    p.wait_for_function("tracks.length===1 && tracks[0].context.state==='running'")
    assert 36.9 < p.evaluate("tracks[0].loopEnd") < 37
    button.click()
    p.wait_for_function("tracks[0].done")
    button.click()
    p.wait_for_function("tracks.length===2")
    door(p)
    assert p.evaluate("!tracks[1].done")
    p.select_option("#count","1")
    act(p,"start")
    p.wait_for_function("tracks[1].done")
    assert p.evaluate("tracks.length") == 2
    assert not errors, errors
    print(width, "lobby, mute, replay, fade OK")
    p.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        b=pw.chromium.launch(args=["--enable-unsafe-swiftshader"])
        for size in [(844,390),(1280,720)]:
            run(b,*size)
        b.close()
