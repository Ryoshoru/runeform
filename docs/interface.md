# Runeform interface review

The first screen should answer three questions. Which model am I editing? What will the exported file contain? Can I print it at this size?

## What should stay visible

| Area | Keep in view | Show when needed |
| --- | --- | --- |
| Browse | Game and snapshot, search, category, Gallery | Player on RS3, cache management and raw model IDs |
| Model | Name, variant, pose, visible part count | Individual IDs, transforms, marker filtering, equipment swaps |
| Viewport | Compare, Fit, camera angles, dimensions | Paint tools while painting, joint tools while posing, measurements during inspection |
| Print | Original, Clean, FDM or SLA, longest side, suggested preset, smoothing, display base | Wall settings, repair thresholds, hollowing, drains, split planning, detailed base geometry |
| Colour and export | Colour mode, format, any loss of texture or colour, export action | Spool matching, palette protection, slicer templates, per-piece files |

## Current controls

- The desktop sidebar keeps the model name and available variant in view. **Assembly** shows the part count and opens automatically for additional models or hidden parts. Equipment stays accessible above it.
- **Filament tools** groups spool matching, palette comparison and patch merging. The colour limit and swatches stay visible.
- **Preview export** shows the colour or geometry change when moving from textures to 3MF or from colour to STL. The mesh status opens detailed counts and loose-piece review. Phones show these details directly in Export.
- The active inspection tool offers **Done**. Posing and inspection share the viewport camera controls.

## Regression checks

On a narrow phone and a desktop at 100% and 130%, try loading a player, changing a cape, checking the result against the original and exporting a colour 3MF. A new user should be able to identify the active model, spot the loss of texture detail and return to the same camera angle without opening advanced settings. Repeat with a dragon in FDM and verify that the excluded-piece warning is discoverable before export.
