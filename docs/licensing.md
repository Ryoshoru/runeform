# Runeform licensing and release notes

[README](../README.md) · [Build instructions](guide.md#start-on-windows) · [Dependency versions](../package-lock.json)

## Runeform code

Copyright © 2026 Runeform contributors. Runeform’s original code is free software under the [GNU General Public License, version 3 only](../LICENSE) (`GPL-3.0-only`). You can redistribute and modify it under those terms. It comes without warranty, including any implied warranty of merchantability or fitness for a particular purpose.

The licence covers the original software. Third-party code, RuneScape content shown in screenshots, cache data and exported game models have separate rights. The RS and Old School icons in [the launcher strip](../ui/launcher.webp) are from a user-supplied Jagex Launcher screenshot, © Jagex Ltd. Review their use before public release. The `private` flag in [package.json](../package.json) prevents accidental publication to npm.

## Commercial use

GPLv3 permits commercial use of Runeform’s original code. Section 10 bars additional restrictions on those rights. Keep game-content notices separate from the software licence.

[Jagex’s Fan Content Policy](https://legal.jagex.com/docs/policies/fan-content-policy) covers the underlying game assets. Section 4.1.5 addresses personal 3D printing. Section 5.3 prohibits direct lifts without creative input and print-on-demand sales. Do not assume the limited exceptions in section 5.2 cover exported meshes or that automatic cleanup counts as creative input. Get written clarification from Jagex before distributing direct exports or offering prints for sale.

## Decoder and other dependencies

Runeform uses [Skillbert’s RSMV](https://github.com/skillbert/rsmv/tree/a92b8920b9b9842adde78822646ecad1a6f4fc15) for cache parsing, model decoding, materials and animation. [Player import](../src/player.js) also follows the slot and colour mappings in RSMV’s avatar implementation. RSMV credits Sahima, manpaint, mejrs and villermen.

**Upstream licence confirmation is pending.** The pinned [package metadata](https://github.com/skillbert/rsmv/blob/a92b8920b9b9842adde78822646ecad1a6f4fc15/package.json) says `GPL-4`. See [issue #18](https://github.com/skillbert/rsmv/issues/18). Record the maintainer’s clarification for the revision in use before relying on GPLv3 redistribution rights. Runeform’s licence cannot grant rights to RSMV.

For Old School, Runeform uses [Abex’s cache2](https://github.com/abextm/cache2) for binary reads, sprite decoding, NPC, item, scenery and animation definitions. The build includes its [BSD 2-Clause licence](cache2.LICENSE) and the additional notice from its bzip2 source. Runeform handles mesh geometry, texture mapping and frame transforms in [osrsMesh.js](../src/osrsMesh.js), [osrsTexture.js](../src/osrsTexture.js), [osrsMotion.js](../src/osrsMotion.js) and [osrsSkeleton.js](../src/osrsSkeleton.js).

The [build script](../build.mjs) generates `notices.txt` from the modules that contribute to each bundle, plus the Inter and Jersey 10 fonts and Manifold WebAssembly. Both builds include `license.txt` and expose both files in **Help → Software licence and notices**. Runeform uses seek-bzip for bzip2 data and its own mesh assembly for posing. The build rejects the legacy viewer, old RT2 and RT5 mesh decoders, Classic map reader, minimap shaders, procedural textures and RSMV’s bundled bzip2 implementations.

## Reproducing a build

Use the Runeform revision in the build’s `notices.txt` and Node.js 24. From the repository root, run `npm ci` and `npm test`. This builds the local app in `dist/` and the browser version in `site/`. The lockfile pins RSMV and npm dependencies. See [development](guide.md#development) for real-cache tests.

## Release checklist

- Confirm RSMV’s terms for source and bundled builds. Update the upstream reference and notices to match the confirmed terms.
- Make the matching source, build scripts and required dependency sources available to recipients. GitHub Actions records the exact Runeform commit in each build. Check the source links while signed out. A private repository link alone will not provide public access. Keep the corresponding source available for each distributed build.
- Review screenshots, test fixtures and repository history for game data or personal information. Keep cache archives and player appearance files out of releases. Check [Jagex’s Fan Content Policy](https://legal.jagex.com/docs/policies/fan-content-policy) for the intended use.
- If distributing a packaged desktop app, also ship the required notices for Electron, Chromium and any native libraries included in the installer.

## Game content

[OpenRS2](https://archive.openrs2.org/) supplies cache snapshots on demand. No game cache is included in the application bundle.

Created using intellectual property belonging to Jagex Limited under the terms of Jagex's Fan Content Policy. This content is not endorsed by or affiliated with Jagex.
