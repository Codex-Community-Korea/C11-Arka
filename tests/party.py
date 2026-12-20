"""Six independent browser sessions using the real WebSocket relay and game clock."""

from browser import BASE, act, door, errors, page, shot, sync_playwright


def six(browser):
    host = page(browser, 844, 390)
    door(host, 0)
    act(host, "tab", 1)
    assert host.input_value("#count") == "0"
    host.fill("#nick", "가을")
    act(host, "start")
    code = host.locator(".code").inner_text()
    host.wait_for_function("document.querySelector('.invite-qr')?.naturalWidth>0")
    shot(host, "invite")
    pages = [host]
    for i, name in enumerate(["하늘", "유진", "시우", "보라", "예림"], 1):
        p = browser.new_page(
            viewport={"width": 390, "height": 844}, reduced_motion="reduce"
        )
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        p.on(
            "response",
            lambda r: errors.append((r.url, r.status)) if r.status >= 400 else None,
        )
        p.goto(f"{BASE}/?room={code}&level=0")
        assert p.input_value("#code") == code
        p.fill("#nick", name)
        act(p, "role", i)
        act(p, "start")
        p.wait_for_selector(".chair.self")
        pages.append(p)
    host.wait_for_selector(".chair:nth-child(6)")
    act(host, "swap", "1,2")
    for p in pages:
        p.wait_for_function(
            "document.querySelectorAll('.chair span')[1]?.textContent==='유진'"
        )
        assert p.locator(".chair").count() == 6
        assert "맥주방" in p.locator("#heading").inner_text()
        p.set_default_timeout(80000)
    shot(host, "six")
    shot(pages[-1], "guest")
    print("Six joined", code, flush=True)
    # Click as soon as each action is available. No engine access or clock changes.
    for p in pages:
        p.evaluate(
            """() => {
          window.actionsTaken=[]
          let timer=setInterval(()=>{
            let q='#answers button[data-do="answer"]:enabled'
            const click=v=>{
              let b=document.querySelector(q+'[data-v="'+v+'"]')
              if (!b) return false
              b.click();actionsTaken.push(v);return true
            }
            if(document.querySelector('#answers.games') && !actionsTaken.length)click('4')
            else if(document.querySelector(q+'[data-v="left"]'))click('left')
            else if(document.querySelector(q+'[data-v="right"]'))click('right')
            if(actionsTaken.includes('right'))clearInterval(timer)
          },100)
        }"""
        )
    act(host, "launch")
    host.wait_for_selector("#answers.floor")
    print("12 hands accepted", flush=True)
    for pg in pages:
        assert pg.evaluate(
            "actionsTaken.includes('left')&&actionsTaken.includes('right')"
        )
        assert pg.locator("#roster .person").count() == 6
        assert pg.locator("#world canvas").count() == 1
    shot(host, "tower")
    act(host, "leave")
    act(host, "home")
    for p in pages[1:]:
        p.wait_for_selector("#lobby")
    assert not errors, errors
    print("Room closed, errors", errors, flush=True)


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            args=[
                "--no-sandbox",
                "--enable-unsafe-swiftshader",
                "--disable-background-timer-throttling",
                "--disable-renderer-backgrounding",
                "--disable-backgrounding-occluded-windows",
            ]
        )
        try:
            six(browser)
        finally:
            print(errors, flush=True)
            browser.close()
