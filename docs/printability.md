# Preparing detailed game meshes for printing

## King Black Dragon wing measurements

The two sides of each membrane are separate open patches. They sit about 0.05 mm apart at the test scale. Runeform adds half the requested thickness on either side of each sheet and unions the results. The finished membrane includes the gap between the sheets. Ribs, folds and intersections can make it thicker still.

Use **0.5 mm** as a starting point for detail. Try **0.8 mm** for more material, especially if supports will be hard to remove. Inspect the layer paths around the wing roots, membrane edges and horns. Sheet thickness applies to open patches only. It cannot guarantee that fine tips on closed parts survive slicing.

| Sheet setting | Membrane median | 10th–90th percentile | Connected shells |
| --- | --- | --- | --- |
| 0.80 mm | 0.846 mm | 0.818–0.895 mm | 1 |
| 0.60 mm | 0.647 mm | 0.619–0.710 mm | 1 |
| **0.50 mm** | **0.548 mm** | **0.520–0.618 mm** | **1** |
| 0.45 mm | 0.498 mm | 0.470–0.571 mm | 3 |
| 0.40 mm | 0.448 mm | 0.421–0.529 mm | 1 |
| 0.30 mm | 0.348 mm | 0.321–0.434 mm | 1 |

The 0.45 mm result illustrates that small changes in the boolean union can affect connectivity. A smaller setting can produce a single shell again. Check each pose and size separately.

### How the comparison was made

- OpenRS2 snapshot 2798, NPC 50, original body pose, four parts, transparent faces hidden, 120 mm longest side, smoothing off, no base.
- Sample 1,000 points by area on each upward-facing 39-triangle wing patch with Trimesh and seed 421 per wing. Keep the 1,998 points where the nearest other source surface along the face normal is within 0.25 mm. On the repaired STL, sum the distances from each point to the first hit in both normal directions. This estimates local thickness. It can include ribs or miss tiny gaps.
- Bambu Studio 2.9.2.65 sliced the 0.4, 0.5, 0.6 and 0.8 mm STLs using Arachne, a 0.4 mm nozzle, 0.2 mm layers and supports off. At 0.5 mm every retained sample was within 0.24 mm of an extruding path centreline, measured at layer mid-height. The slicer flagged floating regions. Toolpath proximity cannot establish strength, successful bridging or ease of support removal. No physical print was made.
- The 0.5 mm dragon still triggers the intersection warning. One shell with paired edges can contain crossing triangles. With smoothing off and again on Light, the exported STL, 3MF and GLB triangle coordinates matched exactly before applying the GLB scene transform.

## Projects and techniques worth testing

