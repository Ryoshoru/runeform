# Test the published app

Use **Actions → Check published Runeform → Run workflow** to check [GitHub Pages](https://ryoshoru.github.io/runeform/) without deploying. The same read-only job follows a successful **Publish Runeform** run on main. That run also checks the deployed build against the publishing commit. Manual runs check whatever is currently public, which can lag behind main. The job reports each result in the run summary and keeps no uploaded artifacts.

## Repeat locally

Use Python 3.12 in a virtual environment. From the repository root run

```sh
python -m pip install -r tests/pages-requirements.txt
python -m playwright install chromium
npm run test:pages
```

For a candidate build, run `npm ci`, `npm run build:pages` and `python -m http.server 8080 --bind 127.0.0.1 --directory site`. In another terminal run

```sh
python tests/pages.py --url http://127.0.0.1:8080/ --out pages-results/candidate
python tests/pages.py --only wings battle --out pages-results/public
```

Pass `--expect-revision` with the published commit SHA to catch a stale deployment. Set `CHROMIUM_PATH` for an existing Chromium install. Each task uses a fresh browser context with real OpenRS2 data, no fixture routes or personal account. A failed task records an error and screenshot and the suite continues. Any failure makes the command exit nonzero. The output folder contains screenshots and `results.json` with build, snapshot, checks and elapsed times. Use different folders to preserve comparisons. Downloads stay in temporary browser storage.

## Scenarios and motivation

| Task | Workflow | Failure signal |
| --- | --- | --- |
| boss | Print a 120 mm RS3 King Black Dragon without distorting its faces. Download Original, repair, then undo. | A repaired 3MF has vertex positions absent from the source, or turning repair off fails to restore it. |
| wings | Check the dragon in Pose Studio and preserve its markings on solid FDM wings. Compare 0.4 mm detail with actual cutouts. | Lost original vertices, missing colour samples, fewer than three of five reference markings in any view, a flat outer wing panel, a bridge across the upper tear, or no geometry change from cutouts. |
| battle | Add and rename a player beside the boss. Cancel an accidental replacement, pin and undo a joint, then print separately. | Missing name, body offered as a detail, or missing body files in the ZIP. Inspect the two studio screenshots for depth artifacts. |
| gift | Equip an OSRS Fire cape. Set a 75 mm resin figure and a single reference colour. Save the project, reopen it and export. | Lost colour, scale, invalid geometry, mismatched STL size, OBJ material or GLB vertex colours. |
| touch | With a 360 × 780 touch viewport, export a textured model for further editing. Reload the page. | Horizontal page overflow, absent 3MF image resources, missing OBJ UV or material references, or reload failure. |

[Character gifts](https://www.reddit.com/r/runescape/comments/14sitqs) and [posing and thickening a cape](https://www.reddit.com/r/runescape/comments/14wknqk) motivated the outfit and studio checks. An [OSRS desk figure](https://www.reddit.com/r/2007scape/comments/1o0pj0r) lost details during conversion. That is why the suite opens exported files and compares rendered markings. [Prusa’s multi-material import guide](https://help.prusa3d.com/article/importing-multi-material-model_121191) describes why separate parts and 3MF both matter. The boss-and-player composition comes from user testing.

## Diagnose a failure

1. Check the build and snapshot first. OpenRS2 or network failures can block startup. Inspect the in-app error and repeat the failing task on the same revision before attributing it to a code change.
2. The desktop visual test assumes the initial dragon, default theme and a 1330 × 865 Top view. It compares small patches against the nearby wing. If the source itself fails, inspect the screenshots before changing sample locations. The isolated streak count in Pose Studio is diagnostic only and depends on GPU antialiasing.
3. Check Original, FDM, physical cuts and a sliced model separately. A shaded marking on a sealed wall cannot transmit light. A colour in a 3MF does not guarantee that a slicer maps it to a particular filament. Test sliced layers, support access, wall strength, joined parts and physical tolerances separately.

For fast offline regressions run `npm test`. For deeper undo and small-screen checks see `tests/scene.py` and `tests/mobile.py`.
