"""Optional touch browser smoke test against a running Runeform instance."""

import os
import sys
from zipfile import ZipFile

from playwright.sync_api import sync_playwright


def exercise(page, url):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    find = page.locator
    canvas = find("#view canvas")

    def ready():
        # The actual export button is hidden when its drawer is closed.
        find("#export:enabled, #message.error:not([hidden])").first.wait_for(
            state="attached", timeout=150000
        )
        assert not find("#message.error").is_visible(), find("#message").inner_text()
        assert not errors, errors

    def layout(width, height):
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_function(
            """() => document.documentElement.scrollWidth === innerWidth &&
                document.documentElement.scrollHeight === innerHeight &&
                [...document.querySelectorAll('#panels, #scroll, #dock, aside')]
                  .every(el => el.scrollWidth <= el.clientWidth + 1)"""
        )

    def check_viewport_bars():
        assert not find("#stage .gameMark").count()
        view = find("#topview .toolbar").bounding_box()
        camera = find("#angles").bounding_box()
        assert abs(view["height"] - camera["height"]) < 1, (view, camera)
        assert find("#topview .toolbar").evaluate("e => e.scrollWidth <= e.clientWidth + 1")

    def pose_toolbars():
        # Include the draggable grips. Text labels may truncate, but controls
        # must stay inside the stage and in their own hit areas.
        controls = [".ikTop", ".ikStatus", ".ikHint", ".ikModes", "#topview .toolbar", "#angles"]
        stage = find("#stage").bounding_box()
        visible = {}
        for name in controls:
            # Only the joint editor has a joint label and gesture hint.
            if name in (".ikStatus", ".ikHint") and find(".objectModes").count():
                continue
            box = find(name).bounding_box()
            if not box:
                continue
            x, y = box["x"], box["y"]
            right, bottom = x + box["width"], y + box["height"]
            assert stage["x"] <= x and right <= stage["x"] + stage["width"] + 1, (name, box)
            assert stage["y"] <= y and bottom <= stage["y"] + stage["height"] + 1, (name, box)
            for other, (a, b, c, d) in visible.items():
                assert x >= c or y >= d or a >= right or b >= bottom, (name, other, box)
            visible[name] = (x, y, right, bottom)
        assert ".ikTop" in visible and ".ikModes" in visible

    def panel(name):
        find(f'#dock button[data-panel="{name}"]').tap()

    def settings():
        find("#settingsButton").tap()
        dialog = find("#settingsDialog")
        for scale in ["130", "100"]:
            find("#interfaceScale").select_option(scale)
            for theme in ["gielinor", "oldschool", "moonstone", "runeform"]:
                find(f'#themeOptions label:has([value="{theme}"])').tap()
                assert find("html").get_attribute("data-theme") == theme
                assert dialog.evaluate("e => e.scrollWidth === e.clientWidth"), (scale, theme)
        find("#settingsDialog form button").tap()

    ready()
    assert find("html").get_attribute("data-theme") == "gielinor"
    assert find('input[name=theme][value="gielinor"]').is_checked()
    check_viewport_bars()
    assert find("#mobileTitle .gameMark").is_visible()
    assert not find(".paneToggle:visible").count()
    assert canvas.bounding_box()["height"] > 0.8 * page.viewport_size["height"]
    assert find("#modes .on").get_attribute("value") == "full"
    find("#reportProblem").tap()
    assert find("#problemDialog").evaluate("e => e.scrollWidth === e.clientWidth")
    assert find("#issueImage").is_checked()
    find("#issueDescription").fill("Mobile viewport test")
    with page.expect_download() as downloaded:
        find("#downloadIssue").tap()
    with ZipFile(downloaded.value.path()) as archive:
        assert archive.read("issue-01/viewport.png").startswith(b"\x89PNG")
        assert "issue-01/project.runeform" in archive.namelist()
    find("#problemDialog").wait_for(state="hidden")
    if os.getenv("OSRS_LIVE") and find("#game button").count() == 2:
        panel("browse")
        original = find("#query").bounding_box()
        for game in ["osrs", "rs3"]:
            find(f'#game button[value="{game}"]').tap()
            ready()
            assert find("#query").bounding_box() == original
            assert find("#player").is_enabled()
            if game == "osrs":
                find("#player").tap()
                assert find(".gearSlot").count() == 12
                assert find('.gearSlot[data-slot="11"]').is_enabled()
                find(".studioBar .tool").tap()
        panel("browse")
        layout(1270, 900)
        page.wait_for_selector("body:not(.compact)")
        assert canvas.bounding_box()["width"] > 600

        def positions():
            find("#poseStudio").wait_for()
            ids = ["query", "game", "paint", "view", "modelHeader", "poseChoice",
                   "poseStudio", "presets", "formats", "export"]
            return page.evaluate("""ids => Object.fromEntries(ids.map(id => {
                const {x, y, width, height} = document.getElementById(id).getBoundingClientRect();
                return [id, [x, y, width, height]];
            }))""", ids)

        settings()
        original = positions()
        for game in ["osrs", "rs3"]:
            find(f'#game button[value="{game}"]').click()
            ready()
            current = positions()
            assert current == original, (original, current)
        layout(344, 818)
    panel("save")
    find('#formats button[value="stl"]').tap()
    assert find("#previewFile").inner_text() == "Show STL"
    find("#previewFile").tap()
    assert find("#exitPreview").is_visible()
    find("#exitPreview").tap()
    panel("save")
    find('#formats button[value="3mf"]').tap()
    if find("#embedTextures").is_visible():
        find("#embedTextures").tap()
        assert "Bambu Studio" in find("#fileHint").inner_text()
        tip = find("#embedRow").get_attribute("title")
        assert "colour mixing" in tip and "H3C" in tip
        assert not find("#previewFile").is_visible()
        with page.expect_download(timeout=60000) as downloaded:
            find("#export").tap()
        with ZipFile(downloaded.value.path()) as archive:
            assert b"<m:texture2d " in archive.read("3D/3dmodel.model")
            assert "3D/_rels/3dmodel.model.rels" in archive.namelist()
        ready()
        find("#embedTextures").tap()
    panel("save")
    find("#compare").tap()
    find(".wipeLine").wait_for()
    find(".wipeHandle").press("ArrowRight")
    assert find(".wipeHandle").input_value() == "51"
    panel("print")
    find("#repairOriginal").tap()
    ready()
    assert find(".wipeHandle").input_value() == "51"
    find("#repairOriginal").tap()
    ready()
    panel("print")
    assert not find(".wipeControls").count()
    find("#compare").tap()
    assert not find(".wipeLine").count()
    settings()
    panel("browse")
    find("#gallery").tap()
    cards = find(".galleryCard")
    toggle = cards.first.locator("button.galleryVariant")
    toggle.wait_for(timeout=90000)
    assert toggle.inner_text() == "Body"

    def grid():
        return cards.evaluate_all("""cards => cards.map(card => [
            card.offsetLeft, card.offsetTop, card.offsetWidth, card.offsetHeight
        ])""")

    before = grid()
    for target in ["Head", "Body"]:
        toggle.tap()
        cards.first.locator("button.galleryVariant:not([aria-busy])").wait_for(timeout=90000)
        assert toggle.inner_text() == target
        assert grid() == before
    find(".studioBar .tool").tap()
    panel("browse")
    find("#focusView").tap()
    assert not find("#dock").is_visible()
    layout(818, 344)
    assert not find("#topview").is_visible()
    assert canvas.bounding_box()["height"] == 344
    find("#restoreView").tap()
    panel("browse")
    assert find("#player").bounding_box()["x"] < canvas.bounding_box()["x"]
    find("#player").tap()
    find("#buildRS3").tap()
    assert find(".gearSlot").count() == 14
    for slot in (14, 17, 18):
        assert find(f'.gearSlot[data-slot="{slot}"]').is_enabled()
    layout(360, 800)
    find('.gearSlot[data-slot="3"]').tap()
    find('.gearItem[data-id="37640"]').tap(timeout=90000)
    find('.slotPalette[aria-label="Recolour Zaros godsword"]').tap(timeout=90000)
    weapon = find(".weaponMode select")
    assert weapon.evaluate("""e => {
        const r = e.getBoundingClientRect();
        return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === e;
    }""")
    assert find(".itemColours").is_visible() and find(".outfitPreview").is_visible()
    find('.itemColours [data-id="40698"]').tap(timeout=90000)
    weapon.select_option("drawn")
    layout(818, 344)
    assert weapon.input_value() == "drawn"
    find(".itemColours button").filter(has_text="Back to items").tap()
    find(".gearTop button").filter(has_text="Clear all").tap()
    find(".gearTop button").nth(1).tap()
    assert find(".gearTop .chosen").inner_text() == "Female"
    assert find(".gearSlot:disabled").count() == 2
    find(".hairChoice").tap()
    find(".hairTile canvas[data-ready]").first.wait_for(timeout=90000)
    find(".hairTile").nth(1).tap()
    assert find(".hairTile").nth(1).get_attribute("aria-pressed") == "true"
    find('.gearSlot[data-slot="1"]').tap()
    assert not find(".hairPane").is_visible()
    assert find("#studio").evaluate("e => e.scrollWidth <= e.clientWidth")
    find(".studioBar .tool").tap()
    layout(320, 744)
    find("#query").tap()
    find("#query").fill("50")
    layout(320, 415)  # approximate a resized viewport with a software keyboard
    find('#results [data-id="50"] .pick').tap()
    ready()
    assert not find("#panels").is_visible()
    layout(344, 818)
    panel("parts")
    find("#poseStudio").tap()
    find(".ikDot.selected").wait_for(timeout=90000)
    assert not find("#studio").is_visible()
    pose_toolbars()
    assert find(".ikPanel > select").input_value().startswith("rest-")
    assert not find(".ikPanel .poseTimeline").is_visible()
    find(".ikTabs button[value=Objects]").tap()
    pose_toolbars()
    layout(818, 344)
    pose_toolbars()
    layout(344, 818)
    find(".ikTabs button[value=Joints]").tap()
    find(".ikDot.selected").wait_for(timeout=90000)
    assert find(".ikControls select").is_visible()
    assert find("#angles").is_visible()
    find(".ikControls select").select_option("116")
    assert "Pivot" in find(".ikStatus").inner_text()
    first = find(".ikStage").bounding_box()["height"]
    find(".ikCollapse").tap()
    assert find(".ikStage").bounding_box()["height"] > first
    find(".ikCollapse").tap()
    layout(818, 344)
    assert find(".ikStage").bounding_box()["width"] > 400
    pose_toolbars()
    layout(915, 412)
    pose_toolbars()
    layout(344, 818)
    page.get_by_role("button", name="Cancel", exact=True).tap()
    find("#resizeSheet").tap()
    assert not find("#parts").is_visible()
    find("#partPanel summary").tap()
    assert find("#parts").is_visible()
    find(".removeGroup").tap()
    assert "King Black Dragon" in find("#removeTitle").inner_text()
    assert find("#removeModel").evaluate("e => e.scrollWidth <= e.clientWidth")
    find("#removeModel [value=cancel]").tap()
    assert find(".assemblyGroup").count() == 1
    panel("colour")
    assert find("#modes").is_visible()
    panel("print")
    if find("#pieces").is_visible():
        find("#pieces summary").tap()
        find("#pieces[open] summary:not([inert])").wait_for()
        ready()
        if find("#pieceList").is_visible():
            original = find("#triangles").inner_text()
            find("#omitPiece").tap()
            ready()
            assert find("#triangles").inner_text() != original
            find("#allPieces").tap()
            ready()
            assert find("#triangles").inner_text() == original
    find('#presets button[value="solid"]').tap()
    ready()
    assert find("#printSetup #cutouts").is_visible()
    assert not find("#advanced #cutouts").count()
    assert find("#printSetup #suggestSplit").is_visible()
    find("#base").select_option("round")
    ready()
    size = find("#baseSize").inner_text()
    find("#positionBase").tap()
    find("#baseX").wait_for()
    assert find("#modeMove").get_attribute("aria-pressed") == "true"
    assert not find("#sculptControls").is_visible()
    find("#baseTop").tap()
    box = canvas.bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    touch = page.context.new_cdp_session(page)
    for event, dx in [("touchStart", 0), ("touchMove", 6), ("touchMove", 14), ("touchEnd", None)]:
        points = [] if dx is None else [{"x": x + dx, "y": y}]
        touch.send("Input.dispatchTouchEvent", {"type": event, "touchPoints": points})
        page.wait_for_timeout(100)
    touch.detach()
    moved = find("#baseX").input_value()
    assert float(moved) > 0
    find("#modeSculpt").tap()
    find("#sculptControls").wait_for()
    assert not find("#positionTools").is_visible()
    find("#modeMove").tap()
    assert find("#baseX").input_value() == moved
    find("#terrainCancel").tap()
    assert not find("#baseShift").is_visible()
    find("#positionBase").tap()
    find("#baseX").wait_for()
    assert find("#baseX").input_value() == "0"
    find("#baseX").fill("1.5")
    find("#baseY").fill("-1")
    layout(818, 344)
    assert find("#positionTools").evaluate("e => e.scrollWidth <= e.clientWidth")
    assert find("#baseX").input_value() == "1.5"
    find("#terrainApply").tap()
    ready()
    layout(344, 818)
    assert find("#baseSize").inner_text() == size
    assert "X 1.50 · Y -1.00" in find("#baseShift").inner_text()
    find("#positionBase").tap()
    find("#baseX").wait_for()
    find("#baseCentre").tap()
    find("#terrainApply").tap()
    ready()
    assert not find("#baseShift").is_visible()
    find("#positionBase").tap()
    find("#baseX").wait_for()
    find("#modeSculpt").tap()
    find("#terrainTools3D").wait_for()
    # Sculpt now preserves the incoming view. Explicitly frame the surface
    # before tapping a position relative to the base.
    find("#focusBase").tap()
    box = canvas.bounding_box()
    page.touchscreen.tap(box["x"] + box["width"] * .34, box["y"] + box["height"] * .53)
    assert find("#terrainUndo").is_enabled()
    find("#modeMove").tap()
    find("#baseX").fill("1")
    find("#modeSculpt").tap()
    find("#sculptControls").wait_for()
    assert find("#terrainUndo").is_enabled()
    find("#terrainUndo").tap()
    assert find("#terrainUndo").is_disabled()
    find("#sculptLayer [value=freeform]").tap()
    assert find("#lockBottom").is_checked()
    assert find("#angles").is_visible()
    find("#baseBelow").tap()
    find("#foldSculpt").tap()
    assert not find("#sculptControls").is_visible()
    find("#foldSculpt").tap()
    mid = (box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.touchscreen.tap(*mid)
    assert find("#terrainUndo").is_disabled()
    find("#lockBottom").tap()
    find("#terrainMode [value=lower]").tap()
    page.touchscreen.tap(*mid)
    assert find("#terrainCount").inner_text().startswith("1 /")
    layout(818, 344)
    assert find("#terrainTools3D").evaluate("e => e.scrollWidth <= e.clientWidth + 1")
    assert not find("#lockBottom").is_checked()
    layout(344, 818)
    find("#sculptLayer [value=terrain]").tap()
    assert find("#terrainCount").inner_text().startswith("0 /")
    find("#sculptLayer [value=freeform]").tap()
    assert find("#terrainCount").inner_text().startswith("1 /")
    find("#terrainCancel").tap()
    assert not find("#terrainTools3D").is_visible()
    assert not find("#baseShift").is_visible()
    find("#base").select_option("off")
    ready()
    find("#printProfile").select_option("detail")
    ready()
    panel("print")
    find("#inspectPrint").tap()
    ready()
    assert find("#stage #analysis").is_visible()
    assert not find("#panels").is_visible()
    assert find("#overlay").input_value() == "walls"
    assert find("#inspectPrint").inner_text() == ""
    assert find("#topview .toolbar").bounding_box()["height"] < 60
    find("#overlay").select_option("off")
    find("#section").press("ArrowLeft")
    assert find("#cut").inner_text() != "Off"
    find("#closeInspect").tap()
    assert find("#section").input_value() == "100"
    assert not find("#analysis").is_visible()
    layout(690, 826)
    panel("save")
    assert find("#check").is_visible()
    with page.expect_download(timeout=60000) as download:
        find("#export").tap()
    assert download.value.suggested_filename.lower().endswith(".3mf")
    assert download.value.failure() is None
    ready()
    layout(1366, 768)
    find("#dock").wait_for(state="hidden")
    assert find("#query").is_visible() and find("#printProfile").is_visible()
    assert find("#printProfile").input_value() == "detail"
    check_viewport_bars()
    assert not find("header .paneToggle").count()
    width = canvas.bounding_box()["width"]
    for side in ("Left", "Right"):
        button = find(f"#{side.lower()} #toggle{side}")
        before = button.bounding_box()
        button.click()
        handle = find(f"#stage #toggle{side}")
        assert handle.get_attribute("aria-expanded") == "false"
        after = handle.bounding_box()
        assert abs(after["y"] - before["y"]) < 1
        assert abs(after["height"] - before["height"]) < 1
        if side == "Right":
            bar = find("#topview .toolbar").bounding_box()
            assert bar["x"] + bar["width"] < after["x"]
        assert canvas.bounding_box()["width"] > width
        width = canvas.bounding_box()["width"]
    page.keyboard.press("/")
    assert find("#query").evaluate("e => e === document.activeElement")
    assert find("#stage #toggleRight").is_visible()
    find("#editSize").click()
    assert find("#length").evaluate("e => e === document.activeElement")
    assert not find("#stage .paneToggle").count()
    original = find("#triangles").inner_text()
    for scale in ["130", "100"]:
        find("#settingsButton").click()
        find("#interfaceScale").select_option(scale)
        find("#settingsDialog form button").click()
        page.wait_for_timeout(250)
        before = canvas.bounding_box()
        find("#poseStudio").click()
        find(".ikDot.selected").wait_for(timeout=90000)
        # The source frame beneath the fading rig stays pinned as the browser closes.
        pinned = canvas.bounding_box()
        assert all(abs(pinned[k] - before[k]) < 1 for k in before), (before, pinned)
        assert find("#topview .toolbar").is_visible() and find("#angles").is_visible()
        pose_toolbars()
        find(".ikTabs button[value=Objects]").click()
        find(".objectModes button[title^=Rotate]").click()
        fields = find(".placementFields input")
        assert fields.count() == 7
        for axis, value in enumerate(["32", "-22", "48"], 3):
            fields.nth(axis).fill(value)
            fields.nth(axis).blur()
        find(".ikTabs button[value=Motion]").click()
        find(".ikDot.selected").wait_for(timeout=90000)
        find(".ikTabs button[value=Objects]").click()
        assert [fields.nth(i).input_value() for i in range(3, 6)] == ["32", "-22", "48"]
        page.keyboard.press("Escape")
        assert not find(".ikTop").count()
        assert find("#export").is_enabled() and find("#triangles").inner_text() == original
    find("#suggestSplit").click()
    ready()
    assert "pin" in find("#pinInfo").inner_text()
    assert "ZIP" in find("#export").inner_text()
    layout(344, 818)
    panel("save")
    assert "ZIP" in find("#export").inner_text()
    panel("print")
    assert find("#splitPlan").is_visible()
    find("#whole").tap()
    assert find("#triangles").inner_text() == original
    assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        try:
            page = browser.new_page(
                viewport={"width": 344, "height": 818}, has_touch=True, is_mobile=True
            )
            exercise(page, sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:38673/")
            print("Mobile browser checks passed")
        finally:
            browser.close()
