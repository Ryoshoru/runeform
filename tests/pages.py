"""Black-box checks for Runeform Pages. Only real UI actions and downloaded files."""

import argparse
import io
import json
import math
import os
import struct
import time
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from PIL import Image, ImageStat
from playwright.sync_api import Error as BrowserError
from playwright.sync_api import sync_playwright


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def model(data):
    with ZipFile(io.BytesIO(data)) as archive:
        root = ET.fromstring(archive.read("3D/3dmodel.model"))
    require(root.get("unit") == "millimeter", "Wrong 3MF units")
    points = [tuple(float(v.get(k)) for k in "xyz") for v in root.findall(".//{*}vertex")]
    triangles = list(root.findall(".//{*}triangle"))
    require(
        points and triangles and all(math.isfinite(x) for v in points for x in v), "Invalid mesh"
    )
    require(
        all(0 <= int(t.get(k)) < len(points) for t in triangles for k in ("v1", "v2", "v3")),
        "Invalid triangle indices",
    )
    return set(points), len(triangles), {c.get("color") for c in root.findall(".//{*}color")}


class Session:
    def __init__(self, page, output, report):
        self.p, self.out, self.report = page, output, report
        self.find = page.locator
        self.errors = []
        page.on("pageerror", lambda e: self.errors.append(str(e)))
        page.on("console", self.check_shadow_warning)
        page.set_default_timeout(30000)

    def check_shadow_warning(self, message):
        # Firefox reports this once per context, often before the model loads.
        if message.type == "warning" and "Depth texture comparison requests" in message.text:
            self.errors.append(message.text)

    def ready(self):
        self.find("#export:enabled, #message.error:not([hidden])").first.wait_for(
            state="attached", timeout=150000
        )
        require(not self.find("#message.error").is_visible(), self.find("#message").text_content())
        require(not self.errors, str(self.errors))

    def click(self, selector):
        self.find(selector).click()
        self.ready()

    def shot(self, name):
        self.p.screenshot(path=self.out / (name + ".png"), timeout=90000, animations="disabled")

    def download(self, selector="#export"):
        with self.p.expect_download(timeout=90000) as event:
            self.find(selector).click()
        data = event.value.path().read_bytes()
        self.ready()
        return data

    def smoke(self):
        """Download the initial model once and validate the exported 3MF."""
        require(self.report["snapshot"], "No cache snapshot selected")
        points, triangles, _ = model(self.download())
        require(len(points) >= 3, "Empty or collapsed default model")
        self.report.update(vertices=len(points), triangles=triangles)

    def boss(self):
        """Check surface preservation using the actual 3MF coordinates."""
        hint = self.find("#repairRow").get_attribute("title") or ""
        require(all(mode in hint for mode in ("Original", "FDM", "SLA")), "Missing repair scope")
        source, n, _ = model(self.download())
        self.click("#repairOriginal")
        fixed, count, _ = model(self.download())
        self.shot("repaired")
        moved = len(fixed - source)
        self.report.update(raw=n, repaired=count, unexpected_positions=moved)
        self.click("#repairOriginal")
        require(model(self.download())[0] == source, "Turning repair off changed the original")
        require(not moved, f"Original repair introduced {moved} new vertex positions")

    def wings(self):
        """Compare full-colour wing membranes at the same size and camera angle."""
        # The background shows through the translucent marks and tears. Keep
        # the same backdrop used to calibrate the luminance checks below.
        self.find("#settingsButton").click()
        self.find('#themeOptions label:has([value="runeform"])').click()
        self.p.keyboard.press("Escape")
        self.find("#settingsDialog").wait_for(state="hidden")
        require(self.find("html").get_attribute("data-theme") == "runeform", "Wrong backdrop")
        self.find('#angles button:text-is("Top")').click()
        self.p.wait_for_timeout(600)
        self.shot("wing-source")
        self.find("#poseStudio").click()
        self.find(".ikStage:not([inert]) .ikDot.selected").wait_for(timeout=90000)
        self.shot("wing-studio")
        self.p.keyboard.press("Escape")
        self.find("#studio").wait_for(state="hidden")
        self.ready()
        self.click('#presets [value="solid"]')
        solid = self.download()
        base, n, palette = model(solid)
        self.find("#texturePitch").select_option("0.4")
        self.ready()
        self.shot("wing-print")
        fine = self.download()
        pts, count, inks = model(fine)
        self.report.update(solid=n, fine=count, colours=len(inks))
        require(count > n and len(inks) > len(palette), "No additional texture samples")
        require(base <= pts, "Colour refinement displaced existing vertices")
        for pitch, expected in (("0", solid), ("0.4", fine)):
            self.find("#texturePitch").select_option(pitch)
            self.ready()
            with ZipFile(io.BytesIO(expected)) as before, ZipFile(io.BytesIO(self.download())) as after:
                path = "3D/3dmodel.model"
                require(before.read(path) == after.read(path), f"Mesh changed after restoring detail {pitch}")
        self.report["detail_roundtrip"] = True
        self.find("#cutouts").check()
        self.ready()
        self.shot("wing-cut")
        require(model(self.download())[1] != count, "Cutouts left mesh unchanged")

        # Fixed 1330 x 865 Top view, fresh preferences. Compare against
        # nearby membrane rather than exact colours or a golden screenshot.
        marks = [(461, 344), (531, 374), (824, 360), (896, 350), (417, 344)]

        def dark_marks(stage):
            with Image.open(self.out / f"wing-{stage}.png") as picture:
                image = picture.convert("L")

                def level(x, y):
                    return sorted(
                        image.getpixel((x + i, y + j)) for i in range(-2, 3) for j in range(-2, 3)
                    )[12]

                membrane = (level(907, 342) + level(846, 354)) / 2
                return sum(level(x, y) < membrane * 0.81 for x, y in marks)

        scores = [dark_marks(stage) for stage in ("source", "print", "cut")]
        self.report["visible_marks"] = scores
        self.report["studio_marks"] = dark_marks("studio")
        require(self.report["studio_marks"] >= 3, "Pose Studio lost the membrane textures")

        # A plain backing triangle can retain the five marks yet lose
        # all the fine veins on the outer panel. Measure local contrast.
        def panel(stage):
            with Image.open(self.out / f"wing-{stage}.png") as shot:
                return round(
                    ImageStat.Stat(shot.convert("L").crop((890, 394, 910, 409))).stddev[0], 2
                )

        contrast = [panel(name) for name in ("source", "print", "cut")]
        self.report["outer_panel_contrast"] = contrast
        require(min(contrast) > 1.2, f"Flat outer wing panel {contrast}")

        # Sample the mouth of the tear above the grid line, away from the spar.
        def bridge(stage):
            with Image.open(self.out / f"wing-{stage}.png") as shot:
                region = shot.convert("L").crop((825, 324, 835, 331))
                return sum(region.histogram()[49:])

        counts = [bridge(name) for name in ("source", "cut")]
        self.report["tear_coverage"] = counts
        require(
            counts[0] <= 12 and counts[1] <= counts[0] + 12, f"Bridge across upper tear {counts}"
        )
        require(
            scores[0] >= 3, "Wing reference changed. Inspect Top view and update sample positions"
        )
        require(min(scores[1:]) >= 3, f"Wing markings lost (source, print, cut) {scores}")

    def battle(self):
        """Add a smaller hero beside a boss, pose, and print separately."""
        self.find("#player").click()
        self.find("#buildRS3").click()
        self.find(".gearBottom .primary:enabled").wait_for(timeout=90000)
        self.find(".gearBottom button:first-of-type").click()
        self.find("#studio").wait_for(state="hidden", timeout=90000)
        self.ready()
        self.find(".renameGroup").nth(1).click()
        self.find(".groupName").fill("Scout")
        self.find(".groupName").press("Enter")
        self.find('#results [data-id="0"] .pick').click()
        require("Scout" in self.find("#replaceText").inner_text(), "Unclear replacement warning")
        self.find("#replaceScene [value=cancel]").click()
        self.find("#poseStudio").click()
        self.find(".ikBar select").select_option("1")
        self.shot("placement")
        self.find(".ikTabs [value=Motion]").click()
        self.find(".ikStage:not([inert]) .ikDot.selected").wait_for(timeout=90000)
        self.p.get_by_role("button", name="Pin joint", exact=True).click()
        self.p.keyboard.press("Control+z")
        self.p.get_by_role("button", name="Pin joint", exact=True).wait_for()
        self.shot("posing")
        self.click(".ikActions .primary")
        self.click("#presets [value=solid]")
        self.find("#pieceTitle").click()
        options = self.find("#pieceList option")
        options.first.wait_for(state="attached")
        labels = options.all_text_contents()
        # Estimate isolated bright/dark streaks on the far wing. This is
        # diagnostic, because antialiasing differs between GPU backends.
        with Image.open(self.out / "posing.png") as picture:
            pixels = picture.convert("L").load()

            def streak(x, y):
                v = pixels[x, y]
                return any(
                    min(abs(a - v), abs(b - v)) > 24 and (a - v) * (b - v) > 0
                    for a, b in [
                        (pixels[x - 2, y], pixels[x + 2, y]),
                        (pixels[x, y - 2], pixels[x, y + 2]),
                    ]
                )

            self.report["wing_streak_pixels"] = sum(
                streak(x, y) for x in range(395, 527) for y in range(290, 390)
            )
        self.report["parts"] = labels[:12]
        self.shot("assembly")
        for group in ("King Black Dragon", "Scout"):
            body = [i for i, label in enumerate(labels) if label.startswith(group + " · Body")]
            require(len(body) == 1, f"Missing independent body for {group}")
            self.find("#pieceList").select_option(index=body[0])
            require(not self.find("#attachPiece").is_visible(), "Body offered as a detail")
        # Cache snapshots can differ in which accessories are separate shells.
        for index, label in enumerate(labels):
            if " · Detail " not in label or " · inside" in label:
                continue
            self.find("#pieceList").select_option(index=index)
            self.find("#placeBridge").click()
            self.find("#stage .bridgeEditor").wait_for()
            require(self.find("#stage canvas").count() == 1, "Extra bridge canvas")
            require(not self.find("dialog[open]").count(), "Bridge opened in a dialog")
            self.find(".bridgeTools [data-end=detail]").click()
            self.find(".bridgeFields [name=diameter]").fill("0.42")
            self.shot("bridge")
            self.p.keyboard.press("Escape")
            self.find(".bridgeEditor").wait_for(state="detached")
            require(self.find("#placeBridge").is_visible(), "Lost piece selection on cancel")
            self.report["bridge"] = label
            break
        self.find("#pieceTitle").click()
        self.find("#separateFiles").check()
        with ZipFile(io.BytesIO(self.download())) as bundle:
            names = bundle.namelist()
            require(
                len([n for n in names if n.endswith("-body.3mf")]) == 2, "Expected two body files"
            )
            for name in names:
                model(bundle.read(name))

    def gift(self):
        """OSRS equipment, resin, shared project and painting reference."""
        self.click("#game [value=osrs]")
        self.find("#player").click()
        self.find('.gearSlot[data-slot="1"]').click()
        self.find('.gearItem[data-id="6570"]').click(timeout=90000)
        self.find(".gearBottom .primary:enabled").click(timeout=90000)
        self.find("#studio").wait_for(state="hidden", timeout=90000)
        self.ready()
        self.click("#presets [value=sla]")
        self.find("#length").fill("75")
        self.find("#length").blur()
        self.ready()
        self.click("#modes [value=mono]")
        self.report["snapshot"] = self.find("#source").input_value()
        self.shot("gift")
        require(self.find("#monoColor").is_visible(), "No Mono export colour picker")
        self.find("#monoColor").fill("#3279ac")
        self.find("#monoColor").blur()
        self.click("#compare")
        badge = self.find(".wipeLeft")
        badge.wait_for()
        require(badge.get_attribute("aria-pressed") == "false", "Lost original colours by default")
        self.find(".wipeHandle").press("ArrowRight")
        badge.click()
        require("Mono" in badge.inner_text(), "Original did not follow the colour mode")
        require(self.find(".wipeHandle").input_value() == "51", "Changing colours reset the divider")
        self.shot("matched-mono")
        badge.press("Enter")
        require(badge.get_attribute("aria-pressed") == "false", "Could not restore original colours")
        self.click("#compare")
        self.find("#projects").click()
        with self.p.expect_download() as saved:
            self.p.get_by_role("button", name="Save file").click()
        path = saved.value.path()
        require("#3279ac" in path.read_text().lower(), "Colour missing in project")
        self.find("#studio input[type=file]").set_input_files(path)
        self.find("#studio").wait_for(state="hidden", timeout=90000)
        self.ready()
        self.find("#modes [value=mono].on").wait_for()
        cape = self.find("#parts .partItem").filter(has_text="Fire cape")
        cape.wait_for()
        require("Cape · " in cape.inner_text(), "Missing slot and model ID for the Fire cape")
        require(
            "Fire cape" in cape.locator("input").get_attribute("aria-label"),
            "Missing equipment name on the visibility control",
        )
        highlight = cape.locator(".partSelect")
        highlight.click()
        require(highlight.get_attribute("aria-pressed") == "true", "No part selected")
        require(cape.locator("input").is_checked(), "Highlight changed visibility")
        self.shot("selected-cape")
        self.p.keyboard.press("Escape")
        require(highlight.get_attribute("aria-pressed") == "false", "Stale highlight")
        self.shot("restored")
        points, n, palette = model(self.download())
        size = max(max(a) - min(a) for a in zip(*points))
        self.report.update(mm=round(size, 3), triangles=n, colours=sorted(palette))
        require(
            abs(size - 75) < 0.1 and palette == {"#3279AC"}, "Wrong size or colour after reload"
        )
        self.click("#formats [value=stl]")
        stl = self.download()
        require(
            len(stl) == 84 + 50 * n and struct.unpack_from("<I", stl, 80)[0] == n, "STL mismatch"
        )

        # OBJ and GLB use linear RGB. Check the exported data, independently
        # of the swatch and the renderer used to display the preview.
        expected = [((c / 255 + 0.055) / 1.055) ** 2.4 for c in (50, 121, 172)]

        def match(rgb):
            return len(rgb) == 3 and all(abs(x - y) < 0.0001 for x, y in zip(rgb, expected))

        self.click("#formats [value=obj]")
        with ZipFile(io.BytesIO(self.download())) as bundle:
            colours = [
                list(map(float, line.split()[1:]))
                for line in bundle.read("model.mtl").splitlines()
                if line.startswith(b"Kd ")
            ]
            require(len(colours) == 1 and match(colours[0]), "Wrong OBJ diffuse colour")
        self.click("#formats [value=glb]")
        glb = self.download()
        length = struct.unpack_from("<I", glb, 12)[0]
        doc = json.loads(glb[20 : 20 + length])
        index = doc["meshes"][0]["primitives"][0]["attributes"]["COLOR_0"]
        accessor = doc["accessors"][index]
        view = doc["bufferViews"][accessor["bufferView"]]
        start = 28 + length + view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
        require(
            accessor["componentType"] == 5126
            and accessor["count"] == n * 3
            and all(
                match(struct.unpack_from("<fff", glb, start + i * view.get("byteStride", 12)))
                for i in range(n * 3)
            ),
            "Wrong GLB vertex colours",
        )

    def touch(self):
        """Take a textured model from a narrow screen into a digital editor."""
        self.find('#dock [data-panel=parts]').tap()
        if not self.find("#partPanel").evaluate("panel => panel.open"):
            self.find("#partPanel summary").tap()
        part = self.find("#parts .partSelect:enabled").first
        part.tap()
        require(part.get_attribute("aria-pressed") == "true", "Touch selection failed")
        self.shot("touch-highlight")
        part.tap()
        require(part.get_attribute("aria-pressed") == "false", "Touch deselection failed")
        for drawer in ("colour", "save"):
            self.find(f'#dock [data-panel="{drawer}"]').tap()
            require(
                self.p.evaluate("document.documentElement.scrollWidth <= innerWidth"),
                "Horizontal page overflow",
            )
        self.find("#embedTextures").check()
        with ZipFile(io.BytesIO(self.download())) as archive:
            require(
                b"<m:texture2d " in archive.read("3D/3dmodel.model")
                and any(n.endswith(".png") for n in archive.namelist()),
                "Missing embedded maps",
            )
        self.shot("touch")
        self.click("#formats [value=obj]")
        with ZipFile(io.BytesIO(self.download())) as archive:
            require(
                b"vt " in archive.read("model.obj") and b"map_Kd" in archive.read("model.mtl"),
                "Missing OBJ texture references",
            )
        if self.p.evaluate("!!window.runeTimings"):
            (self.out / "touch-before-reload-profile.json").write_text(
                json.dumps(self.p.evaluate("window.runeTimings"), indent=2)
            )
        self.p.reload(wait_until="domcontentloaded")
        self.ready()


