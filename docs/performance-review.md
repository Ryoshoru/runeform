# Runeform performance review · 31 December 2026

**Priorities.** Shorten the first model load, reuse print preparation when only the colour output changes, and speed up automatic cuts and local repair. Keep geometry validation in the export path. Assembly identification and long sculpt sessions are addressed in this change.

See the [equipped player retest](#reusing-wall-workers-on-an-equipped-player), [parallel wall measurements](#parallel-wall-measurements-against-ca92611), [4× smoothing and viewport benchmarks](#smoothing-and-interactive-tools-against-64ffbb6) and the [earlier benchmark](#follow-up-benchmark-against-c3f37b9) for the implemented changes and exact geometry comparisons.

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

## Follow-up benchmark against c3f37b9

The candidate and [previous release](https://github.com/Ryoshoru/runeform/commit/c3f37b9147099318562365d597cf1fb0ba224250) used the same saved worker inputs. No cache assets or project files are included in Git. These are elapsed times on a shared Linux host (AMD EPYC 9V74, Node 24.24), with three paired runs per operation and alternating execution order. Each implementation kept its own worker state. Cloning and comparison were outside the timed interval. Timings include JIT compilation and garbage collection. Small differences need more runs.

### What changed

- Archive lookup overlaps startup. Up to four part decodes per RS3 model can overlap, with original part order preserved. Pages remembers one eligible primary NPC per game in the existing browser cache, keyed by build, snapshot, ID and variant. The estimated limit is 8 MiB per game. Missing textures, player appearances and scene edits are excluded. Changing the build or snapshot causes a miss. Clearing the browser cache removes these entries.
- A texture-only edit can reuse the uncoloured print surface and its face mappings. The worker drops this cache above 250,000 combined input, reference and output face entries. Other geometry edits rebuild the surface. Refinement rechecks a face when a neighbour splits one of its edges. It skips unchanged texture probes between passes.
- Wall checks traverse the same spatial tree and use the same double-sided Three.js triangle intersection without building full picking results. Local edits reuse the previous normals and areas, testing changed faces before any rollback. The original size, movement, crossing and connectivity checks still apply.
- Split retries reuse the uncut target's tree and intersection scan. Automatic cuts can also reuse ranked planes for the same target, colour and guard inputs. Each new pair still goes through solid construction, clearance, volume and surface validation. Multiple-shell candidates can fail early.

### Browser startup

Three fresh Chromium contexts per version on localhost, each followed by a reload in the same context. Measurements run from navigation to an enabled Export button on the default RS3 dragon. This includes remote OpenRS2 access and software WebGL. All twelve model requests produced the same ordered part data including colours.

| Median | Previous | Candidate |
| --- | ---: | ---: |
| Fresh context | 17.39 s | 16.42 s |
| Reload | 8.33 s | 2.95 s |
| Model request during reload | 4.63 s | 0.10 s |

Fresh loads ranged from 13.30 to 19.54 s previously and 13.62 to 22.58 s on the candidate. Treat cold startup as inconclusive. Reload gains depend on an eligible cache hit. The browser cache does not accelerate the first visit after a new release.

### Geometry and timings

The dragon uses 120 mm maximum extent, a 0.5 mm SLA wall, a 0.7 mm reinforced target or a 0.45 mm FDM target. The player test uses 40 mm maximum extent and the reinforced profile. The automatic split uses a 4 mm keyed connector with 3 mm depth. The retry changes clearance from 0.18 to 0.20 mm.

| Operation | Previous median | Candidate median | Time change |
| --- | ---: | ---: | ---: |
| Original | 24 ms | 25 ms | +3% |
| SLA solid | 252 ms | 416 ms | +65% |
| Automatic split | 3,674 ms | 2,168 ms | -41% |
| Adjust connector clearance | 3,013 ms | 1,816 ms | -40% |
| Switch split alternative | 11 ms | 18 ms | +61% |
| Reinforced SLA | 1,598 ms | 1,157 ms | -28% |
| Balanced FDM | 1,492 ms | 1,500 ms | +1% |
| Enable 0.4 mm detail | 4,487 ms | 1,819 ms | -59% |
| Restore face colours | 1,559 ms | 11 ms | -99% |
| Physical cutouts with detail | 9,150 ms | 7,044 ms | -23% |
| Reinforced SLA, 4× smoothing | 5,575 ms | 5,098 ms | -9% |
| Player, reinforced SLA | 2,263 ms | 1,619 ms | -28% |
| Player, reinforced SLA, 4× smoothing | 5,794 ms | 5,376 ms | -7% |

All 39 paired comparisons matched exactly, including vertex buffers, face order, colours, piece assignments, split previews and diagnostics. The detail switch retained the 12,198-triangle solid and produced 94,140 triangles with refinement. No wall target, clearance or smoothing level was reduced.

A separate pass on newly captured inputs matched all 13 STL and 13 full-colour 3MF exports, including split parts. STL bytes and the uncompressed files inside 3MF archives were identical. The browser wing journey also compared the 3MF model XML after switching from face colours to 0.4 mm detail, back to face colours and then to 0.4 mm again. Both round trips matched byte for byte.

Percentages use unrounded timings. The small operations were noisy. Plain SLA took 649/227/252 ms previously and 688/416/179 ms on the candidate. A follow-up of 12 paired Original → plain SLA runs with normal texture-free payloads measured 211 vs 221 ms for SLA and 20 vs 20.5 ms for Original. Keeping face mappings can add work to the first preparation. There is no demonstrated gain for plain SLA, Original, Balanced FDM or switching an existing split alternative.

The isolated wall scan on a 41,734-face smoothed surface returned identical distances and opposite-face IDs in five paired runs (median 1,649 vs 1,080 ms). A separate test checks 3,000 rays against the library's original first-hit query, including parallel rays and edge ties. These cases do not prove equivalence on all possible meshes.

### Repeat the exact comparison

Use two checkouts with their locked dependencies installed. Serve the baseline Pages build on localhost port 8081 and the candidate on port 8080. Keep captures outside the repository. Optionally add `--player /path/to/figure.runeform` when capturing a single-player project. Use a fresh capture directory for each experiment.

```sh
python tests/compare-startup.py http://127.0.0.1:8081/ http://127.0.0.1:8080/
python tests/profile-tools.py --url http://127.0.0.1:8080/ --capture /tmp/runeform-inputs
node tests/compare-geometry.mjs ../runeform-baseline /tmp/runeform-inputs 3
node tests/compare-geometry.mjs ../runeform-baseline /tmp/runeform-inputs 1 --exports
```

The runner fails on the first unequal worker response. The optional export pass compares STL bytes and all uncompressed 3MF entries, including each part in split downloads. ZIP timestamps are excluded. Run the normal benchmark separately to keep export allocations out of subsequent timings.

## Smoothing and interactive tools against 64ffbb6

The [previous build](https://github.com/Ryoshoru/runeform/commit/64ffbb6f0e9c9ded7af914640d974b6fec329fbf) spent about 1% of the CPU profile in subdivision itself. In two runs of the dragon and equipped player with 4× Preserve points and SLA Reinforced, intersection checks including repair retries accounted for about 35% and wall measurements about 32%. Smoothing multiplies the number of input triangles passed into print preparation. Every face of the repaired solid still needs four wall probes for reinforcement. The time spent on local fixes depends on how many faces overlap.

Full scans now walk a flat list of bounding boxes in the tree's original order. When a possible repair fails, Runeform updates the tree and rechecks the affected triangles. It retains the original acceptance checks and pair ordering. Wall probes reuse triangle positions on surfaces up to 250,000 faces. Large surfaces still read the positions directly to limit memory use.

### Print worker

Five alternating paired rounds on Node 24, using the same snapshot 2802, 120 mm dragon and 40 mm equipped player as above. Values are median elapsed milliseconds in the worker after the browser tests finished. They exclude input cloning, message transfer, viewport rebuild and GPU drawing. The first 4× request for each recipe in the benchmark requires a fresh calculation. Only the return to 4× hits the two-entry cache. The repair-only case uses the same 0.7 mm wall as Reinforced with reinforcement switched off.

| Operation | Previous ms | Updated ms | Change |
| --- | ---: | ---: | ---: |
| Dragon, Original 4× | 68 | 79 | +15% |
| Dragon, SLA Solid 4× | 742 | 786 | +6% |
| Dragon, crossing repair only 4× | 1,914 | 1,426 | -25% |
| Dragon, SLA Reinforced 4× | 4,238 | 3,939 | -7% |
| Dragon, return to Off (uncached) | 991 | 1,088 | +10% |
| Dragon, return to 4× (cached) | 5,003 | 1 | >99% less time |
| Player, SLA Reinforced Off | 1,707 | 1,659 | -3% |
| Player, SLA Reinforced 4× | 4,346 | 4,127 | -5% |

The first run includes warm-up. Percentages use unrounded times. Original, plain SLA Solid and the uncached switch to Off had higher medians. Original and plain Solid skip the two expensive checks optimised here. Plain Solid ranged from 573 to 1,544 ms before and 526 to 1,384 ms after. Four of its five paired runs improved despite the higher median. Treat these smaller differences as inconclusive.

Switching smoothing settings reuses the loaded assembly. The worker remembers two recent eligible outputs, each limited to 80,000 source and 80,000 result faces. Changes to visibility, smoothing, print settings, detail or base select a different entry. Painted base contacts and project restoration bypass storage. A return to 4× can still take time to transfer and render, and a new scene or a large result needs fresh processing.

Verification compared every worker response exactly. On 60 additional seeded sets of intersecting triangles, the ordered crossing pairs, wall reports, repairs and reinforcement also matched the previous implementation. A separate export pass checked all eight smoothing cases and the 13 broader cases above. STL bytes and the uncompressed 3MF entries matched, including split downloads. In a separate browser run under load, the first 4× calculation through an enabled export button took 11.53 s and the return to 4× took 1.25 s, including the browser update. The test switched the reinforced dragon between Off (12,240 faces) and 4× (41,872 faces) and compared both restored 3MF archives against their first downloads.

### Viewport, Pose Studio and sculpting

A 14-step mouse drag in Chromium on SwiftShader at 1,240 × 830 produced these counts. Buffer sizes count data sent with WebGL bufferSubData during the drag. Each brush stroke placed four dabs.

| Interaction | Measured work | Previous | Updated |
| --- | --- | ---: | ---: |
| Orbit the dragon | Draw calls | 938 | 504 |
| Orbit the dragon | Shadow draws | 434 | 0 |
| Move a joint | Uploaded bytes | 4,579,848 | 1,335,360 |
| Move a joint | Joint control attribute changes | 1,456 | 14 |
| Terrain | Uploaded bytes | 1,656,360 | 54,948 |
| Freeform | Uploaded bytes | 1,656,360 | 52,536 |

A static scene reuses the light's shadow map through camera moves. Comparison, animation and changes to shadow casters refresh it. Pose Studio updates groups of 32 corners affected by changed bones. Sculpting refits the picking tree around the previous positions of touched vertices and uploads the modified ranges. Undo and surface replacement still rebuild the complete buffer.

The orbit, pose and terrain captures matched pixel for pixel. Freeform differed in 60 pixels with a maximum channel difference of 9/255. Direct tests compared full and partial buffer updates and matched 400 picking rays, including the side and unlocked underside. Total replay times in seconds were 3.69 → 2.62 for orbit, 1.95 → 2.09 for pose, 11.57 → 17.97 for terrain and 17.89 → 13.52 for freeform. These single software-rendered drags ran under varying load. These measurements establish reduced work. Hardware frame rates still need separate testing.

In a synthetic local-edit benchmark, 100 rotations of one joint on a 100-joint, 27,000-corner rig took 285 → 26 ms of CPU time. On an 80 mm square base, 100 freeform dabs with a 4 mm radius took 1,579 → 136 ms. Both comparisons use the median of five runs after a warm-up and check the final positions exactly. They exclude browser layout, GPU uploads and drawing. Larger edits that affect most bones or the entire base have less opportunity for reuse.

Use the same fixtures and two servers as above. Run the interaction script on each build with separate output directories and compare the screenshots.

```sh
node tests/compare-geometry.mjs ../runeform-baseline /tmp/runeform-inputs 5 --smoothing
node tests/compare-geometry.mjs ../runeform-baseline /tmp/runeform-inputs 1 --smoothing --exports
node tests/interaction-bench.mjs
python tests/profile-interactions.py http://127.0.0.1:8081/ /tmp/previous
python tests/profile-interactions.py http://127.0.0.1:8080/ /tmp/current
```

## Parallel wall measurements against ca92611

Compared with [the previous release](https://github.com/Ryoshoru/runeform/commit/ca9261155eeea039bf2759f4330a6b26928eb27c), wall inspection and the before and after checks for reinforcement now share the work across browser workers. The print worker builds one spatial index and packs it in traversal order. Helpers receive private copies of the triangle data, index and double-precision normals. Each worker tests four points on its assigned faces against the **entire** mesh. Any worker can protect a face assigned to another worker. Runeform combines all protection flags and sums thin areas in the original face order before making repair decisions.

The dragon used two helpers and the player one, in addition to the existing print worker. Runeform uses up to three helpers, leaves one logical core for the interface and limits copies for large meshes. It scans locally below 16,000 faces, above 250,000 faces or with fewer than three reported logical cores. That version expired helpers after 15 seconds of inactivity. If a helper fails, the print worker discards partial results and reruns the complete scan locally. The app caches the helper module for offline use.

### Chromium results

Each row uses five alternating paired rounds on localhost with Chromium 158 reporting nine logical cores, RS3 snapshot 2802, SLA Reinforced at 0.7 mm, 4× Preserve points, no base or texture refinement. The dragon measured 120 mm along its longest side (41,872 faces), the equipped player 40 mm (36,592 faces). The figures below are median elapsed milliseconds. Preparation includes repair, verification, worker messaging and returning the geometry. Inspection is a separate request on that result. Both exclude model downloads, loading the main worker module and viewport rendering. Helper startup is included.

| Operation | Previous ms | Parallel ms | Change |
| --- | ---: | ---: | ---: |
| Dragon, fresh preparation | 5,664 | 5,288 | −7% |
| Dragon, wall inspection after fresh preparation | 932 | 752 | −19% |
| Dragon, switch from Off to 4× | 4,432 | 4,374 | −1% |
| Dragon, wall inspection after switching | 859 | 723 | −16% |
| Player, fresh preparation | 4,707 | 4,939 | +5% |
| Player, wall inspection after fresh preparation | 708 | 809 | +14% |
| Player, switch from Off to 4× | 4,569 | 5,110 | +12% |
| Player, wall inspection after switching | 748 | 647 | −14% |

The fresh run started a new print worker for each model and build. The smoothing switch first prepared the same model with smoothing off, then timed switching to 4× in that worker. Neither sequence used a cached 4× result. Shared CPU load, startup and the cost of copying data affect the gains. Compare each row against its own baseline. A faster wall scan does not guarantee a faster complete print preparation.

In a separate tuning run, using two helpers for the player increased the median 4× switch time from 4,808 to 6,321 ms even as inspection fell from 864 to 689 ms. Limiting that mesh to one helper reduced the switch penalty in a second trial (4,309 to 4,852 ms). Deferring all helpers until inspection made the first inspection slower (817 to 925 ms). The table reports the one-helper retest for the player and the unchanged two-helper measurements for the dragon.

The browser replay checks for real helper responses and compares vertex, face, colour, wall and inspection buffers byte for byte. The Node comparison runs the same helper module in worker threads and also checks all opposite-face IDs, protected faces, diagnostic counts, thin area, the complete worker result, STL bytes and each uncompressed 3MF entry.

### Repeat the wall benchmarks

Use the captured inputs described above, optionally including a player. Build both checkouts with `npm run build:pages`. Run each benchmark separately and keep the inputs local.

```sh
python tests/compare-walls.py ../runeform-baseline/site /tmp/runeform-inputs
python tests/compare-walls.py ../runeform-baseline/site /tmp/runeform-inputs --switch
node tests/compare-geometry.mjs ../runeform-baseline /tmp/runeform-inputs 1 --walls --exports
```

## Reusing wall workers on an equipped player

I replayed a 40 mm RS3 player from snapshot 2802 in Chromium 158 on a shared host reporting nine logical cores. The 4× mesh had 36,592 faces with Preserve points, SLA Reinforced, a 0.7 mm wall target, no base and no texture refinement. The comparison used the same saved input across the [sequential build](https://github.com/Ryoshoru/runeform/commit/ca9261155eeea039bf2759f4330a6b26928eb27c), [first parallel build](https://github.com/Ryoshoru/runeform/commit/96a2f302ddef03d7da15035294e3e65c0ac5556b) and this revision.

The original parallel code already kept its print worker across smoothing changes. The smaller preview ran locally, so the first 4× scan could still start a cold helper. In two diagnostic runs the print worker waited 403–422 ms for that first reply after finishing its own rays. Sending each request took 3–18 ms synchronously. Waiting includes scheduling and execution on the other thread. The two scans also repeated vertex lookups for each candidate triangle.

- Load helpers during repair and keep them available for 60 seconds of inactivity. Medium reinforced previews can warm one helper for a subsequent 4× edit. Busy jobs still cancel on replacement.
- Send the face indices once per reinforcement pair, derive double-precision normals locally and return only each helper's distance and opposite-face samples. Keep the full protection mask for hits crossing worker boundaries. The player's two requests fell from 4,178,192 to 1,982,672 bytes of typed-array inputs (−53%).
- Resolve corners once per scan up to 80,000 faces per worker. Refit spatial bounds for provisional edits and preserve the original pair and ray tie order when accepting a result.
- Reuse the verified wall report only for the same worker-owned positions, indices and target. Skip reuse after a translation to the print bed. A different target forces a fresh measurement.

### Equipped player timings

The switch test starts a new print worker, prepares the unsmoothed model and times the first change to 4×. Six rounds cover every order of the three builds. Each scan is a separate request. Times are median milliseconds including messaging, excluding downloads, the print worker module import and viewport rendering. Shared CPU load varied between runs.

| Operation | Sequential | First parallel | Updated |
| --- | ---: | ---: | ---: |
| Initial preparation with smoothing off | 2,454 | 2,375.5 | 2,617 |
| Switch to 4× | 6,594.5 | 5,503 | 5,439 |
| Show walls at the same target | 998.5 | 679.5 | 5 |
| Switch and show walls together | 7,486.5 | 6,320 | 5,463 |
| Scan again at 0.71 mm | 937 | 653.5 | 598 |

The combined row takes the median of each run's total. The updated switch beat the sequential build in all six rounds and the first parallel build in four. The median switch improved 17.5% over sequential, but only 1.2% over the first parallel build, which is within the observed variation. The previously observed slowdown varied by run. Including the initial preview, the median time through the 4× result was 8,971 ms sequential, 7,782 ms first parallel and 8,102 ms updated. The clearest gain came when opening the wall overlay. A preliminary trial reducing messages and reusing workers without the corner cache still took 5,707 ms versus 5,379 ms sequential. The trials had different CPU loads and do not isolate the effect of any single change.

Three fresh 4× preparations with no unsmoothed preview took 7,293 ms sequential and 6,460 ms updated. In a separate three-pair SLA Solid control the switch took 1,531 ms sequential and 1,694 ms updated. Solid sent zero helper requests during preparation. A follow-up isolated preparation without either diagnostic, with all six build orders. Its medians were 1,218.5 ms sequential, 1,142.5 ms first parallel and 1,185 ms updated. The updated times ranged from 943 to 2,449 ms. These controls show no consistent change for plain Solid.

### Geometry verification

The timed runs preceded a compatibility check for open tabs using the old helper protocol. The new protocol still returns compact arrays. The browser compared positions, index order, colours, both wall overlays and aggregate counts exactly. A second target forced real worker replies to guard against accidental cache hits and silent fallback. The Node replay also compared the complete worker responses, opposite-face IDs, protection masks, STL bytes and all decompressed 3MF entries. ZIP timestamps were excluded. The 13 broader export cases also matched. In the editor, cycling 4× off and on and changing the figure size to 43 mm and back to 40 mm restored the exact original 3MF entries. An additional local check on 80 seeded sets of overlapping boxes matched the sequential crossing order, repair, reinforcement and reports, including 48 translations to bed height. These comparisons cover the tested inputs, without claiming equivalence for every possible mesh.

### Reproduce the comparison

Use the capture commands above and build each revision with its locked dependencies. Keep private captures outside the repository.

```sh
python tests/compare-walls.py ../sequential/site /tmp/runeform-inputs --only player --parallel ../parallel/site --switch --rounds 6
python tests/compare-walls.py ../sequential/site /tmp/runeform-inputs --only player --rounds 3
python tests/compare-walls.py ../sequential/site /tmp/runeform-inputs --only player --switch --solid --rounds 3
python tests/compare-walls.py ../sequential/site /tmp/runeform-inputs --only player --parallel ../parallel/site --switch --solid --prepare-only --rounds 6
node tests/compare-geometry.mjs ../sequential /tmp/runeform-inputs 1 --walls --exports
```

## Original recommendations and remaining work

1. **First load and model browsing.** The boss journey spent 4.4 s obtaining the snapshot list and 10.1 s on the model request, including worker startup, cache access and decoding. In the long sculpt test reopening the same model took 215 ms in the cache worker. These were different sessions. Instrument the network, IndexedDB, decode and texture stages separately before changing cache policy. Show the previous verified snapshot immediately on a return visit while refreshing the list in the background. Keep projects pinned to their saved snapshot. For the gallery, outfit, dyes and hair, prioritise visible previews and cancel stale requests after a search or slot change.
2. **Print preparation.** In the wing journey, 0.4 mm colour detail took the mesh from 12,198 to 94,140 triangles. The baseline worker redid preparation on a detail change. Cache the pre-colour surface and face mapping with a bounded memory budget. Invalidate for changed topology, physical cutouts, transforms, pose, wall settings or geometry edits. Compare triangle positions, mapped colours and memory after repeated changes. Profile reinforcement and local crossing fixes by pass before changing any thresholds.
3. **Split planning.** Ranking, constructing candidate solids and checking both halves are distinct costs. Measure each separately. Cache the uncut mesh's intersection report and spatial index across retries, invalidate on geometry change, and let users cancel between candidates. Keep the final connector-clearance and closed-shell checks on both pieces. Coupon and archive generation are much cheaper than the search.
4. **Viewport, pose and bridges.** Software rendering showed long stalls around Pose Studio entry and bridge setup. The battle journey took 1.66 s from opening the bridge editor to a second animation-frame callback. This includes scheduling and rendering. Time bridge surface extraction, nearest-point search and first draw separately. Reuse an immutable body tree until the mesh changes. Verify orbit, zoom, wireframe, playback, joint drags and object movement on real hardware. The 2,048-square shadow map is now reused when only camera or selection changes. Preserve the existing lightweight animation preview and commit-on-release behaviour.
5. **Sculpt, contact paint and colour paint.** Sculpt strokes now use partial refits. Keep the full rebuild as a reference when changing brush behaviour. For painting, measure the first lazy tree build, large flood fills, GPU colour uploads and the final full colour refresh separately. Try partial buffer updates for sparse edits. Retest locked bottoms, foot contacts, mixed layers, undo and edge hits.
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
