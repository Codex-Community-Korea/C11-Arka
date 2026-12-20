"""Hold individual assets on a real page. No simulated engine or debug routes."""
from browser import OUT, act, door, errors, page, sync_playwright


def run(browser, width, height):
    p = page(browser, width, height)
    p.set_default_timeout(45000)
    meals, models = [], []
    p.route("**/art/food.webp*", lambda r: meals.append(r))
    p.route("**/models/*.glb*", lambda r: models.append(r))
    door(p)
    p.select_option("#count", "1")
    act(p, "start")
    p.wait_for_selector(".seat.waiting:visible")
    p.wait_for_selector("#preparing:visible")
    assert "방 생성중..." in p.inner_text("#preparing")
    assert not p.locator("#answers button").count()
    p.wait_for_timeout(600)
    assert len(meals) == 1 and len(models) == 2, (len(meals), len(models))
    assert p.locator("#world canvas").evaluate("c => c.width") > 300
    p.screenshot(path=OUT / f"{width}-waiting.jpg")
    assert p.locator(".seat.waiting").first.evaluate(
        'e => getComputedStyle(e, "::after").content'
    ) == "none"
    # On mobile, withhold both responses until the game itself retries them.
    if width == 844:
        p.unroute("**/models/*.glb*")
    else:
        for route in models:
            route.continue_()
    p.wait_for_function("document.querySelectorAll('.seat[data-model]:not([data-model=failed])').length===2")
    if width == 844:
        for route in models:
            route.abort()
    p.wait_for_selector("#answers button")
    assert not p.is_visible("#preparing")
    assert not p.locator(".seat.waiting").count()
    p.screenshot(path=OUT / f"{width}-before.jpg")
    meals[0].continue_()
    p.wait_for_timeout(1400)
    p.screenshot(path=OUT / f"{width}-after.jpg")
    assert not errors, errors
    print(width, "two seats ready before food")
    p.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--no-sandbox", "--enable-unsafe-swiftshader"])
        for size in [(844, 390), (1280, 720)]:
            run(b, *size)
        b.close()
