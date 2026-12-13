# Publication review

[README](../README.md) · [Guide](guide.md) · [Build script](../build.mjs) · [Dependency lockfile](../package-lock.json)

**Recommendation as of 13 December 2026** — Keep the repository private for now. Consider taking the public Pages build offline while permissions are unresolved. Changing repository visibility alone does not address distribution of the browser bundle.

This is a technical review of Runeform 1.3.0 at [85fd346](https://github.com/Ryoshoru/rs3-printable-model-exporter/tree/85fd346ddd515da16ec9131144c832a554c42a0c), not legal clearance. It covers the tracked files at that revision, the dependency metadata and the builds. It does not cover every historical commit or establish ownership of every contribution.

## Source and builds have different contents

- **Repository** — The tracked tree contains app code, tests, build files and documentation including screenshots of game characters. I found no checked-in cache archives, exported models, installed dependencies or compiled app bundles. [Player import](../src/player.js) credits RSMV for slot definitions and colour mappings. Review that overlap before releasing even a source-only version.
- **Browser** — The browser downloads game data from OpenRS2 on demand. The decoder itself ships inside `cache.js`. An esbuild input report confirmed RSMV code in both the browser worker and the desktop server. The published [worker](https://ryoshoru.github.io/rs3-printable-model-exporter/cache.js) and [notices](https://ryoshoru.github.io/rs3-printable-model-exporter/notices.txt) matched the local build byte for byte on the review date.
- **Desktop** — The build script generates notices only for Pages. If distributing a desktop package, include the applicable notices and check Electron, Chromium and any native libraries in the actual package.

## Permission questions

**For Skillbert** — [RSMV at the pinned revision](https://github.com/skillbert/rsmv/blob/a92b8920b9b9842adde78822646ecad1a6f4fc15/package.json) lists `GPL-4`. There is no matching entry in the [SPDX licence list](https://spdx.org/licenses/) and I found no root licence file in that revision. Do not assume GPLv3 or choose a licence for the combined app on that basis.

> Which licence and version apply to RSMV at a92b892? May Runeform publish its integration source, including player appearance mappings, and redistribute the decoder in minified browser and desktop builds? What source, attribution and licence terms should accompany them? Could you also provide the full licence and attribution for the bundled bzip2wasm component?

**For [IP@jagex.com](mailto:IP@jagex.com)** — The [Fan Content Policy](https://legal.jagex.com/docs/policies/fan-content-policy) covers personal 3D creations in §4.1.5. Sections 5.3 and 6.1.2–3 restrict direct copies, reverse engineering and applications using game content. Personal printing alone does not establish permission for this workflow. Check the [EULA](https://legal.jagex.com/docs/terms/eula) as well. The credit in the README and app addresses §8, but grants no additional rights.

> May we publish a free, standalone RuneScape 3 model exporter on GitHub and host it on GitHub Pages? It reads OpenRS2 snapshots or a local NXT cache, imports public avatar data, and lets users export original or customised meshes and textures for personal use. No game cache or model files are bundled. May we show screenshots of the resulting characters in the documentation? Would any features need to be removed?

## Before distribution

1. Obtain written clarification or remove the affected components and content. Keep game assets, cache files and model exports out of releases. Review screenshots and past commits before changing visibility.
2. Complete third-party notices. The browser build includes `array-timsort` 1.0.3 and `comment-json` 4.6.2 (MIT) and `esprima` 4.0.1 (BSD-2-Clause). Their texts are absent from the current notices. Include their installed `LICENSE` files and Esprima’s `LICENSE.BSD`.
3. Check [RSMV’s embedded bzip2wasm](https://github.com/skillbert/rsmv/blob/a92b8920b9b9842adde78822646ecad1a6f4fc15/src/libs/bzip2wasm/package.json). It declares [BSD-4-Clause](https://spdx.org/licenses/BSD-4-Clause.html) but the directory lacks the licence text. The embedded binary identifies libbzip2 1.0.8. Verify both the wrapper and underlying library terms separately. The existing seek-bzip notice covers a different component.
4. Choose a compatible licence for the code you have rights to publish. A [public GitHub repository](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository) does not by itself grant an open-source licence. Keep third-party and game-content terms separate.
