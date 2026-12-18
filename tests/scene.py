"""Optional Chromium interaction check against Runeform with an RS3 snapshot."""
import json
import os
import sys
from playwright.sync_api import sync_playwright


def exercise(page, url):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    find = page.locator
    page.goto(url)

    def ready():
        find("#export:enabled").wait_for(state="attached", timeout=120000)
        assert not errors, errors

    def apply_outfit(button):
        find(".gearBottom .primary:enabled").wait_for(timeout=90000)
        find(button).click()
        find("#studio").wait_for(state="hidden", timeout=90000)
        ready()

    ready()
    for button in (".gearBottom .primary", ".gearBottom button:first-of-type"):
        find("#player").click()
        find("#buildRS3").click()
        find('.gearSlot[data-slot="1"]').click()
        find('.gearItem[data-id="6570"]').click(timeout=90000)
        apply_outfit(button)

    assert len(set(find(".assemblyTitle span").all_text_contents())) == 2
    for i, name in enumerate(["Aria", "Lyra"]):
        find(".renameGroup").nth(i).click()
        find(".groupName").fill(name)
        find(".groupName").press("Enter")
    assert find("#name").inner_text() == "Aria + Lyra"
    assert "Lyra" in find("#meshScope").text_content()
    find(".editOutfit").nth(1).click()
    assert "Lyra" in find(".studioBar h2").inner_text()
    find(".hairChoice").click()
    find(".hairTile").nth(2).click(timeout=60000)
    apply_outfit(".gearBottom .primary")
    assert find("#name").inner_text() == "Aria + Lyra"

    find('#results [data-id="0"] .pick').click()
    assert "Aria + Lyra" in find("#replaceText").inner_text()
    find("#replaceScene [value=cancel]").click()
    find("#poseStudio").click()
    actor = find(".ikBar select")
    assert actor.locator("option").all_text_contents() == ["1 · Aria", "2 · Lyra"]
    x = find(".placementFields input").first
    initial = x.input_value()
    x.fill("-44")
    x.blur()
    assert "Aria" in find('.ikTop [title^="Undo move"]').get_attribute("title")
    find(".ikTabs [value=Motion]").click()

    def pose():
        find(".ikStage:not([inert]) .ikDot.selected").wait_for(timeout=90000)

    pose()
    page.get_by_role("button", name="Pin joint", exact=True).click()
    actor.select_option("1")
    pose()
    assert "Aria" in find('.ikTop [title^="Undo pin"]').get_attribute("title")
    page.keyboard.press("Control+z")
    pose()
    assert actor.input_value() == "0"
    assert page.get_by_role("button", name="Pin joint", exact=True).is_visible()
    find('.ikTop [title^="Undo move"]').click()
    assert x.input_value() == initial
    find('.ikTop [title^="Redo move"]').click()
    assert x.input_value() == "-44"
    page.keyboard.press("Control+Shift+z")
    pose()
    assert page.get_by_role("button", name="Unpin joint", exact=True).is_visible()
    find(".ikActions .primary").click()
    ready()
    assert find("#name").inner_text() == "Aria + Lyra"
    find("#projects").click()
    with page.expect_download() as downloaded:
        page.get_by_role("button", name="Save file").click()
    path = downloaded.value.path()
    data = json.loads(path.read_text())
    assert [m["displayName"] for m in data["models"]] == ["Aria", "Lyra"]
    assert all(not m.get("name") for m in data["models"])
    assert data["pose"]["edit"]["studio"]["pins"]
    assert not data["companionPoses"][0].get("edit")
    find("#studio input[type=file]").set_input_files(path)
    find("#studio").wait_for(state="hidden", timeout=90000)
    ready()
    assert find(".assemblyTitle span").all_text_contents() == ["Aria", "Lyra"]

    # Cancel and Escape leave both models intact. Removing the primary
    # promotes the other player and rebases its saved part indices.
    remove = find(".removeGroup").first
    remove.click()
    assert "Aria" in find("#removeTitle").inner_text()
    page.keyboard.press("Escape")
    assert find(".assemblyGroup").count() == 2
    remove.click()
    find("#removeModel [value=remove]").click()
    find(".assemblyGroup").nth(1).wait_for(state="detached")
    ready()
    assert find("#name").inner_text() == "Lyra"
    find("#projects").click()
    with page.expect_download() as downloaded:
        page.get_by_role("button", name="Save file").click()
    survivor = json.loads(downloaded.value.path().read_text())
    assert survivor["models"] == data["models"][1:]
    assert survivor["pose"] == data["companionPoses"][0]
    assert survivor["companionPoses"] == []
    assert survivor["parts"] == [dict(p, group=0) for p in data["parts"] if p["group"] == 1]
    page.keyboard.press("Escape")

    remove.click()
    find("#removeModel [value=remove]").click()
    find("#emptyScene").wait_for()
    assert find("#export").is_disabled()
    find("#projects").click()
    page.get_by_role("button", name="Undo", exact=True).click()
    ready()
    assert find("#name").inner_text() == "Lyra"
    find("#projects").click()
    page.get_by_role("button", name="Redo", exact=True).click()
    find("#emptyScene").wait_for()
    find("#browseEmpty").click()
    find('#results [data-id="50"] .pick').click()
    ready()
    assert find(".assemblyGroup").count() == 1


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        try:
            page = browser.new_page(viewport={"width": 1330, "height": 865})
            exercise(page, sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:38673/")
            print("Scene checks passed")
        finally:
            browser.close()