| Project | Technique | Application to Runeform |
| --- | --- | --- |
| [Stress Relief, Stava et al.](https://cs.purdue.edu/homes/bbenes/papers/Stava12ToG.pdf) | Finds structural weaknesses and applies local thickening, hollowing or struts. The paper includes a dragon. | Reinforce the root of a wing or a thin ankle while keeping the membrane or toes fine. Strength estimates need assumptions about loads and material. |
| [MeshLib repair script](https://github.com/MeshInspector/MeshLib/blob/master/python_scripts/mesh_repair.py) and [local repair notes](https://meshlib.io/blog/mesh-repair-for-boolean-operations/) | Detect and repair intersecting regions. Local repair can fail on difficult inputs. | Benchmark on the dragon's remaining intersections. Compare silhouette, face colours and disconnected pieces before accepting edits. |
| [CGAL polygon mesh repair](https://doc.cgal.org/6.2/PMP_Mesh_repair/index.html) | Subdivide triangles at intersections and optionally use iterative snap rounding. | Evaluate as a reference for precise cuts. A separate step still needs to classify and remove internal faces and transfer paint. |
| [PrusaSlicer Arachne](https://help.prusa3d.com/article/arachne-perimeter-generator_352769) and [wall design guide](https://help.prusa3d.com/article/modeling-with-3d-printing-in-mind_164135) | Vary extrusion width within profile limits. A common 0.4 mm nozzle example uses a 0.45 mm perimeter. | Ask for the actual profile's minimum feature size and line width. Treat thin features as candidates for review. A sloping membrane also depends on layer height. |
| [PreForm validation](https://developer.formlabs.com/core-concepts/validate/) and [PrusaSlicer hollowing](https://help.prusa3d.com/article/hollowing_117285) | Assess suction cups, unsupported minima and support coverage. Add drainage paths to hollow objects. | Keep resin checks separate. Orientation, cavity connectivity and support placement change the result. Verify the exported cavity and holes against the final slicer orientation. |
| [UVtools](https://github.com/sn4k3/UVtools) | Analyse sliced MSLA/DLP layers for issues including isolated islands and trapped resin. | Use downstream to validate actual layers on supported printers. A triangle mesh alone lacks the exposure and support data. |

## Runeform 0.6 checks and limitations

For the 120 mm dragon above with a 0.45 mm target, the following results came from the geometry worker. The area metric sums whole flagged faces. It is sensitive to tessellation and cannot measure strength.

| Optional edits | Crossing pairs detected | Faces below target | Flagged area | Uncertain faces |
| --- | ---: | ---: | ---: | ---: |
| Neither | 240 | 888 | 193.14 mm² | 1,709 |
| Intersection repair | 210 | 903 | 197.33 mm² | 1,705 |
| Reinforcement | 240 | 627 | 102.43 mm² | 1,557 |
| Both | 210 | 628 | 103.88 mm² | 1,559 |

All four results had one shell and no edge conflicts. Bambu Studio sliced the combined STL with a floating-region warning. Supports and layer review are still needed. Geometry edits preserve triangle colour assignments. Changing surface area can change the automatic filament palette.

- **Wall estimates** use a triangle BVH and four inward normal rays per face. Grazing hits, adjacent faces, same-facing surfaces and misses are excluded. Folds, narrow features between samples, internal overlaps and open meshes can produce misleading distances. Grey means there was no usable sample.
- **Local edits** use small plane projections, local relaxation and opposing wall offsets. A candidate is rejected or rolled back locally when it flips a face, severely reduces triangle area or creates detected crossings. Reverting an edit recomputes from the source.
- **Hollowing** estimates an inward distance surface from the existing exterior. Only the inner cutter is sampled. The original exterior is retained outside the drill sites. Narrow passages may remain solid. Hole placement checks radial clearance and tests both centre lines again after subtraction. On the dragon, a 2 mm wall target and two 3 mm bottom openings removed about 1.8 mL. Check the actual shell thickness and the openings in section.
- **Resin checks** treat the bed as closed during the build. They estimate inaccessible air in a coarse grid connected through the layers already printed and open the underside for the final trapped-volume check. The peak area is the sum of sealed regions at one height. The report gives the sample spacing. Small vents and pockets may be missed. The estimate excludes supports, lift forces, resin properties and actual exposure masks.

The linked projects are references. Runeform does not include their code. These are geometric tests only. No physical FDM or resin print was tested.


## Automatic cuts and connectors

Runeform 0.8 groups separate surfaces without introducing new seams. Splitting a joined figure needs a different decision. A short cut across a neck may look worse than a slightly longer one under an armour plate.

- [Chopper, Luo et al.](https://gfx.cs.princeton.edu/pubs/Luo_2012_CPM/) evaluates seam visibility, strength, assembly and part count. These criteria are useful for choosing between several natural seams. [pychop3d](https://github.com/gregstarr/pychop3d) provides a Python reference implementation with configurable search and connector spacing. The current static site runs its geometry worker directly in the browser.
- [3d-print-split](https://github.com/1leetadmin/3d-print-split) demonstrates colour-guided selection with optional connectors. In Runeform, shading can create many colours on a single wing. A material transition is one clue among several.

For a connected model, use original cache part IDs, player equipment slots and material boundaries to propose local cuts before the repair union discards provenance. Prefer concealed seams and avoid texture cutouts, faces and thin membrane edges. Show a short list of alternatives with a preview of the separated pieces. Reject cuts that leave open edges, trap a part during assembly or create loose slivers. Preserve face colours and the common coordinate frame.

A peg between two cut parts needs clearance and material around its socket on both sides. A bridge to an already floating detail instead needs two attachment sites and a clear route between them. The closest two points can land on thin fabric or cross a deliberate opening. Both features need separate opt-in previews.
