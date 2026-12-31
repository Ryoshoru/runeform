# Runeform performance review · 31 December 2026

**Priorities.** Shorten the first model load, reuse print preparation when only the colour output changes, and speed up automatic cuts and local repair. Keep geometry validation in the export path. Assembly identification and long sculpt sessions are addressed in this change.

## What was measured

Local Pages builds in headless Chromium with software WebGL (SwiftShader), real OpenRS2 cache data, Node 24 for the brush benchmark. The main test model is RS3 King Black Dragon, NPC 50, snapshot 2802, longest side 120 mm. The workflow tests also include a second actor and a 75 mm OSRS character with a Fire cape from snapshot 2807.

Worker results below are **median milliseconds over three runs** with a single warmed mesh worker. They include message transfer and scheduling but exclude UI assembly, drawing, file saving and network fetches. Browser journeys ran on a shared host with other tests. Some screenshot captures exceeded 15 seconds and were retried with a longer capture timeout. Treat timings as a guide to where to investigate, especially when comparing different runs. Neither these timings nor a passing visual check predict frame rates on a physical phone or desktop GPU.

| Action | ms | What was included |
| --- | ---: | --- |
| Original | 36 | 9,082 faces. The first cold worker request took 1,167 ms once. |
| Hide one part / restore previous visibility | 19 / 8 | Raw geometry, worker only. Rebuilding the visible buffers adds work. |
| Original repair | 153 | 9,087 faces. The separate 3MF check found zero new vertex positions. |
| Four-colour palette | 32 | Quantization of the repaired mesh |
| SLA Solid / Reinforced / Hollow | 450 / 3,310 / 1,845 | 12,198 / 12,240 / 15,516 faces |
| FDM Balanced | 2,885 | 0.4 mm nozzle, local fixes and reinforcement |
| SLA smoothing, one level | 732 / 2,854 / 485 | Preserve points / Loop / Taubin, respectively. Taubin retains a lower face count. |
| Resin risks / wall thickness / tips | 161 / 562 / 29 | Separate inspections of the same SLA solid |
| Original preview / deviation / intersections | 4 / 265 / 163 | Separate inspections |
| Comparison reference / piece review | 17 / 25 | Returning the source and finding pieces, excluding view creation |
| Add plain round base / wrapped rock | 178 / 1,355 | Same prepared figure, 13,126 versus 61,790 total faces |
| Prepare Move / Sculpt | 261 / 253 | Plain base, excluding UI BVH construction and first draw |
| Automatic split | 5,724 | Keyed plug, 4 mm diameter. Range 3,921–7,233 ms. |
| Manual cut rejection | 229 | The plane halfway up Z failed safety checks in all runs. This is a rejection time. |
| Tolerance coupon / split STL archive | 133 / 125 | After successful automatic planning |
| Colour 3MF / Mono STL | 317 / 19 | Standalone SLA mesh, no embedded images |

## Assembly and sculpting changes

**Select a part by name.** The worker supplies the bounds of the assembly before fitting and of the posed source after print transformations. The viewport places only the chosen part in that coordinate frame. Selection took 2.4 ms of median synchronous handler time over 32 programmatic clicks. This excludes the next frame. Highlighting issues no mesh request. The test switched between dragon heads and checked identical exported positions, triangle count and palette with and without selection. The gold tint identifies a source part, including a faint silhouette where it is occluded. Intersections, new walls, excluded fragments, cutouts and the base can change the final printable surface.

**Long brush sessions.** The old 256 limit counted interpolated samples. The new safety bound is 32,768 per layer, independent of the 20-entry sculpt undo history. Terrain uses 8 mm spatial cells. Freeform skips blocks of 32 vertices outside the brush and updates their bounds following each deformation. A terrain stroke over existing freeform work now replays only the touched top vertices. A full rebuild still runs on undo, changing the seated surface and reopening a project.

| Samples per layer | Terrain linear → indexed | Freeform full scan → indexed |
| ---: | ---: | ---: |
| 256 | 149.2 → 14.7 ms | 32.6 → 17.2 ms |
| 2,048 | 1,985.8 → 56.3 ms | 233.2 → 97.2 ms |
| 8,192 | 324.3 ms indexed | 409.4 ms indexed |
| 32,768 | 1,348.8 ms indexed | 1,812 ms indexed |

These are medians of Node process CPU time across three runs after warm-up on an 80 × 80 × 4 mm rectangular field with 42,025 top vertices and 93,842 total vertices. The deterministic stroke pattern distributes 4 mm brushes over the surface. The two shorter runs check identical arrays against linear reference code, including a synthetic replay beyond the previous input limit. Large brushes concentrated in one spot can be slower. The benchmark uses CPU time because scheduling distorted wall times. At 2,048 samples, indexed Freeform elapsed time ranged from 95 to 952 ms in two trials under competing loads, even exceeding the full scan in the slower trial. This measures replay alone. It excludes drawing, mesh union and file I/O.

