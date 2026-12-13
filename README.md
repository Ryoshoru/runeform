# Runeform · RS3 printable model exporter

A local desktop app for finding RuneScape 3 models, assembling their parts and preparing static geometry for a slicer. Uses [Skillbert’s RSMV](https://github.com/skillbert/rsmv) decoder, [OpenRS2](https://archive.openrs2.org/) snapshots and Three.js. No in-game plugin or account login is needed.

## Start on Windows

Install [Node.js 24 LTS](https://nodejs.org/) or newer. Clone this private repository or extract its ZIP, then double-click **Runeform.cmd**. The first launch installs dependencies and downloads Electron. Keep the console window open while you work.

For a terminal launch on Windows, Linux or macOS, run these commands from the project directory.

```sh
npm ci
npm start
```

For browser mode, run `npm run web` and open [127.0.0.1:38673](http://127.0.0.1:38673). The web server binds only to loopback. The desktop app uses an ephemeral loopback port and a sandboxed renderer. A WebGL 2 capable browser is required.

## Try a first print

1. Open **NPCs → King Black Dragon**, or type **50** and press Enter. This is the default selection. Initial loading can take a little while as the indexes are downloaded and decoded.
2. Drag to orbit, right-drag to pan and scroll to zoom. Press **F** to frame the model and **/** to search.
3. Switch between body and head where available. Uncheck individual model IDs to hide them. Use **+** beside another result to append its default variant. Expand a part to change its translation in game units, yaw around the shared origin or scale. Opening a result normally, changing variant or switching snapshot replaces the assembly. Edits are in memory.
4. Set the longest side of the combined visible geometry in millimetres. Everything is centred in XY and placed on Z = 0. Start with **120 mm**, **FDM solid**, **Fine**, **Light**. Compare the horns and wings against **Original**. To retain detail, try **High** with no extra thickening.
5. Export **3MF** and inspect the layer preview in Bambu Studio or another slicer. Verify bed contact, separate islands, wall thickness and support placement before printing.

## Data sources and search

- The default source is the newest listed English live RS3 snapshot. The selector includes recent historical builds from 910 onward. Cache compatibility varies. If an update breaks decoding, try **#2798**, build 952.1 from 11 December 2026.
- Search uses internal cache names and a short list of friendly aliases. Words may be entered in any order. Results are limited to 60. Some assets have cryptic names or no name. Enter a numeric ID in the correct category to bypass name lookup. NPC, item, scenery and raw model IDs are separate namespaces.
- The app downloads indexes, name tables and required JS5 groups on demand. It checks group CRCs and reuses downloaded data in `~/.rs3-printable`. The snapshot list refreshes on launch after an hour. Close the app and delete this directory to clear downloaded data. Set `RS3_DATA` to change the directory.
- If the folder containing `js5-47.jcache` is found under `%ProgramData%\Jagex\RuneScape`, a **Local NXT cache** option appears. Override the directory with `RS3_CACHE` and the local build number with `RS3_BUILD` (defaults to 952). SQLite files are opened read-only. Missing groups are common in partial caches. Switch to OpenRS2 if needed. The app still attempts to refresh the snapshot list on startup.
- No models ship with the project. OpenRS2 receives requests for the snapshot list and selected remote data. Search text is processed on your machine.

## Geometry and limitations

| Mode | Operation |
| --- | --- |
| Original | Retain the decoded visible triangles in the static pose, with axis conversion, assembly transforms and scaling. |
| Clean | Remove duplicate faces and degenerate triangles. This can remove intentional two-sided faces. |
| FDM solid | Sample the surface on a voxel grid, dilate by 0–3 layers, fill enclosed voids, extract a surface with marching tetrahedra, smooth it and refit the requested length. |

Voxel detail controls samples across the longest dimension. The grid pitch is approximate after smoothing and rescaling. Thickening affects all surfaces and can close gaps, soften edges and fuse nearby parts. Enclosed cavities are intentionally filled. Large jobs are limited to one million reconstructed faces. Try a coarser setting if that limit is reached.

The checks count edges with one incident face, edges with excess faces or conflicting winding, and vertex-connected shells. They do not prove printability or detect all self-intersections. The app preserves disconnected parts so you can decide which ones to remove.

STL and 3MF use millimetres and Z-up. The 3MF contains a single mesh object without slicer settings. GLB uses metres and Y-up. All formats export the visible assembly as static geometry. Textures, colours, rigs, animations, runtime morphs, certain part offsets, terrain deformation and player appearances are outside this version. Some configurations reference no standalone model. The first release does not provide automatic supports, nozzle-specific wall checks, a plinth or multicolour painting.

## Development

- `src/cache.js` adapts OpenRS2 and NXT SQLite data to RSMV. The npm lockfile pins RSMV to [a92b892](https://github.com/skillbert/rsmv/tree/a92b8920b9b9842adde78822646ecad1a6f4fc15).
- `src/models.js` resolves variants and decodes highest-detail meshes. `src/server.js` serves the UI and read-only API.
- `ui/preview.js` renders the scene. The worker runs mesh analysis, reconstruction and STL/3MF encoding away from the viewport.
- `npm test` rebuilds and runs offline tests. To include real cache integration on PowerShell, run the following.

```powershell
$env:RS3_LIVE = "2798"
npm test
Remove-Item Env:RS3_LIVE
```

Cache 2798 resolves NPC 50 to 77889, 77892, 77893 and 77890, totalling 9,087 source triangles. The integration test also covers NPC 5917, item 2353, scenery 1276, raw model 77889 and name lookup. Set `RS3_LIVE` to `local` for a populated local cache.

## Attribution and use

Private development project for personal use. RSMV declares `GPL-4` in its package metadata. Confirm the intended licence before redistributing builds or derivative code. Keep game assets and exports out of Git. Review the [Jagex Fan Content Policy](https://legal.jagex.com/docs/policies/fan-content-policy) before sharing any work.

Created using intellectual property belonging to Jagex Limited under the terms of Jagex's Fan Content Policy. This content is not endorsed by or affiliated with Jagex.
