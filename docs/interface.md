# Runeform interface review

The first screen should answer three questions. Which model am I editing? What will the exported file contain? Can I print it at this size?

## What should stay visible

| Area | Keep in view | Show when needed |
| --- | --- | --- |
| Browse | Search, category, Gallery, Player | Snapshot selector, cache management and raw model IDs |
| Model | Name, variant, pose, visible part count | Individual IDs, transforms, marker filtering, equipment swaps |
| Viewport | Compare, Fit, camera angles, dimensions | Paint tools while painting, joint tools while posing, measurements during inspection |
| Print | Original, Clean, FDM or SLA, longest side, suggested preset, smoothing, display base | Wall settings, repair thresholds, hollowing, drains, split planning, detailed base geometry |
| Colour and export | Colour mode, format, any loss of texture or colour, export action | Spool matching, palette protection, slicer templates, per-piece files |

## Next changes in priority order

1. **Keep the model name and variant visible when scrolling.** In the player test, the right panel scrolled past the model identity and pose controls. Collapse the assembly into a summary such as “14 of 14 parts” for a single model. Expand it when another model is added or an item is hidden. Keep equipment swaps one click away.
2. **Put the export consequences beside Export.** A textured preview can look more detailed than the selected format. Show one short description such as “3MF · face colours · texture holes filled” and a direct way to check the printable surface. Keep open edges, intersections and excluded pieces visible. Put detailed counts and repair suggestions in inspection.
3. **Give inspection and posing a clear way back.** Keep shared camera controls in place and reserve the right panel for the active task. Offer a compact summary of the affected limb before dragging. Leave the full hierarchy, overlap scan and numeric pin controls in the joint tools.

## Check before adopting

On a narrow phone and a desktop at 100% and 130%, try loading a player, changing a cape, checking the result against the original and exporting a colour 3MF. A new user should be able to identify the active model, spot the loss of texture detail and return to the same camera angle without opening advanced settings. Repeat with a dragon in FDM and verify that the excluded-piece warning is discoverable before export.