In a separate browser test, a saved dragon project had 600 terrain and 600 freeform samples. Adding a terrain dab, undoing it, reapplying, then adding a freeform dab on an exposed patch left 601 in each layer. Apply, 3MF export, saving and reloading succeeded. The base update took 1,929 ms, 3MF generation 302 ms and the mesh rebuild on reopen 2,638 ms. Freeform ignores a click through a foot to protect occluded areas. The 6 mm maximum terrain rise at any one point is independent of sample count.

The five browser journeys passed. The narrower mobile interaction run also exercised gallery variants, equipment, hairstyles, posing, moving the figure on its base, contact and sculpt controls, the underside lock, inspection, and switching between compact and wide layouts. Cached upgrade checks passed. These additional checks establish functional coverage only. Continuous frame rates, peak heap, every equipment combination, and actual printer output remain unmeasured.

## Where to improve next

1. **First load and model browsing.** The boss journey spent 4.4 s obtaining the snapshot list and 10.1 s on the model request, including worker startup, cache access and decoding. In the long sculpt test reopening the same model took 215 ms in the cache worker. These were different sessions. Instrument the network, IndexedDB, decode and texture stages separately before changing cache policy. Show the previous verified snapshot immediately on a return visit while refreshing the list in the background. Keep projects pinned to their saved snapshot. For the gallery, outfit, dyes and hair, prioritise visible previews and cancel stale requests after a search or slot change.
2. **Print preparation.** In the wing journey, 0.4 mm colour detail took the mesh from 12,198 to 94,140 triangles. The worker currently redoes preparation on a detail change. Cache the pre-colour surface and face mapping with a bounded memory budget. Invalidate for changed topology, physical cutouts, transforms, pose, wall settings or geometry edits. Compare triangle positions, mapped colours and memory after repeated changes. Profile reinforcement and local crossing fixes by pass before changing any thresholds.
3. **Split planning.** Ranking, constructing candidate solids and checking both halves are distinct costs. Measure each separately. Cache the uncut mesh's intersection report and spatial index across retries, invalidate on geometry change, and let users cancel between candidates. Keep the final connector-clearance and closed-shell checks on both pieces. Coupon and archive generation are much cheaper than the search.
4. **Viewport, pose and bridges.** Software rendering showed long stalls around Pose Studio entry and bridge setup. The battle journey took 1.66 s from opening the bridge editor to a second animation-frame callback. This includes scheduling and rendering. Time bridge surface extraction, nearest-point search and first draw separately. Reuse an immutable body tree until the mesh changes. Verify orbit, zoom, wireframe, playback, joint drags and object movement on real hardware. Test reusing the 2,048-square shadow map when only camera or selection changes. Preserve the existing lightweight animation preview and commit-on-release behaviour.
5. **Sculpt, contact paint and colour paint.** The editor still refits the full base picking tree after changes. Track touched nodes and compare partial refit hits with a full rebuild. For painting, measure the first lazy tree build, large flood fills, GPU colour uploads and the final full colour refresh separately. Try partial buffer updates for sparse edits. Retest locked bottoms, foot contacts, mixed layers, undo and edge hits.
6. **Projects, inspection and exports.** History serializes the whole recipe and can retain 18 snapshots. Measure heap and autosave quota with dense paint plus both sculpt layers at capacity. Share unchanged layers between history entries and keep a full snapshot for file saves. Cache diagnostics by geometry and target. Compare 3MF XML generation and compression with texture encoding before optimizing. The OSRS workflow also verified OBJ, GLB and STL, and the touch workflow checked textured 3MF and OBJ. No isolated encoding time was measured for OBJ or GLB.

## Reproduce

Build with `npm run build:pages` and serve `site/` on localhost as described in [Pages testing](pages-testing.md). From a second terminal run the following separately on an idle machine for more stable comparisons.

```sh
python tests/pages.py --url http://127.0.0.1:8080/ --profile --out pages-results/profile
python tests/profile-tools.py --url http://127.0.0.1:8080/
node tests/sculpt-bench.mjs
python tests/mobile.py http://127.0.0.1:8080/
```

The optional profile files contain task labels and millisecond timings. A `cache/` entry includes asynchronous I/O. A `send/` entry is the synchronous portion of a post and is already included in the response time. A `frame/` entry measures a click through two animation-frame callbacks, which can occur before an asynchronous action finishes. Long tasks overlap other measurements. Do not sum them. The worker benchmark intentionally reuses one worker to separate computation from repeated startup. Run the same snapshot at the same size, compare rendered scenes and exported meshes, and report hardware, cold versus warm state and any failed operations. The timing scripts are manual and collect no production telemetry.
