# Runeform · RuneScape model exporter

Turn **RuneScape 3** and **Old School RuneScape** models into 3D-printable miniatures. Browse NPCs, items and scenery, pose a figure and export it directly in your browser on **desktop or mobile**. No installation or game login required.

<h3 align="center">
  <a href="https://ryoshoru.github.io/runeform/">Open Runeform</a> &nbsp;·&nbsp;
  <a href="docs/guide.md#try-a-first-print">First print</a> &nbsp;·&nbsp;
  <a href="docs/guide.md#import-a-player">Build or import an RS3 player</a> &nbsp;·&nbsp;
  <a href="docs/guide.md">Full guide</a>
</h3>

[![OSRS Callisto on a lava base with a raised pixel nameplate, the model browser and colour 3MF export controls](docs/runeform-preview.png)](https://ryoshoru.github.io/runeform/)

## Make a miniature

Start with a boss, [build or import your RS3 character](docs/guide.md#import-a-player) or [build an Old School outfit](docs/guide.md#old-school-runescape) by name or item ID. Preview equipment and hairstyles before applying them. Use **Pose studio → Objects** to move whole figures, then switch to **Pose** to adjust the selected character. Save the scene as a project to keep working on it later.

| Pose your model | Build a custom base |
| --- | --- |
| [![3D pose controls and animation timeline](docs/pose-studio.png)](docs/pose-studio.png) | [![Eight printable base surfaces from broken slate to lava](docs/terrain.png)](docs/terrain.png) |
| Pause an animation, drag a hand or pin the feet in **Pose studio**. | Sculpt hills, raise the terrain to meet a lifted foot and add a nameplate. |

Each deployment gets a quick load and 3MF export check. [Run detailed browser checks on demand](docs/pages-testing.md) for repairs, wing textures, multi-model scenes, coloured exports and touch controls.

## Choose your theme

<p align="center">
  <a href="docs/themes.jpg"><img src="docs/themes.jpg" width="65%" alt="King Black Dragon in Gielinor on the left and Old School on the right"></a>
</p>

Runeform starts in **Gielinor**. In Settings, choose **Runeform** for the look shown in the Callisto preview, or try **Old School** or **Moonstone**. The sun menu switches between **Neutral Studio**, theme lighting, soft daylight and sunset.

## Prepare your print

[![King Black Dragon in Compare models, with the original colours on the left and the monochrome SLA result on the right](docs/comparison.png)](docs/comparison.png)

Drag the **Compare models** divider to inspect the print geometry. Click **Original** to use the same colours on both sides, or click it again to restore the original textures.

1. Choose **FDM solid** or **SLA resin**. Compare the result with the original and inspect thin walls and loose pieces.
2. Turn transparent details into physical cutouts. Match colours to filaments or paint details by hand.
3. For small markings, try [Texture detail](docs/guide.md#fine-texture-detail). For a [split print](docs/guide.md#split-a-connected-print), choose a connector and print its tolerance test.
4. Export **colour 3MF** or **STL** and check the layers in your slicer. For a textured digital model, choose **Original** and use **GLB**, the **OBJ** bundle or [3MF with embedded textures](docs/guide.md#view-the-original-textures). Leave texture embedding off for Bambu Studio. Enable **Repair mesh issues** for an optional cleanup pass.

---

Built with [Skillbert’s RSMV](https://github.com/skillbert/rsmv), [OpenRS2](https://archive.openrs2.org/), [cache2](https://github.com/abextm/cache2) and [Three.js](https://threejs.org/). [Runeform code licence (GPLv3)](LICENSE) · [Third-party terms](docs/licensing.md)

Created using intellectual property belonging to Jagex Limited under the terms of Jagex's Fan Content Policy. This content is not endorsed by or affiliated with Jagex.

*Runeform was built with AI to explore OpenAI’s GPT-6.3 Astra model.*
