"""Run with BASE pointing to a disposable local server. No real devices required."""
from browser import BASE, OUT, errors, sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(args=['--no-sandbox','--enable-unsafe-swiftshader',
        '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
    for w,h in [(1280,720),(844,390),(390,844)]:
        page = browser.new_page(viewport=dict(width=w,height=h), has_touch=w!=1280,
                                user_agent='Android Mobile' if w!=1280 else 'Desktop', reduced_motion='reduce')
        page.set_default_timeout(7000)
        page.on("pageerror",lambda e: errors.append(str(e)))
        page.on("console",lambda m: errors.append(m.text) if m.type=='error' else None)
        page.on("response",lambda r: errors.append((r.url,r.status)) if r.status>=400 else None)
        page.add_init_script("""window.tracks = []
          const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
          navigator.mediaDevices.getUserMedia = async opts=>{
            const s=await open(opts);tracks.push(...s.getTracks());return s
          }""")
        page.goto(BASE)
        p=page if w==1280 else page.frame_locator('#landscape')
        p.locator('#nav .senseOpen').click()
        assert p.locator('#sense').evaluate('()=>!tracks.length')
        for device in ['cam','mic']:
            p.locator('#'+device).click()
            p.locator('#'+device+'[aria-pressed=true],#senseError:not(:empty)').first.wait_for(timeout=5000)
            assert not p.locator('#senseError').inner_text(),errors
        page.wait_for_timeout(850)
        print(w,h,p.locator('#sense').evaluate('e=>[e.clientHeight,e.scrollHeight,tracks.length]'),flush=True)
        page.screenshot(path=OUT/f'{w}-{h}-motion.jpg')
        assert p.locator('#sense').evaluate('e=>e.scrollWidth<=e.clientWidth && tracks.length===2')
        p.locator('#sense .primary').click()
        p.locator('#nav .senseOpen').click()
        p.locator('.senseActions .secondary').click()
        assert p.locator('#sense').evaluate('()=>tracks.every(t=>t.readyState==="ended")')
        p.locator('#nav .senseOpen').click()
        p.locator('#sense').evaluate("()=>navigator.mediaDevices.getUserMedia=()=>Promise.reject(Error('denied'))")
        p.locator('#cam').click()
        p.locator('#senseError:not(:empty)').wait_for(timeout=3000)
        p.locator('#sense .primary').click()
        p.locator('.door').first.click()
        p.locator('#nick').wait_for()
        page.close()
    browser.close()
    assert not errors, errors
