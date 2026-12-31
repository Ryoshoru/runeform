# Test the published app

The publish build runs `npm test` before deployment. After a successful **Publish Runeform** run on main, **Check published Runeform** runs only `smoke` against [GitHub Pages](https://ryoshoru.github.io/runeform/). It verifies the publishing revision, loads the initial model from a real cache snapshot and downloads one 3MF. It checks millimetre units, finite coordinates, triangle indices and nonempty geometry. The check runs after publication, so it cannot block a deployment.

## Run selected checks on the live site

Open **Actions → Check published Runeform → Run workflow**. Leave all boxes clear for the smoke check, select any combination of the five scenarios below, or select **Run all five** to override the individual boxes. Manual runs test the current public version, which may lag behind main. They never deploy. The summary shows pass or fail, duration, snapshot and build. The job does not upload screenshots or other artifacts.

## Repeat locally

Use Python 3.12 in a virtual environment. From the repository root run

```sh
python -m pip install -r tests/pages-requirements.txt
python -m playwright install chromium
npm run test:pages -- --only smoke
```

For a candidate build, run `npm ci`, `npm run build:pages` and `python -m http.server 8080 --bind 127.0.0.1 --directory site`. In another terminal run

```sh
python tests/pages.py --url http://127.0.0.1:8080/ --only wings battle --out pages-results/candidate
```

For mobile parity, run `python tests/mobile.py http://127.0.0.1:8080/` to exercise touch controls, including equipment colours and weapon stance across rotation. Run `python tests/updates.py` to simulate an incomplete deployment followed by a working update in two tabs. The update check serves its own local fixture and verifies that the first tab keeps its draft until the user accepts a reload.

To check shadow rendering in Firefox, run `python -m playwright install firefox` once. Add `--firefox` to the command above and choose a separate output folder. This opens a browser window and requires a display with WebGL 2. The check fails if Firefox reports driver-dependent depth comparison filtering. Automated runs still use Chromium.

For visual changes, capture the same scenarios before and after the edit, rebuilding the local site each time. Open the screenshots side by side and inspect the affected areas. A pass means the listed assertions succeeded. It cannot confirm visual quality across the whole scene. Before substantial releases, omit `--only` to run all five detailed workflows and review the captures. Omitting `--url` targets the live site.

Pass `--expect-revision` with the published commit SHA to catch a stale deployment. Set `CHROMIUM_PATH` for an existing Chromium install. Each task uses a fresh browser context with real OpenRS2 data, no fixture routes or personal account. A failed task records an error and screenshot and the suite continues. Any failure makes the command exit nonzero. Detailed scenarios save screenshots. The output folder includes `results.json` with build, snapshot, checks and elapsed times. Use different folders to preserve comparisons. Downloads stay in temporary browser storage.

## Scenarios and motivation

| Task | Workflow | Failure signal |
| --- | --- | --- |
| boss | Print a 120 mm RS3 King Black Dragon without distorting its faces. Download Original, repair, then undo. | A repaired 3MF has vertex positions absent from the source, or turning repair off fails to restore it. |
| wings | Check the dragon in Pose Studio and preserve its markings on solid FDM wings. Compare 0.4 mm detail with actual cutouts. | Lost original vertices, missing colour samples, fewer than three of five reference markings in any view, a flat outer wing panel, a bridge across the upper tear, or no geometry change from cutouts. |
| battle | Add and rename a player beside the boss. Cancel an accidental replacement, pin and undo a joint, cancel a viewport bridge edit if a loose detail is available, then print separately. | Missing name, body offered as a detail, modal bridge editor, lost selection after cancellation, or missing body files in the ZIP. Inspect the two studio screenshots for depth artifacts. |
| gift | Equip an OSRS Fire cape. Set a 75 mm resin figure and a single reference colour. Save the project, reopen it and export. | Lost colour, scale, invalid geometry, mismatched STL size, OBJ material or GLB vertex colours. |
| touch | With a 360 × 780 touch viewport, export a textured model for further editing. Reload the page. | Horizontal page overflow, absent 3MF image resources, missing OBJ UV or material references, or reload failure. |

[Character gifts](https://www.reddit.com/r/runescape/comments/14sitqs) and [posing and thickening a cape](https://www.reddit.com/r/runescape/comments/14wknqk) motivated the outfit and studio checks. An [OSRS desk figure](https://www.reddit.com/r/2007scape/comments/1o0pj0r) lost details during conversion. That is why the suite opens exported files and compares rendered markings. [Prusa’s multi-material import guide](https://help.prusa3d.com/article/importing-multi-material-model_121191) describes why separate parts and 3MF both matter. The boss-and-player composition comes from user testing.

## Diagnose a failure

1. Check the build and snapshot first. OpenRS2 or network failures can block startup. Inspect the in-app error and repeat the failing task on the same revision before attributing it to a code change.
2. The wing test selects the Runeform theme for its 1330 × 865 Top view of the initial dragon. The background shows through the translucent membrane, so a different theme changes the measured contrast. It compares small patches against the nearby wing. If the source itself fails, inspect the screenshots before changing sample locations. The isolated streak count in Pose Studio is diagnostic only and depends on GPU antialiasing.
3. Check Original, FDM, physical cuts and a sliced model separately. A shaded marking on a sealed wall cannot transmit light. A colour in a 3MF does not guarantee that a slicer maps it to a particular filament. Test sliced layers, support access, wall strength, joined parts and physical tolerances separately.

For fast offline regressions run `npm test`. For deeper undo and small-screen checks see `tests/scene.py` and `tests/mobile.py`.

## Performance checks

Add `--profile` to a local run to save timing files alongside the screenshots. See the [performance review](performance-review.md) for a repeatable worker benchmark, long sculpt tests and how to interpret the timings. Profiling is opt-in. The deployed app collects no timing data from these tests.
