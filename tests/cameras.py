"""Camera tiles must be opt-in, confined to a locked room, and removable."""
from browser import BASE, act, door, errors, page, shot, sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(args=['--no-sandbox','--enable-unsafe-swiftshader',
        '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',
        '--disable-background-timer-throttling'])
    host,guest = [page(browser,844,390) for _ in range(2)]
    for i,p in enumerate([host,guest]):
        p.set_default_timeout(60000)
        p.click('#nav .senseOpen')
        assert not p.is_checked('#shareCam')
        p.check('#shareCam')
        p.click('#cam')
        p.wait_for_selector('#cam[aria-pressed=true]')
        p.click('#sense .primary')
        door(p,0)
        act(p,'tab',i+1)
        p.fill('#nick',['가을','여름'][i])
        if i:
            p.fill('#code',host.locator('.code').inner_text())
        act(p,'start')
    host.wait_for_selector('.chair:nth-child(2)')
    act(host,'launch')
    for p in (host,guest):
        p.wait_for_function("document.querySelector('#cameras img')?.naturalWidth===128")
        assert p.locator('#selfCam').is_visible()
        assert p.locator('#cameras img').count()==1
    shot(host,'camera-pair')
    guest.click('.gamebar .senseOpen')
    guest.uncheck('#shareCam')
    host.wait_for_selector('#cameras img',state='detached')
    assert host.locator('#selfCam').is_visible()
    browser.close()
    assert not errors,errors
    print('Two live cameras and withdrawal OK')
