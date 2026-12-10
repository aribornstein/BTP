"""Run the optional Chromium smoke test with Python Playwright."""

import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parent
SHOTS = os.environ.get("SHOTS")


def run(browser):
    page = browser.new_page(viewport={"width": 1280, "height": 900}, reduced_motion="reduce")
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("requestfailed", lambda request: errors.append(request.url))
    page.goto((ROOT / "index.html").as_uri())

    def handle(key):
        return page.locator(f'[data-key="{key}"]')

    def center(key):
        box = page.wait_for_function(
            """key => {
                const target = document.querySelector(`[data-key="${key}"] .target`);
                return target?.getBoundingClientRect().toJSON() || false;
            }""",
            arg=key,
        )
        bounds = box.json_value()
        return bounds["x"] + bounds["width"] / 2, bounds["y"] + bounds["height"] / 2

    def scale():
        return page.locator("#book").bounding_box()["width"] / 900

    def drag(key, dx=0, dy=0, settle=None, at=(0, 0)):
        """Drag a handle by (dx, dy) book units, pressing `at` book units away from its target centre."""
        x, y = center(key)
        factor = scale()
        x, y = x + at[0] * factor, y + at[1] * factor
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + dx * factor, y + dy * factor, steps=12)
        page.mouse.up()
        if settle:
            expect(page.locator("#instruction")).to_contain_text(settle)

    def hit_key(key, dx=0, dy=0):
        """The handle that receives a press at a handle's target centre, offset in book units."""
        x, y = center(key)
        factor = scale()
        return page.evaluate("""([x, y]) => document.elementFromPoint(x, y)?.closest('[data-key]')?.dataset.key""",
                             [x + dx * factor, y + dy * factor])

    def advance():
        expect(page.locator("#status")).to_have_text("Spread complete")
        page.locator("#next").click()

    def shot(name):
        if SHOTS:
            page.wait_for_timeout(150)
            page.locator("#book").screenshot(path=str(Path(SHOTS) / f"{name}.png"))

    expect(page.locator('[data-level="1"]')).to_be_disabled()
    drag("bird-door", -116, settle="holding both doors")
    drag("nest", 145)
    drag("catch", dy=50)
    assert hit_key("perch") == "perch", "the perch keeps its own grab circle inside the bird cage"
    drag("bird-door", -116, settle="steps out onto its cage", at=(-47, 0))  # the leaf, not the knob
    shot("1-bird-free")
    drag("bird", -200, settle="flutters back", at=(-26, -6))
    drag("bird", -404, 264, at=(-26, -6))  # dropped on the egg, not only above the cage
    shot("1-solved")
    expect(page.locator('[data-level="1"]')).to_be_enabled()
    advance()
    shot("2-start")

    drag("left-apple", -150, settle="struck the brass stop")
    drag("mirror", 85)
    drag("latch", dy=48, settle="meet glass")
    drag("bird", 110, -296, settle="real stop swings clear")
    shot("2-bird-in-mirror")
    drag("right-apple", -130)
    shot("2-solved")
    advance()

    drag("ice", -90, settle="still bonded")
    drag("flame-collar", dy=95)
    drag("valve", 55, settle="Fractures spread")
    drag("valve", 114, settle="carries all it can")
    drag("ice", -90, settle="still bonded")
    drag("shard", 0, -382, settle="settles on the baluster")
    shot("3-shard-placed")
    drag("shard-aim", 58, settle="firelight onto the ice")
    shot("3-beam-on-ice")
    drag("ice", -90, settle="still bonded")
    drag("tilt", 150, settle="freezes on its way down")
    shot("3-meltwater-refreezing")
    drag("ice", -92, settle="Let the meltwater reach the fire")
    drag("tilt", -90, settle="calms the flame")
    shot("3-balanced")
    drag("ice", -92)
    shot("3-solved")
    advance()

    drag("sun", 157, settle="night gate opens")
    drag("wedge", 97, -31, settle="missed the gate foot")
    drag("moon", 290, settle="wedge has traveled")
    drag("wedge", -84, -12, settle="has to be open")
    drag("moon", -290, settle="night gate opens")
    drag("wedge", -84, -12, settle="draws back")
    drag("sun", -290, settle="own hour")
    shot("4-gates-open")
    drag("ember", -55, -240)
    expect(page.locator("#status")).to_have_text("Book complete")
    shot("4-solved")

    page.locator("#next").click()
    expect(page.locator('[data-level="1"]')).to_be_disabled()
    page.locator('[data-level="0"]').focus()
    page.keyboard.press("Tab")
    expect(handle("nest")).to_be_focused()
    page.keyboard.press("ArrowRight")
    expect(handle("nest")).to_have_attribute("data-value", "0.125")
    expect(handle("nest")).to_be_focused()
    page.locator("#hint").click()
    expect(page.locator("#hint-index")).to_have_text("Hint 1 of 3")
    page.locator("#hint-next").click()
    expect(page.locator("#hint-index")).to_have_text("Hint 2 of 3")
    page.locator("#reset").click()
    expect(handle("nest")).to_have_attribute("data-value", "0")

    # Resetting an earlier spread must not lock the chapters already reached.
    drag("bird-door", -116, settle="holding both doors")
    drag("nest", 145)
    drag("catch", dy=50)
    drag("bird-door", -116)
    drag("bird", -444)
    advance()
    page.locator('[data-level="0"]').click()
    page.locator("#reset").click()
    expect(page.locator('[data-level="1"]')).to_be_enabled()

    page.set_viewport_size({"width": 390, "height": 844})
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as playwright:
        executable = os.environ.get("CHROMIUM_EXECUTABLE")
        options = {"executable_path": executable} if executable else {}
        browser = playwright.chromium.launch(**options)
        try:
            run(browser)
        finally:
            browser.close()
    print("All four linked spreads passed: keepsakes, blocked moves, chapter locks, keyboard focus and narrow layout.")