SCENARIOS = ("boss", "wings", "battle", "gift", "touch")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="https://ryoshoru.github.io/runeform/")
    parser.add_argument("--out", type=Path, default=Path("pages-results"))
    parser.add_argument("--expect-revision")
    parser.add_argument("--profile", action="store_true", help="Write local browser timings per journey.")
    parser.add_argument(
        "--firefox", action="store_true", help="Run in a visible Firefox window for WebGL checks."
    )
    parser.add_argument(
        "--only",
        choices=("smoke", *SCENARIOS),
        nargs="+",
        help="Choose checks. Use smoke for one export. Omit --only for all five detailed scenarios.",
    )
    args = parser.parse_args()
    args.out.mkdir(exist_ok=True, parents=True)
    results = {}
    with sync_playwright() as pw:
        if args.firefox:
            browser = pw.firefox.launch(headless=False)
        else:
            browser = pw.chromium.launch(
                executable_path=os.getenv("CHROMIUM_PATH"),
                args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
            )
        for case in args.only or SCENARIOS:
            start = time.monotonic()
            report = results[case] = {}
            phone = case == "touch"
            page = browser.new_page(
                viewport={"width": 360 if phone else 1330, "height": 780 if phone else 865},
                has_touch=phone,
            )
            if args.profile:
                page.add_init_script(path=Path(__file__).with_name("profile.js"))
            s = Session(page, args.out, report)
            try:
                page.goto(args.url, timeout=90000, wait_until="domcontentloaded")
                version = s.find('meta[name="runeform-build"]').get_attribute("content")
                require(version, "Missing Runeform build identifier")
                report["build"] = version
                if args.expect_revision:
                    require(
                        version.endswith("." + args.expect_revision[:12]),
                        "Unexpected deployment " + version,
                    )
                s.ready()
                report["snapshot"] = s.find("#source").input_value()
                getattr(s, case)()
                s.ready()
                report["status"] = "pass"
            except Exception as exc:  # noqa: BLE001 - record a failure and still exercise the next journey
                report.update(status="fail", error=str(exc)[:650])
                try:
                    s.shot(case + "-failure")
                except (BrowserError, OSError) as screenshot_error:
                    report["screenshot_error"] = str(screenshot_error)[:180]
            finally:
                if args.profile:
                    try:
                        timings = page.evaluate("window.runeTimings || []")
                        (args.out / (case + "-profile.json")).write_text(json.dumps(timings, indent=2))
                    except BrowserError as error:
                        report["profile_error"] = str(error)[:180]
                report["seconds"] = round(time.monotonic() - start, 1)
                print(case, report, flush=True)
                (args.out / "results.json").write_text(json.dumps(results, indent=2))
                page.context.close()
        browser.close()
    summary = os.getenv("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as file:
            print("## Published Runeform checks\n", file=file)
            print("| Task | Result | Seconds | Snapshot | Build |", file=file)
            print("|---|---|---|---|---|", file=file)
            for task, row in results.items():
                print(
                    f"| {task} | {row['status']} | {row['seconds']} | {row.get('snapshot', '')} | {row.get('build', '')} |",
                    file=file,
                )
    if any(v["status"] != "pass" for v in results.values()):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
