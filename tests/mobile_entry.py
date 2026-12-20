"""Exercise mobile App Link fallback, installer and rotation with an active game."""
from browser import BASE, OUT, errors, sync_playwright


def run(browser):
    p = browser.new_page(viewport={"width":390,"height":844},is_mobile=True,has_touch=True,
                         user_agent="Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36")
    p.set_default_timeout(50000)
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("response", lambda r: errors.append((r.status,r.url)) if r.status>=400 else None)
    p.goto(BASE+"/?room=AC23&level=2")
    frame=p.frame_locator("#landscape")
    frame.locator("#code").wait_for()
    assert frame.locator("#code").input_value()=="AC23"
    assert "보드카" in frame.locator("#heading").inner_text()
    p.goto(BASE)
    frame.locator("#apk").wait_for()
    p.screenshot(path=OUT/"portrait.jpg")
    with p.expect_download() as dl:
        frame.locator("#apk").tap()
    assert dl.value.suggested_filename=="Sulgame-1.6.apk"
    assert dl.value.path().read_bytes().startswith(b"PK")
    frame.locator('.door').first.tap()
    frame.locator('#count').select_option('1')
    frame.locator('[data-do=start]').tap()
    frame.locator('#preparing').wait_for()
    p.screenshot(path=OUT/"waiting.jpg")
    frame.locator('#answers button').first.wait_for()
    assert frame.locator('.seat[data-model]').count()==2
    for w,h in [(844,390),(390,844)]:
        p.set_viewport_size({'width':w,'height':h})
        p.wait_for_timeout(450)
        assert frame.locator('body').evaluate('e=>innerWidth>innerHeight && innerHeight>300')
        assert frame.locator('#play').is_visible()
        p.screenshot(path=OUT/f"play{w}.jpg")
    p.close()
    assert not errors,errors
    print('QR, APK, portrait touch, landscape, rotation OK')


if __name__=='__main__':
    with sync_playwright() as pw:
        b=pw.chromium.launch(args=['--enable-unsafe-swiftshader'])
        run(b)
        b.close()
