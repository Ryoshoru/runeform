# Runeform guide

[Back to the README](../README.md) · **[Open Runeform](https://ryoshoru.github.io/runeform/)**

- **Get started** · [First print](#try-a-first-print) · [Old School RuneScape](#old-school-runescape) · [Player import](#import-a-player) · [Phones and foldables](#phones-and-foldables) · [Windows setup](#start-on-windows)
- **Build a scene** · [Projects](#projects-and-the-gallery) · [Pose studio](#pose-studio-and-scenes) · [Display bases](#poses-and-display-bases)
- **Prepare a print** · [Presets](#print-presets) · [Smoothing](#smoothing) · [Texture cutouts](#physical-texture-cutouts) · [Loose pieces](#review-and-export-loose-pieces) · [Splitting](#split-a-connected-print) · [Resin](#sla-resin)
- **Add colour** · [Textures](#view-the-original-textures) · [Filament matching](#matching-your-own-filaments) · [Painting](#paint-the-print-surface) · [Colour export](#colour-workflow)
- **Reference** · [Report a problem](#report-a-problem) · [Limitations](#geometry-and-limitations) · [GitHub Pages](#github-pages) · [Development](#development) · [Attribution](#attribution-and-use)

Runeform runs in the browser or on desktop using [Skillbert’s RSMV](https://github.com/skillbert/rsmv) decoder, [OpenRS2](https://archive.openrs2.org/) snapshots and Three.js. No in-game plugin or account login is needed.

## Open in the browser

Use the launch link above in a current browser with WebGL 2 and WebAssembly. No installation or local server is required. The first model load fetches the necessary files from OpenRS2. Lookups, posing, assembly, paint, geometry processing and file export run on your device. Save your exports before refreshing or closing the tab.

- Runeform uses IndexedDB to reuse downloads when available. Choose **Settings → Clear downloaded data** to remove cached OpenRS2 files. The Pages version caches the app after the first successful online visit. Install it through your browser or add it to the home screen. Open models and poses online before going offline. New groups and snapshots need a connection.
- To see the installed build, open **Settings → Check for updates**. A gold dot on Settings means an update is ready. Save your project before choosing **Reload to update**. Other open tabs keep their current scene. On older versions without the button, save your work, close all Runeform tabs and reopen the app online. You can keep your downloaded game data.
- For direct access to an installed RuneScape NXT cache, use the desktop app or local server below. The hosted version only offers OpenRS2.
- The Pages site is public even though the repository is private. The JavaScript and other files delivered to the browser can be inspected by anyone.

## Report a problem

Click the bug icon beside Help or press **F8** while the problem is visible. Describe what you expected and what happened. Runeform captures the current state when you open the form, including pending pose or terrain edits. **Download ZIP** exports just this issue. For a testing session, choose **Save for later** for each problem, then open **Saved reports → Download saved**. The badge shows the number saved in this browser. The queue holds up to 20 reports or 40 MB. Downloading leaves them in place until you remove them or clear site data.

- Check **Include viewport image** for an automatic 3D snapshot. For a sidebar or toolbar problem, take a screenshot before opening the form and paste it or choose **Attach a screenshot**.
- Each folder contains a description, diagnostics and, when available, a project you can extract and open through **Projects → Open file**. Rebuilding needs the same cache. Diagnostics include the build, browser, viewport, selected tools, recent control changes and errors.
- Player appearance and custom nameplate text are opt-in. The viewport image starts off for those scenes. Player projects need appearance data to reopen. Review attachments before sharing the ZIP. Reports stay local and never submit a GitHub issue automatically.

## Projects and the gallery

Open the folder icon to revisit the last eight non-player models in their original cache snapshots. This list remembers model IDs and variants. Save a project to keep edits.

When you select a model in the browser or gallery after changing a scene, choose **Replace scene**, **Add to scene** or **Cancel**. The **+** button adds directly. A custom player or multi-model scene always gets this safeguard. Save before switching games or cache snapshots.

Open **Gallery** above the results for 12 previews per page. It starts with your search and category. Use the **Body** or **Head** button in a preview to switch between them. Open the card to load the displayed version. Items and scenery with multiple variants have a selector in the same corner. Clear the query to browse quick picks followed by the cache’s internal name index. Some entries are variants or have no renderable mesh. Older snapshots can lack the index. Enter an ID to try a direct lookup. The sidebar still lists quick picks or the first 60 search matches. Choose a variant in the tile before opening it. To keep a particular setup, use the **folder icon → Save favourite**. Enter a collection name to group related models.

- **Save file** writes a local `.runeform` recipe. **Open file** rebuilds the scene from that exact cache snapshot. The file records model IDs, the pose, transforms, print setup, colour overrides, the active paint layer and loose-piece choices. The app checks mesh identity before replaying face-specific edits. Slicer templates and temporary split previews are separate. A project does not embed game assets.
- **Undo** and **Redo** revisit recent project states. The brush still has separate stroke history. Local autosave keeps the latest successful setup. To return to it after a reload, open the folder and choose **Autosave** before making new edits. Download a file to keep a durable copy. Clearing site storage removes local saves, favourites, saved poses and spools.
- **Copy link** encodes an archive project in the link fragment. Anyone with the link can see the settings and labels. Large projects, installed-cache projects and player projects should be shared by file. Files and local saves can contain the player name and public appearance code. Only share those with people you trust.

## Pose studio and scenes

Both Objects and Pose follow the viewport colour mode, marker visibility and texture settings. Studio moves the original rig. With print texture detail enabled, it previews the source maps. After operations that change the triangle layout, it approximates filament colours using the edited swatches. Check individual paint strokes, solid walls and physical holes in the print preview after applying the pose.

Open an NPC or player body. The **Pose** menu loads automatically. Pick an animation and press **Play**, or drag the slider to find a frame. Pause or release the slider to prepare that frame for export.

**Pose studio** opens in **Objects** for a scene with multiple visible models. A single supported character opens in **Pose**. On a phone, **Motion** and **Joints** split the Pose controls into two tabs. The object selector picks the figure to edit. Other models remain visible while you work.

**Pose** starts on **Original** unless you already chose a pose. Use the animation menu to pick a sequence and reveal its timeline. Edits to Original appear as **Custom pose** in the main view. The editor remembers your tool when you change joints. If a joint only supports rotation, your move tool returns on the next compatible joint.

On desktop, **Pose studio** folds away the left sidebar and puts animation and joint controls on the right. Camera direction, relative zoom, grid, shading and the angle buttons carry across. Try Amaskitty (NPC 32217), enable **Mirror** and drag the turquoise left hand upwards. The selected joint turns orange.

![Pose studio showing Amascut’s right knee, the floating rotation tool and the animation timeline in the sidebar](pose-studio.png)

- Drag empty space to orbit, right-drag to pan and scroll to zoom. The floating toolbar switches between **Drag** (G), **Axes** (T) and **Rotate** (R). Drag moves in the screen plane. Orbit to change depth or use an axis arrow. Rotate gives you coloured rings and free rotation on the centre dot. **F** reframes the body.
- **Pin joint** and **Pin feet** hold the current position and orientation while you adjust the body. Drag **Hips** on mapped humanoids to lower the body. **Plant feet** appears for supported raised feet and tries to bring their lowest vertices to the floor. Blue squares mark pins. An unreachable pin can slip.
- **Mirror** copies changes to a matched joint. **Bend direction** swivels a two-bone chain. **Bend limits** use the starting pose to guide recognised elbows and knees. Turn on **All joints** for detail work or use the joint list to select overlapping handles.
- **Check overlaps** highlights faces involved in new triangle crossings in red after you release a control. It compares with the starting frame, including equipped items, up to 80,000 triangles. It can miss contact and coplanar surfaces. Review the final mesh and slicer preview.
- Undo and Redo follow the last 60 edits across Objects, Pose, animations, frames and figures. Hover over either button to see the action and figure. Switching actors, orbiting and playing a preview do not add steps. Pausing on a new frame does. Undo returns you to the figure and tools for that edit. Making a new edit clears the redo branch. **Save favourite** keeps a pose locally. **Use pose** applies it to the assembly and runs print processing. Save a project to keep your pose and pins with the model. **Cancel** discards unapplied changes. Escape also works on desktop.

The status line reports the active joints and roots in the selected animation. The default view draws links through hidden helper joints. It shows named handles or, for unnamed rigs, up to 18 movable pivots prioritised by link length and spaced at least 6.7% of the body size apart. The selected joint and pins remain visible with **Handles** enabled. **All joints** exposes the rest.

**How far does a drag reach?** Check the joint numbers under the tools. Drag can turn the parent and grandparent to reach a target. A single pivot turns only the parent. Every child follows its parent. On the King Black Dragon, dragging foot 114 can turn elbow 116 and shoulder 118. Dragging 116 stops at 118, before the shared torso joint 216. Rotate acts on the selected pivot and its descendants. Moving Hips shifts the whole body. Pins and mirroring may adjust other limbs.

In snapshot 2798 the idle animations for Amascut, the Devourer (32060) and Amaskitty (32217) each have 157 joints connected to one root. The Stray dog (5917) also has one connected skeleton with 68 joints.

The editor works on the selected body, including part visibility and placement, before display bases and print processing. The joint view uses surface colours to keep handles legible. Switch to Objects to check the original maps. Modern animation frames provide a skeleton. For older frames Runeform reconstructs chains from rotation groups and pivots, with a specific mapping for the standard player rig. These are approximations. Some models support rotation only, and large movements can distort clothing or separate pieces. Saved poses from the older 2D editor still load. Use **Clear legacy rotations** to remove those adjustments.

Open **Assembly** and click or tap a part name to locate it in gold. A faint tint shows areas hidden behind other geometry. Select another part to switch, or select the same one again or press **Esc** to clear. This highlights the posed source in place, even when smoothing or a print preset has changed the final surface. It leaves the export and project unchanged.

Use the checkbox to include or hide an entire figure or individual part. Click the pencil beside a group to give it a display name of up to 48 characters. Press Enter to save, Escape to cancel, or clear the field and save to restore the default. Names travel with the project and stay separate from the account name. The sidebar lists the composition and labels the quick pose selector with the figure it controls. **Edit outfit** is on the player’s group header, including for added players. Imported RS3 players open the same equipment grid and live preview as custom outfits. **Apply outfit** updates that player, **Add to scene** makes a second figure, and closing the editor discards the draft. Check paint and any custom pose after changing the mesh.

### Place figures together

To remove a whole model, open **Assembly** (under **Parts & pose** on mobile), select the bin beside its name and confirm **Remove from scene**. The checkbox only hides it. Removing the first model transfers the sidebar pose controls to the next one. Removing the last leaves an empty scene. Use **Projects → Undo** to bring it back during the same session. Check any surface paint, bridges and cuts after the mesh changes.

Use **+** or **Add to scene** to place a model beside the existing figures. The first pair stands side by side. Later additions look for free rectangular footprints around the group. This leaves space around wings, equipment and tails. You can move them closer by hand. Existing figures keep their arrangement. Runeform fits the whole assembly to the requested export size.

1. Open **Pose studio → Objects**. Pick a model in the viewport or the selector. Double-click to frame a model, or press **F**. Choose **Fit view** to see everything.
2. **G** drags across the floor. In Front or Side you can also drag vertically. **T** shows axis handles. **R** rotates around the figure’s centre. Drag a coloured ring for X, Y or Z, the outer ring to turn in screen space, or the interior for free rotation. **S** scales uniformly around the bottom centre. The magnet snaps movement in 1 mm steps, rotation by 15° and scale by 10% of the starting size. Hold Shift to invert snapping.
3. For precise placement, type the position, X/Y/Z angles or scale. Positions use the opening scene's scale and bottom centre. **Ground** seats the selection. **Line up** rearranges the group. Use the shared studio history with the toolbar, Ctrl+Z and Ctrl+Y or Ctrl+Shift+Z. On Mac use Command in place of Ctrl. Apply commits the draft together. The Projects menu can then restore the previous scene.
4. Switch to **Pose** and adjust one figure at a time. Switch back to **Objects** to change their spacing. **Apply scene** commits the entire draft, including poses. **Cancel** or Escape leaves the previous scene intact. Save a project to keep each character's animation and edits.

Adding a figure does not change the base. For a connected print, choose a display base in FDM or SLA and check contacts and loose pieces after applying the scene.

Under **Inspect print**, **Original preview** temporarily shows the unprocessed assembly and disables export. Choose **Off** to return to the print surface. **Change from original** samples each processed triangle centre against the nearest source triangle, including added geometry. This one-way distance cannot detect every missing detail. **Fine tips** estimates the width of pointed features at one wall-target depth. Use it alongside the wall scan and check the sliced layers.

## Matching your own filaments

Under **Filaments → Filament tools**, **Compare colours** shows the sampled face colours beside a candidate filament palette. Try different limits before applying. Tap a face to reserve its exact colour and protect that shade from small-patch merging, for example on eyes or jewellery. Tap its chip to release it. Protection follows the RGB value across the model and uses one slot per present shade. The comparison shows automatic assignments before manual paint and spool matching. A multi-part equipment slot also offers **Match** under the part colour.

The estimate counts distinct surface colours minus one in each horizontal 0.2 mm layer. It ignores tool order, transitions between layers, infill, supports and slicer simplification. Use it to compare palettes on the same upright model.

In **Colour → Filaments → Filament tools → My filaments**, add named spools with optional manufacturer and material fields, or save the current swatches. Matching uses colour only. **Match model** chooses the nearest available colour in OKLab for each swatch. More than one region can use the same spool.

**Use a slicer project** loads a small trusted Bambu Studio or OrcaSlicer 3MF as a settings template. Choose a project saved with the intended machine, process and filament slots. It matches to the first nine solid colours and enables **Painted slicer project** for a single 3MF. The file keeps project settings, including any custom machine code. It replaces the scene with your model and painted triangle assignments. Extra plates, embedded presets, thumbnails, supports and sliced toolpaths are not copied. Check printer, nozzle, material and slot choices after opening. Only use templates you trust. Clear the checkbox for standard 3MF. Separate ZIP exports always use standard files.

## Workspace controls

- The **RuneScape** and **Old School** icons beside the snapshot selector switch games. On a phone, look under **Browse**. The header shows the selected game.
- The gear next to Help opens **Settings**. Choose **Gielinor** (default), **Runeform**, **Old School** or **Moonstone** and adjust interface scale. Runeform remembers your choice on this device. Changing theme keeps the current game and model. These choices stay on this device.
- On desktop, collapse either sidebar with the button at its top inner corner. Use the matching top corner of the viewport to reopen it. Press **/** to reveal the model browser and search, or click the dimensions to open print settings. Pose Studio keeps the pivot and screen position when it opens. Press **F** to centre the figure in the larger workspace.
- The main viewport orbits around the centre of the model’s bounds. Double-click or double-tap a surface to centre it and orbit around that point. Panning moves the pivot with the camera. Press **F** or tap **Frame model** to reset it.
- Drag a dotted handle to move the paint, camera, view, inspection or pose tools. With keyboard focus on a handle, use arrow keys to move it. Double-click or press Home to reset one toolbar. **Settings → Reset toolbar positions** restores all open tools.
- **Print setup → Figure size** sets the longest side before adding a base. Click the viewport dimensions to jump to this field. The dimensions show the current result including any base.

## Phones and foldables

Runeform switches to compact controls when the window is narrower than 1024 CSS pixels or at most 540 pixels tall. The model opens with the panels closed. **Parts → Pose studio** opens the same 3D rig, timeline, pins and joint tools as desktop. Switch between **Motion** and **Joints**. In portrait, tap the chevron to collapse the controls. Pinch to zoom before dragging a small handle, or select its name from the list. Tap the diagonal arrows for a canvas-only view, then tap the corner button to restore the controls.

- Drag to orbit, pinch to zoom and slide two fingers to pan. Tap the frame icon to recenter. Finish painting with **×** before moving the camera.
- Use **Browse** for models, players and cache snapshots, **Parts** for poses and assembly, and **Colour** for textures and filament colours.
- **Print** includes presets and inspection. Tap a face in the wall overlay to sample its thickness. **Export** repeats the mesh check above the format choices.
- Tap an active tool again to close it. In portrait, swipe the panel title up or down or use the chevron to change its height. Wider landscape layouts put tools beside the viewport. The camera retains its angle and relative zoom as the viewport changes.

## Start on Windows

Install [Node.js 24 LTS](https://nodejs.org/) or newer. Clone this repository or extract its ZIP, then double-click **Runeform.cmd**. The first launch installs dependencies and downloads Electron. Keep the console window open while you work.

For a terminal launch on Windows, Linux or macOS, run these commands from the project directory.

```sh
npm ci
npm start
```

For a locally hosted session with desktop cache access, run `npm run web` and open [127.0.0.1:38673](http://127.0.0.1:38673). The web server binds only to loopback. The desktop app uses an ephemeral loopback port and a sandboxed renderer. A WebGL 2 capable browser is required.

## Old School RuneScape

Choose the **Old School** icon beside the cache snapshot in the header or at the bottom of **Browse** on a phone. Switching games opens that game's King Black Dragon. Save the current project first if you want to keep edits. IDs are specific to each game. Try NPC `239` in OSRS and NPC `50` in RS3. The OSRS dragon includes a flat shadow (model `17423`). It starts hidden. Enable it under **Assembly** to include all five parts.

Choose **Player** in Old School. Choose a body, open **Hair** to pick a hairstyle from the gallery, then select equipment by name or ID around the live preview. Under **Body colours and item IDs**, set the five colours of uncovered body parts, paste multiple IDs or choose **Try rune armour**. **Load outfit** supports idle, walk and run poses. **Add to scene** adds a static companion. Use **Edit outfit** on its assembly group to change it. OSRS uses its own equipment and body kits. **Icon** accepts activity icons such as the Attacker icon. These share the jaw position and can conflict with a full helmet. Player name lookup is unavailable.

- Search NPCs, items and scenery by name or ID, or use **Raw IDs** for individual models. Open **Assembly** to inspect the parts of a model. Use the variant menu for alternate shapes, heads or worn items where available.
- Use the existing colour, base and print tools, then export a 3MF, STL or GLB. **Original** can show sprite textures in **Full colour**. Try scenery `1276` for transparent foliage. GLB embeds the images. 3MF uses sampled face colours. For non-triangle references the [Old School renderer](https://github.com/open-osrs/runelite/blob/master/runescape-client/src/main/java/ModelData.java#L2118-L2138) uses the [face corners](https://github.com/open-osrs/runelite/blob/master/runescape-client/src/main/java/Model.java#L1535-L1544). Try scenery `26859`. Invalid or collapsed texture references use the average visible sprite colour. Missing sprites use grey. Both show a face count. Scrolling textures stay at their starting position in the preview and export. Some objects depend on game state or use unsupported definitions and may be absent from search.
- On supported NPC bodies, pick **Idle** or **Walk**, drag the timeline and open **Pose studio**. Try Callisto `6609` or Scurrius `7221` for newer skeletal animations. The editor uses the cached bone hierarchy and vertex weights. On older models like King Black Dragon `239`, Nex `11278` or Zulrah `2042` it reconstructs pivots from vertex groups. Callisto and the dragon have named controls for common adjustments. Some joints can only rotate. Weighted animation curves and face visibility are supported. With markers hidden, fully faded faces disappear at the selected frame. Partly faded faces remain printable. Material effects and continuous transparency changes are omitted.
- OSRS uses live English OpenRS2 snapshots from build 230 onward. Try snapshot **#2796** if a newer one fails. Local NXT cache access and appearance.dat imports require RS3.

## Try a first print

1. Open **NPCs → King Black Dragon**, or type **50** and press Enter. This is the default selection. Initial loading can take a little while as the indexes are downloaded and decoded.
2. Use **Settings → Interface scale** to resize controls on this device. Drag to orbit, right-drag to pan and scroll to zoom. Press **F** to frame the model and **/** to search.
3. Switch between body and head where available. Uncheck individual model IDs to hide them. Use **+** beside another result to append its default variant. Expand a part to change its translation in game units, rotation around the shared origin or scale. Opening a result normally, changing variant or switching snapshot replaces the assembly. Edits are in memory.
4. Set the longest side of the combined visible geometry in millimetres. Everything is centred in XY and placed on Z = 0. Start with **FDM solid → Balanced**, a **120 mm** longest side and **Mesh smoothing → Off**. Select the nozzle you plan to use. Switch between Original and FDM solid to compare the horns, jaws and wing edges from the same camera angle.
5. Pick a colour mode and export **3MF**. In Bambu Studio review **Simplify Colors → Filament Matching**, then inspect the sliced layer preview. Verify bed contact, separate islands, wall thickness and support placement before printing.

## Import a player

### Build an RS3 outfit

Choose **Player → Build an outfit**. No display name, saved portrait or Photo Booth update is required. Choose **Male** or **Female**. Empty slots use the default body kits from the selected snapshot. Select **Hair** to browse the portrait gallery. Choose **Default** to restore the starting hairstyle. Click an equipment slot to return to the item list. A helmet can hide the chosen style. Drag the live preview to inspect the back of a cape or the fit of a helmet. Search thumbnails are small renders of item models and can differ from in-game icons.

1. Select a slot and choose a suggestion or search by name or ID. Quick search checks internal names and common aliases. **Check more matches** scans another batch. **Search all display names** reads equipment definitions in batches and can take longer on the first search. Try *Anima core of Sliske armour* in Head, Body and Legs. In snapshot #2798, the basic items are 37061, 37064 and 37067.
2. Select an item to equip it. A two-handed weapon clears the shield. A full helm can replace the face, and a platebody can replace the arms. Click **Remove** to empty a slot. Ring and Ammo are disabled because they add no visible geometry. Previously saved outfits retain these items. The preview keeps its camera while you change gear. Use **Fit outfit to view** in the top right to frame bulky equipment.
3. Choose **Load outfit** to replace the scene or **Add to scene** for a companion. **Assembly → Edit outfit → Apply outfit** changes just that group. Matching pieces keep their transforms and colours. Runeform tries to reapply a compatible primary pose. Face paint depends on mesh identity, so save before major equipment changes.
4. For a test with snapshot **#2798**, use head **2619**, body **2615**, legs **2617** and off hand **2621** for gold-trimmed rune armour. Inspect joins, especially across different generations of equipment, before slicing.

In RS3, **Aura**, **Wings** and **Pocket** use items from the selected snapshot. Only static wearable meshes appear in prints. **Saved without geometry** means the project keeps the selection even though it adds no printable part. Glow and particles are omitted.

### Recolour equipment

Click the palette on an equipped slot, or select the slot and choose **Recolour**. Rotate the preview to see the back of a cape. Changes stay in the draft until you load or apply the outfit.

- **Item variants** switches to another wearable item from the snapshot. Try the Zaros godsword and its seven dye variants, or select a different partyhat colour. If a variant has no matching link or name, search for its item ID directly.
- **Prismatic colour** and **Custom colours** change the regions used by the worn mesh. Try the Arcane scholar torso (64403) or the Max cape (20767). On multi-shade prismatic items, uncheck **Keep shading** to adjust the regions separately. **Reset colours** restores the original or imported colours of the selected item.
- The picker rounds colours to the game palette. These edits are for Runeform projects and colour exports. A palette button does not imply the item accepts dyes in the game. Fixed texture artwork and particle effects cannot be recoloured here.

### RS3 weapon positions

Choose **Weapon** in the equipment editor or beside **Pose** for the main player. Use **Edit outfit** on a companion to set its weapon independently. Choose the weapon position before editing joints. Changing position starts a new pose and replaces the current joint edits.

- **Original** keeps the standard body and motion set used by older projects.
- **Drawn** uses the weapon's idle animation. Try Zaros godsword (37640) for a shoulder carry.
- **Sheathed** uses the alternate worn models and relaxed idle. This requires a sheathed model for each equipped hand.
- **Combat** uses the weapon's combat animation set. Open **Pose studio** to scrub or edit the selected motion.

The available choices depend on the RS3 snapshot. Old School continues to use its own player poses.

### Import a portrait

Choose **Player** and use **Import a saved appearance** to keep an existing look. Never paste passwords or login codes.

- **GitHub Pages** — Enter the RS3 display name, choose **Open appearance.dat** and copy the full line from RuneScape into **Appearance code**. If the browser downloads a file instead, choose that file. Click **Load player**. The official appearance endpoint restricts cross-origin browser reads, so this version uses a manual import and no third-party proxy.
- **Desktop and local server** — Enter the name and click **Load player** for a direct lookup. Pasting a code or selecting a file also works. A supplied code takes precedence over the name.
- Select **Body** or **Head** where available. In **Assembly**, each equipped mesh shows the item name above its slot and model ID. Several meshes can belong to the same item. Hide or transform individual parts, choose a body pose, then use the same print and colour settings as an NPC. Loading a new player replaces the assembly and paint layers.
- If the eyes appear blank, expand the player in **Assembly** and look for **Infernal gaze** in the **Aura** rows. Some gaze effects cover the face texture with a mesh whose glow only appears in the game. For Infernal gaze on snapshot **#2798**, uncheck **Infernal gaze** with **Aura · 68593** to reveal the eyes. To remove the entire effect, use **Edit outfit → Aura → Remove → Apply outfit**. Check them in **Original → Full colour** with **Original textures** enabled. The pupils are part of the texture and will need paint on a single-colour resin print.
- The appearance reflects public portrait data. A saved code stays frozen. If the portrait is out of date, use **Assembly → Edit outfit** to change individual slots. The project saves those edits separately from the original code. The decoder supports the current sixteen-slot variable-length format. Older encodings, NPC transformations, some cosmetics, extra effects and specific equipment stances can differ or fail. Prefer a recent OpenRS2 snapshot. Choose **Weapon** to change the default stance where supported.

## Smoothing

The viewport and GLB show flat faces so you can judge the triangles that go to the slicer.

Choose **Light** or **Fine** to reveal the method. Smoothing starts off and affects the actual mesh before print processing. All three methods protect boundaries and sharp creases. The longest dimension is restored after smoothing.

| Method | Best for | Geometry |
| --- | --- | --- |
| Preserve points | Keeping sharp armour edges and narrow points | Holds the original corners and limits curvature on slender triangles. Light creates 4× the faces, Fine 16×. |
| Loop | Rounding organic features | Also moves original vertices on curved areas. Same triangle counts as Preserve points. Can shrink fine detail. |
| Taubin | Relaxing uneven areas on an already detailed mesh | Alternates smoothing and expansion for two or four passes. No new faces. |

For an exact match to the source surface, leave smoothing **Off**. Preserve points can still round the space between corners. It keeps triangles with a longest side at least five times their shortest altitude flat, then gradually increases rounding on broader triangles. This applies to the preview and exported mesh.

In **FDM solid** and **SLA resin**, Runeform limits the thickness of small player details using their size before smoothing. When two sides of the same equipment part have matching outlines and their walls mostly overlap, Runeform joins the outside edges into one wall. This runs automatically, including with smoothing off. Look for **Joined equipment seams** in **Advanced settings**. Separate items, masked cutouts and wider gaps keep their own walls.

The **sun icon** in the viewport changes lighting in the main view, comparison and Pose studio. **Neutral Studio** is the default and uses white lights to check colours. **Theme** matches the rim light to the selected interface. **Soft daylight** reduces contrast and **Sunset** adds warmth. Wireframe hides rear edges and disables shadows. Runeform remembers the choice on this device. Lighting never changes exported colours.

Use the **Compare models** icon in the viewport toolbar. Drag the divider or use its arrow keys. The left side shows the posed source assembly before cleanup, colour overrides, smoothing and print processing. The right shows the current result. Change presets or smoothing with the divider open. Both halves share the same camera and the result’s scale and position, including adjustments for a base. Click the **Original** badge to match the current colour mode, including the selected Mono colour. Click again to restore the source colours. Filaments use the closest original swatch on reworked geometry. Individual brush strokes can only be copied directly when the source triangle order still matches. **Original textures** controls the source view too. Click the comparison icon again to close it. While comparing, **Settings → Comparison** shows dimensions and triangle counts. **Changes** measures from each triangle centre to the nearest opposite surface in both directions. The left highlights missing or displaced source areas, the right highlights added or displaced geometry including display bases. Distances are estimates. Closed meshes show approximate signed-volume magnitude. Overlapping shells can distort the volume.

For non-player models select another cache under **Settings → Comparison** to inspect the primary model ID in both snapshots. The views show the unposed models at the same longest dimension without assembly edits. Snapshot availability varies and IDs can be reused.

## Review an export

The viewport already shows the export mesh. A preview button appears only when the file will look different. **Show 3MF colours** replaces the original textures with sampled triangle colours. **Show STL** hides all colour and textures. Exit the preview to restore your original view. The preview leaves the file settings, paint and camera alone.

Open the mesh status next to **Export** for counts and loose-piece review. On phones the details appear directly in **Export**. Edge checks alone cannot guarantee a successful print. Verify the sliced layers.

## View the original textures

New models open in **Full colour**. Select **Original** and choose **Top** on the RS3 King Black Dragon. The tears along the wings come from the diffuse texture's alpha channel. Use **Original textures** to compare the game surface with the face colours sent to the slicer. Pose changes, transparent marker filtering and mesh subdivision keep the UV seams.

- A textured **GLB** includes the diffuse images, tint, transparency and texture coordinates. Lighting, procedural effects and animated materials can differ from the game.
- **3MF** uses sampled face colours by default. To include the image maps in a single file, choose **Original → Full colour → Original textures**, then **File format → 3MF → Embed textures in 3MF**. This option supports Original with or without repair. It uses the [3MF Materials and Properties extension](https://github.com/3MFConsortium/spec_materials/blob/master/3MF%20Materials%20Extension.md) for PNGs, UVs and vertex colours. Split files, filament projects and geometry with custom paint use face colours. A compatible reader must support both textures and layered properties. This can supply image detail for colour mixing on a tool changer such as the Bambu Lab H3C. The slicer still has to interpret the images and assign filaments.
- **Bambu Studio** [ignores the embedded texture resources in its standard 3MF importer](https://github.com/bambulab/BambuStudio/blob/master/src/libslic3r/Format/bbs_3mf.cpp). Leave embedding off for slicing. Use the refined face colours below, or match filaments with a slicer project. Embedded transparency changes appearance only. It cannot cut the mesh.
- **STL** contains the triangles only. In Full colour, Original keeps the underlying triangles at transparent pixels.
- Filaments, Mono, FDM solid and SLA resin show the printable triangles. For supported skillcapes these modes trace the small transparent emblem layer into a shallow relief. Other decals and printed detail inside the icon can still lose colour or disappear at small sizes. Check loose pieces and the sliced preview. Opening the paintbrush switches to face colours. Clear custom paint before enabling textures again.

### Fine texture detail

For an editable textured reference, choose **Original**, **Full colour** and **Original textures**, then export **OBJ**. Extract the ZIP before importing `model.obj`. Keep `model.mtl` and the PNGs beside it. Coordinates are Z-up in millimetres. OBJ uses shared positions with separate UV coordinates. The material uses the mean tint of each triangle. Transparency and tint support depend on the importer. With print presets or hand painting, OBJ uses the resulting face materials.

For a printable comparison, switch to **FDM solid** or **SLA resin** and try **Texture detail → Fine · 0.4 mm** before painting. Compare the wings from **Top** with **Face colours** at the same figure size. The setting is a target sampling scale. Runeform samples the original UVs, adds smaller **flat** triangles and assigns one colour per triangle. Shared midpoints keep the surface closed. Unlike shape smoothing this leaves the contour and existing vertices in place. Transparent wing spots are shaded on a solid membrane. Turn on **Physical texture cutouts** for through-holes instead. The extra sampling has no colour benefit in Mono or STL. It transfers texture coordinates through smoothing and repair, leaves generated walls in their inherited colour and retains the separate cape relief. If a membrane has a plain backing, Runeform uses the opposite face’s texture only for a unique, nearly coincident reversed match within that part. Very small markings can still be missed. The refinement budget caps the extra work. A finer setting can increase file size and reset triangle paint.

**3MF** stores the resulting face colours. **Filaments** then reduces them to the selected palette. Lower **Merge patches below** if small markings disappear. If a hole should pass through the print, use **Physical texture cutouts** separately. STL does not carry colour.

## Physical texture cutouts

In **Print setup → Print preset**, choose **FDM solid** or **SLA resin**. On a model with a suitable transparent texture, enable **Physical texture cutouts**. Try the RS3 King Black Dragon (NPC 50) and look at the wings from **Top**. The status below the switch tells you whether Runeform found printable openings. Cutouts start off and are reset when you replace the assembly or choose a new quality preset.

Runeform samples the texture at the figure’s print scale and filters out isolated pinholes. Tears that touch a triangle edge keep their narrow ends so the cut can continue across a seam or reach the rim. Check small features in the slicer at your intended size. It cuts each sealed component before joining the model, so a separate surface behind the wing stays intact. The new edges inherit the source face colour. The cuts are geometry in STL, 3MF and GLB, independent of colour mode.

Check both sides with **Inspect print** and review the sliced layers. Thick areas may only get recesses. Folded surfaces in the same component can still overlap the cut, and smoothing can change its outline. If a detail is missing, try increasing the figure size. In a 120 mm test with the Balanced FDM preset and smoothing off, the dragon on snapshot 2798 went from 12,198 to 19,784 triangles. It had one shell and no open edges or edge conflicts, but the intersection check still flagged faces.

## Review and export loose pieces

After setting the pose, assembly and print settings, open **Print setup → Review loose pieces**. It appears on meshes with multiple vertex-connected shells. On mobile you can also open it from the mesh report in Export.

1. Choose an entry or tap the model. The teal box locates small and hidden details. **Main** is the group with the most surface area. Orange identifies other groups. FDM and SLA keep Main by default for individual non-player models. Players, multi-model scenes and Original keep all pieces for review. Teal ghosts of excluded pieces are visible only during review.
2. **Exclude** removes the selection from the preview and all exports. **Include** brings it back. **Keep only** isolates one group and **Restore all** resets the selection. Close the panel for normal colours. Original coordinates, scale, texture alignment and paint remain intact. Removing a part can leave another above Z = 0.
3. For two or more measured groups, select **3MF** or **STL** and enable **Separate files** in Export for a ZIP. Every included group keeps its assembly coordinates. 3MF preserves the assigned face colours. Existing holes in Original are not sealed by this operation.

In a scene with multiple visible models, **Assembly** lists each body by name. The largest surface for each model is its body, even when a player is tiny beside a boss. Touching or fused models can share a physical piece. Review the assembly before adding a common base if you want to print the figures separately. The scan reports approximate gaps to surfaces of the same model. A gap can also belong to a nested shell or an intentional accessory. Contact alone does not establish a strong joint. Above 128 shells or 300,000 triangles, review uses vertex connectivity only and separate-file export is disabled. Geometry rebuilds clear exclusions so a changed model cannot inherit another part's selection. Recheck the pieces after changing print settings.

**Attach to body** adds a permanent pillar across the nearest gap. **Attach all** does this for every loose exterior piece and keeps your manual adjustments. These bridges become part of the print. Enclosed fragments stay excluded unless restored explicitly.

For a pendant or another fine detail, choose **Place bridge** before attaching, or **Edit bridge** to adjust an existing pillar. The main viewport focuses on the join. Drag either toolbar by its dotted handle to move it out of the way. Double-click the handle to reset its position.

1. Drag the dots to move the two ends. Alternatively, select **Piece end** or **Body end**, then tap the teal piece or grey body. Each end stays on its own surface. Drag elsewhere to orbit and scroll or pinch to zoom. **Focus** (F) recentres the join. **X-ray** hides neighbouring pillars and makes the body and current pillar translucent.
2. Set **Diameter** and **Overlap per end** in millimetres. Overlap extends the cylinder into both surfaces. Check for protruding ends from several angles. To resize the other existing pillars on this body as well, tick the matching option. Their endpoints stay in place.
3. **Apply bridge** joins the solids. **Cancel** or Escape discards the draft and returns to the previous view. **Remove bridge** keeps the loose piece. Review the result in your slicer, especially when making a bridge thinner.

Saved projects restore bridges on matching geometry. Excluding either end drops its bridge. Geometry changes reapply the preset defaults. Large models with an incomplete contact scan keep all pieces.

## Split a connected print

Choose **FDM solid** or **SLA resin** and either **3MF** or **STL**. Keep one connected group, then open **Print setup → Model parts**.

1. Choose **Find a printable split** to check suggested planes. **Cut and connector settings** also accepts a specific axis and a position measured from the selected piece’s minimum along that axis. For example, Z at 50% is halfway up that piece.
2. Compare the proposed cuts in the drop-down. **Show together** closes the preview gap. **Show apart** exposes the mating surfaces. The seam length and section area describe the latest cut before the socket is removed.
3. **Adjust cut** copies the current plane into the controls. Change the position, connector or clearance and choose **Recheck cut**. **Reset edits** restores the last accepted settings. Check the fit before exporting.
4. To keep cutting, select a piece by its number and dimensions and choose **Split again**. You can use different connector settings for the next join. **Undo cut** steps back one split. **Keep whole** exits. The preview supports up to eight figure pieces plus separate dowels.
5. Export the ZIP before leaving the preview. It contains one file per piece in assembly coordinates. Extract all files, orient them for printing and check the layer preview. The gap is only for viewing. Split previews are temporary and do not reopen from a project file.

### Connector fit

| Option | Result |
| --- | --- |
| Round plug | A pin on one half and a blind socket on the other. The parts can rotate around the pin. |
| D-shaped plug | A matching flat on the plug and socket helps align the parts. |
| Loose dowel | Two blind sockets and a separate round pin. Depth is the insertion length per half. |
| Plain cut | Two flat surfaces for bonding, including thin sections without room for a socket. |

Leave diameter and depth blank for automatic sizing. Specified sizes stay fixed. **Per side** is the radial gap in millimetres. A 5 mm plug at 0.20 mm per side gets a 5.40 mm socket. The starting values are 0.20 mm for FDM and 0.15 mm for SLA. **Extra depth** starts at 0.40 mm per socket.

Choose **Export tolerance test** for the selected joint. Print the labelled strip and sample together at 100% scale with your intended material, layer height and profile. Its five gaps increase by 0.05 mm, centred on the chosen value where possible within 0–1 mm. The numbers are per side. Enter your preferred fit and recheck. Keep the tested diameter and depth fixed to reproduce the sample. A change of orientation, material or shrinkage can change the fit.

Runeform scores axis-aligned planes using section area, narrow regions, source-part bounds, seam length, colour variation, room for a socket and balance. It checks wall space along the socket, including both sides of a dowel, and reserves space around previous joins. It rejects disconnected parts, invalid edges, unexpected volume changes and detected new intersections. Existing intersections may remain. A plane can cross multiple limbs or miss a curved equipment seam. Inspect each candidate, especially on thin wings, before slicing.

## Print presets

The numbered sections in **Print setup** follow the order of a typical print. You can return to any section.

1. **Print preset** — Choose **FDM solid** or **SLA resin**, set the figure size and pick a quality profile. Adjust smoothing and texture cutouts here. The summary shows which repairs will run.
2. **Display base** — Optionally choose a shape, surface and nameplate.
3. **Model parts** — Review loose pieces or preview an automatic split when the mesh supports it.

Choose the file format in **Export**. Check fine details and supports in the slicer.

| Mode | Preset | When to use it |
| --- | --- | --- |
| FDM | **Balanced** (recommended) | For most figures. Tries local intersection repair and thin-area reinforcement. A 0.4 mm nozzle starts with 0.5 mm sheets and a 0.45 mm wall target. |
| FDM | Fine detail | For delicate features such as wing edges. Seals and joins the mesh without local repair or reinforcement. |
| FDM | Sturdy | For figures handled often. Uses thicker sheets and a higher reinforcement target, both 0.8 mm with a 0.4 mm nozzle. |
| SLA | **Solid** (recommended) | A sealed figure with 0.5 mm sheets. Leaves the interior solid. |
| SLA | Reinforced | Uses 0.7 mm for open sheets and a 0.7 mm target for thin walls. Player details may use smaller offsets. Local reinforcement protects sampled thick surfaces, but sealing and crossing repair can still change the model. Check **Thin walls** and **Model parts** before slicing. |
| SLA | Hollow | For larger figures. Cuts a cavity with a 2 mm shell target and two 3 mm openings. Check the exits before slicing. |

Open **Advanced settings** to adjust the preset. **Modified** marks changes and **Reset** restores the selected preset for the current nozzle. Choosing another preset replaces those edits. Switching between FDM and SLA preserves each mode’s last settings until you reload. Size, smoothing and display base are shared and stay independent of preset changes.

## Inspect and improve a print

Choose **FDM solid** or **SLA resin**. Use the **Inspect print** pulse icon above the model to open a movable panel. Choose an overlay or move the Z section slider. Click the icon again or use **×** to clear both. Overlays and the Z section never change file geometry or colours. Turn them off to paint.

| Control | Effect |
| --- | --- |
| Sheet thickness | Sets how much material to add to each open sheet during sealing. The default is 0.5 mm. |
| Nozzle and wall target | Changing the FDM nozzle updates sheet thickness and wall target wherever they still match the preset. Set the target to match your actual profile. SLA has a separate target in mm. Changing a target alone only changes analysis unless reinforcement is enabled. |
| Wall thickness | Hover a face for its thinnest accepted sample. Red is below 70% of target, amber below target, teal at or above target and grey uncertain. The flagged area counts entire triangles. |
| Intersections | Highlights pairs of crossing faces. Coplanar overlaps and very small intersections can be missed. |
| Repair local intersections | Attempts small local corrections and keeps changes only when the detected crossing count falls without introducing new detected pairs. Residual crossings are still reported. |
| Reinforce thin areas | Moves vertices on the two sides of thin regions, capped at 0.5 mm per vertex. Rechecks thickness and intersections. Some details cannot be reinforced within the limit. |
| Z section | Hides the geometry above the slider height to inspect the interior. Set to 100% to show everything. |

Both geometry edits are optional. Switch them off to recalculate from the original parts. They run before base fusion and hollowing, so run Inspect on the final result. Geometry changes can switch paint layers. Finish preparation before custom painting.

## SLA resin

Start with a solid model. Select **Resin risks** to highlight raised local minima in red and steep downward faces in amber. The report estimates cup area during a bottom-up build and trapped space after removal from the plate. It assumes the displayed Z orientation and no supports. A camera rotation does not rotate the print. Recheck after orienting and adding supports in a resin slicer.

Choose **Hollow** or enable **Hollow and drill two holes** in Advanced settings. This uses a 2 mm shell target and 3 mm openings by default. It subtracts the largest connected inner cavity, leaving smaller regions solid. Choose Bottom, Front or Left for the first opening and the same or opposite side for the second. Positions are automatic. The drilled holes are part of the exported mesh. The panel reports displaced volume and the two exit coordinates in mm.

Use **Z section** and orbit underneath to check the result. A base, another body part or a narrow cavity can obstruct a drill path. Change the axis, diameter or pose if generation fails. Keep the openings clear during printing and check internal drainage and supports at the actual slice resolution. The app cannot verify that resin will flow through every branch.

## Detail check · King Black Dragon

On snapshot **2798**, NPC 50 in its original pose at 120 mm with markers hidden starts with 9,082 faces. FDM solid → Fine detail with 0.5 mm sheets and smoothing off produced 12,198 faces, one shell, no open edges and unchanged bounding dimensions. The median sampled wing thickness was 0.548 mm. The mesh still has intersecting faces. Bambu Studio sliced the STL with a warning about floating regions. Check supports and thin features in the layer preview. No physical print was tested.

<details>
<summary>Wing thickness by sheet setting</summary>

| Sheet setting | Membrane median | 10th–90th percentile | Connected shells |
| --- | --- | --- | --- |
| 0.80 mm | 0.846 mm | 0.818–0.895 mm | 1 |
| 0.60 mm | 0.647 mm | 0.619–0.710 mm | 1 |
| **0.50 mm** | **0.548 mm** | **0.520–0.618 mm** | **1** |
| 0.45 mm | 0.498 mm | 0.470–0.571 mm | 3 |
| 0.40 mm | 0.448 mm | 0.421–0.529 mm | 1 |
| 0.30 mm | 0.348 mm | 0.321–0.434 mm | 1 |

The 0.45 mm result illustrates that small changes in the boolean union can affect connectivity. A smaller setting can produce a single shell again. Check each pose and size separately.

Measurements sampled 1,000 points by area on each upward-facing wing patch. The results apply to this size, pose and snapshot.

</details>

## Example · posed King Black Dragon

This setup was tested on OpenRS2 snapshot **2798** with all four body parts visible and transparent faces hidden.

1. Open **NPC 50 → Body → Pose**. Select **Idle variant 1 · 17776** at **35%**. The folded wings make the dragon taller at the same longest dimension. Use **Original** while trying different positions to avoid rebuilding a solid after every change.
2. Set **120 mm → FDM solid → Fine detail** with **0.5 mm** sheets. Leave **Mesh smoothing** off.
3. Choose a **Round** display base with a 5 mm rim, 3 mm height and 1 mm embed. Check the combined dimensions and the number of shells.
4. Choose **Filaments → 9 · H3C**. Review the swatches and paint any local corrections. Export 3MF and inspect the colour count before accepting any simplification.

The resulting 3MF measured 83.5 × 120.0 × 94.9 mm with a 68.6 mm diameter base. Independent mesh inspection reported one watertight shell with consistent winding. Bambu Studio 2.9.2.65 on Linux imported all nine colours. This verifies import and geometry only. Inspect the layer preview, supports, small gaps and filament choices before printing.

## Poses and display bases

![Eight terrain samples with continuous relief around the walls](terrain.png)

Choose **FDM solid** or **SLA resin**, a **Display base** shape, then a **Surface**. Use the arrows beside **Surface pattern** to browse numbered variations. Go back one step to restore the previous layout. The project saves the pattern number. Each surface starts with the colours shown in the gallery. **Reset colours** restores the base, detail and lettering colours without changing the pattern. **Detail** marks seams or highlights with a second face colour. It participates in filament reduction. STL retains relief only.

Choose **Display base → Edit base · Move & sculpt**. The viewport toolbar opens in **Move**. Drag the figure freely on the base, drag an arrow along one axis or enter X and Y in millimetres. Switch to **Sculpt** and back to **Move** without losing the camera view or draft changes. **Top** looks down on the base, **Back** returns to the previous view and **Orbit** lets you rotate the camera. **Centre** restores automatic placement. Choose **Apply** to save both modes and rebuild the foot contacts. **Cancel** or Escape discards the entire draft.

Height stays locked. The nameplate and sculpted terrain stay on the base. The tool keeps the contact points inside the rim. Increase **Size and edges → Rim** for more room. Projects save the offset and constrain it again if you change the base or stance. On a shared base, all figures move together. Use **Pose Studio** to move an individual figure relative to the others.

The base follows both feet through a stride, even with **Connect raised feet** off. Runeform tracks low points from the original pose and checks the underside of the prepared mesh. Open **Edit base → Sculpt** and enable **Connect raised feet** to blend slopes into the terrain beneath raised soles. Leave it off to keep the gaps open.

Check the terrain rise count and orbit underneath before slicing. Detection uses geometry, so it may pick up a low tail or miss a foot that starts above the ground. A foot needs enough thickness for the join. The tool skips uncertain contacts and cannot guarantee balance or strength. Try a different frame or **Plant feet** if needed.

Choose **Edit base → Sculpt → Terrain** to work on the top surface. Drag on the base to raise it. **Lower** removes added height. Adjust the brush radius and height in millimetres. Choose **Orbit** or hold Alt while dragging to rotate. Undo reverses a stroke and Clear resets the current layer. Overlapping terrain strokes can raise a point by up to 6 mm in total.

The Terrain toolbar keeps the current camera and grid. **Fit base** centres the brush area. **Connect**, **Block** and **Erase** hide the base to expose the figure. **Below** moves the camera to the underside. Green requests a rise and red suppresses one. Automatic rises skip soles within 0.65 mm above the embed depth to avoid a ridge around a flat seat. Use **Connect** for a deliberate shallow join.

**Sculpt → Freeform** changes the base mesh on the top, rim, walls and underside. The temporary clay preview makes shallow dents easier to see. **Pull** moves the surface out along its normal and **Push** presses it in. Choose **Front** or **Side** to reach a wall. Use **Orbit** or Alt + left-drag for other angles. **Below** looks underneath. Turn off **Lock bottom** to shape the underside. Turning it back on protects the underside during future strokes and keeps any previous edits. Check that the part can stand flat before printing.

Terrain heights are applied first, followed by freeform strokes. Each layer stores up to 32,768 brush samples per project. One drag can place several samples. This limit protects project loading and export from unbounded replay. The counter shows the active layer's sample count. **Clear** affects the active layer only. **Undo** reverses the most recent sculpt operation across layers. **Apply** rebuilds the solid and returns to the selected colours. Check thin areas, foot contacts and the nameplate after deep strokes. Freeform moves existing vertices, so it cannot add separate parts or cut through the base.

| Sculpt shortcut | Action |
| --- | --- |
| F, then move left or right | Adjust radius |
| Shift + F, then move left or right | Adjust Freeform strength or Terrain height |
| Click or Enter / Escape | Confirm / cancel the adjustment |
| Alt + right-drag horizontally | Resize the brush until release |
| Hold Ctrl while brushing | Temporarily reverse Pull/Push or Raise/Lower |
| Ctrl + Z or Cmd + Z | Undo a stroke |

Keep the pointer over the viewport for shortcuts. Touch users can use the radius and strength or height sliders, both brush directions, Orbit and Undo.


**Brush** follows the radius. **Flat fill** selects connected triangles whose normals stay within **From seed** degrees of the first triangle. **Downward only** filters both tools, including erase. **From down** measures from straight down, so 0° selects horizontal undersides and 90° includes all downward slopes. Painting a request or veto enables connections. Changing the mesh or pose resets paint tied to its triangles.

**Apply** rebuilds the joins and restores the finished surface, colours and lettering. The brush preview omits the final union and print checks. Inspect the result from below and review the slicer preview. **Cancel** discards the session.

Under **Size and edges**, **Wrap sides** is on by default. It rolls the pattern over the shoulder and down the walls, fading into a flat bottom. A raised border separates the top and side details. Enter a short name to extend the front of the base with a matching surface and a level area for the letters. Choose **Pixel** (Jersey 10), **Modern** (Inter Bold) or **Smooth**. Smooth extrudes the outlines of Inter directly, including the openings in letters. Names with characters outside the bundled Latin font fall back to Modern. Check small letter strokes in the slicer.

Try a 5–6 mm base with wrapped lava fissures and a dark base colour, or a slim raised border around temple rings. Height excludes hills, foot contacts and the surface relief, which adds up to about 1.2 mm by itself. Check the figure’s contact with the finished surface. Complex terrain adds triangles and can slow down processing, especially with a second colour. Older projects using the previous terrain generator rebuild with the new relief. Review any face-specific paint and loose-piece choices after loading.

- Runeform loads the list of poses with the body. The selected animation downloads once and plays locally. While moving, the preview shows the source mesh without print processing, bases or filament remapping. Export becomes available when the selected frame finishes processing. In Pose studio, only **Use pose** runs print processing. The pose applies to all of the original body's parts together, leaving added objects and their transforms alone. Choose **Original** in the Pose menu to restore the initial geometry.
- Both legacy frame sequences and skeletal clips are supported. Sequences spanning multiple legacy archives, mismatched rigs and incomplete caches can fail. The previous pose stays selected on a lookup failure. Some NPCs have no suitable sequences. Head variants, separately imported items, scenery and additional NPCs stay in their imported pose.
- **Display base** is available in FDM solid and SLA resin. Round, oval and rectangular shapes fit the points near the bed, including the selected rim allowance. Height and embed are measured in mm. The surface levels out at contact points. **Embed** sets the small overlap needed for fusion, initially 0.12 mm. Saved projects keep their previous depth. Manifold fuses the parts with a boolean union. The figure keeps its selected size. The base can increase the overall dimensions.
- A raised foot or disconnected prop can remain above the base. Choose a more stable pose, increase embed or adjust individual parts. Check shell count and balance. The base colour participates in palette reduction.

## Paint the print surface

Set pose, geometry, base and palette first. Click the **paintbrush** above the viewport or press **B** in Filaments or Full colour. In Filaments, pick a swatch in the brush toolbar to paint with that filament. Editing the corresponding swatch on the left also changes faces painted with it. In Full colour, pick a custom RGB colour.

| Control | Effect |
| --- | --- |
| Brush | Click or drag over connected triangles. Diameter is in mm. Each dab always paints the hit triangle. The cursor ring estimates the brush footprint at the orbit centre. |
| Fill region | Recolour the connected region matching the clicked face's current colour. |
| Erase | Return faces to their automatic colours. |
| Ctrl + Z or Ctrl + Y | Undo or redo a stroke. Clearing all strokes on a layer is undoable too. |
| Alt + drag, right-drag, wheel | Orbit, pan and zoom while painting. |
| Esc | Finish painting and return to normal navigation. |

Strokes apply after automatic colour reduction. They remain in memory on up to six recently used combinations of mesh geometry and palette size, with a separate layer for Full colour. Up to 32 strokes per layer can be undone. Changes to geometry or pose can hide an existing layer. Returning to the exact same mesh and palette size can restore it. Replacing the model or closing the app clears the layers. Export the current result before doing either. 3MF and GLB include the active layer. STL and Mono omit paint.

## Colour workflow

| Mode | When to use it |
| --- | --- |
| Filaments | Start with **9 · H3C** or choose a limit of 2–9. Click a swatch to change every region assigned to it. Identical swatches export as one colour. |
| Full colour | Send all sampled face colours to Studio and decide how to simplify or mix them there. This can produce thousands of colours. |
| Mono | Choose **Export colour** for the preview, 3MF, OBJ and GLB. Projects remember it. STL carries geometry only. |

**For the H3C**, the nine-colour preset is a cap for discrete colour regions. [Bambu’s CMYKW workflow](https://blog.bambulab.com/what-h3c-brings-to-makers/) uses layer mixing. Choose **Full colour** to retain the most source information, then configure filament matching and any mixed colours in Studio. Runeform does not generate mixing ratios, select physical tool slots or embed machine settings.

- Set the geometry and dimensions first. **Merge patches below** lets a small colour patch take the colour of a larger neighbour along the longest shared boundary. The threshold is surface area in mm². Start at 0.25 mm², or turn it off to retain tiny accents. Isolated parts stay separate. This filter applies only in Filaments mode.
- Expand a model ID to set a solid **Part colour** before palette reduction. **Restore** removes the override. Swatch edits apply to matching source swatches. Opening another model or changing the palette limit clears those edits. Geometry changes can recalculate the palette.
- **Hide transparent faces** skips triangles with zero alpha on all three vertices. Some are brightly coloured markers that can consume a filament slot. Uncheck it to keep every decoded face with **Original**.
- RSMV supplies the vertex tints, material definitions and diffuse textures. Runeform applies entity-specific recolours, samples four points per triangle and averages in linear light. FDM solid carries original face colours through the boolean operations. Light, effects, transparency within textures and detail smaller than those samples will differ from the game. A warning indicates missing material data. Try another snapshot if the local cache is incomplete.
- For a quick check, try **Items → Red partyhat** and **Blue partyhat**. Both use model 2635 in snapshot 2798. Their definitions change its colour.
- Full colour can trigger aggressive simplification in Bambu Studio. Review both previews and adjust the target colour count before clicking **Next**.

## Data sources and search

- The default source is the newest listed English live RS3 snapshot. The selector includes recent historical builds from 910 onward. Cache compatibility varies. If an update breaks decoding, try **#2798**, build 952.1 from 11 December 2026.
- Search uses internal cache names and a short list of friendly aliases. Words may be entered in any order. Results are limited to 60. Some assets have cryptic names or no name. Enter a numeric ID in the correct category to bypass name lookup. NPC, item, scenery and raw model IDs are separate namespaces.
- The app downloads indexes, name tables and required JS5 groups on demand. It checks group CRCs. The desktop app and local server reuse downloaded data in `~/.rs3-printable`. The snapshot list refreshes on launch after an hour. Close the app and delete this directory to clear downloaded data. Set `RS3_DATA` to change the directory.
- If the folder containing `js5-47.jcache` is found under `%ProgramData%\Jagex\RuneScape`, a **Local NXT cache** option appears. Override the directory with `RS3_CACHE` and the local build number with `RS3_BUILD` (defaults to 952). SQLite files are opened read-only. Missing groups are common in partial caches. Switch to OpenRS2 if needed. The app still attempts to refresh the snapshot list on startup.
- No models ship with the project. OpenRS2 receives requests for the snapshot list and selected remote data. Search text is processed on your machine.

## Geometry and limitations

**Repair mesh issues** is optional under **Original**. Toggle it off to recover the source geometry. Projects saved with the former Clean preset open with repair enabled. New hole patches use an adjacent face colour. Inspect the result with **Compare models**, especially where equipment overlaps or an opening was intentional.

| Mode | Operation |
| --- | --- |
| Original | Retain the decoded visible triangles in the static pose, with axis conversion, assembly transforms and scaling. |
| Original with **Repair mesh issues** | Remove duplicates and collapsed faces, align neighbouring faces, patch unambiguous convex holes of up to eight edges and report intersections without moving surviving vertices. Review remaining issues. Intentional double-sided faces can be lost. |
| FDM solid | Clean the source triangles, orient connected patches, seal holes, add walls to open sheets and join overlapping volumes. Preserve matched face colours. |
| SLA resin | Use the same sealing and local edits, with optional hollowing and two drilled openings. |

Original repair uses Runeform’s own surface cleanup and intersection checks accelerated by **three-mesh-bvh**. Print presets restart from the source assembly. They use Runeform’s patch and thickness logic, then **Manifold** in WebAssembly for solid operations. **Repair local intersections** under advanced print settings can displace vertices. Use the comparison view to inspect changes.

**FDM solid** and **SLA resin** estimate whether each open patch is a sheet by comparing the area needed to close its boundary with the existing surface area. Sheet thickness sets the total target thickness before final scaling. Very small player details use a lower limit to avoid swelling eyes, hair and armour trim. These features may fall below the nozzle width. Check thin walls and loose pieces, and enlarge the player or the whole scene if necessary. It does not impose a minimum thickness on existing solid parts. Small holes are capped and enclosed inward-facing shells removed. Disconnected accessories can remain separate. This method can leave self-intersections, especially where the original model folds into itself. The crossing check flags some intersections and can miss coplanar overlaps or very small features. If a layer is missing, inspect the affected part in isolation, check the pose and adjust the sheet thickness.

The checks count edges with one incident face, edges with excess faces or conflicting winding, and vertex-connected shells. They do not prove printability or detect all self-intersections. The app preserves disconnected parts so you can decide which ones to remove.

STL and 3MF use millimetres and Z-up. 3MF keeps one welded mesh and uses standard Materials and Properties colour groups. Slicers lacking this extension may ignore colour. GLB uses metres, Y-up and vertex colours with separate corners for flat normals and per-face colours. Prefer 3MF for slicing. All formats export the visible assembly as static geometry. Only the selected still pose is exported. Runtime morphs, some part offsets, terrain deformation and live in-game effects are outside this version. Some configurations reference no standalone model. Automatic supports and slicer simulation are outside this version.

## GitHub Pages

In [Settings → Pages](https://github.com/Ryoshoru/runeform/settings/pages), set the publishing source to **GitHub Actions**. Run [Publish Runeform](https://github.com/Ryoshoru/runeform/actions/workflows/pages.yml) on `main` for the first deployment. Pushes to `main` automatically build, test and deploy the site. Only `site/` goes into the Pages artifact. It contains the bundled web app, workers, WebAssembly, font, stylesheet and notices. No game cache, exported models, source maps or desktop server are included.

To preview the standalone build locally, run `npm ci`, `npm run build:pages` and `python -m http.server 8080 --bind 127.0.0.1 --directory site`. Open [localhost:8080](http://127.0.0.1:8080/). Opening the HTML file directly from disk will prevent the workers from loading.

## Development

- `src/api.js` and `src/archive.js` share lookup and decoding between the desktop server and the Pages worker. `browser/cache.js` handles IndexedDB. `src/cache.js` provides disk caching and local NXT SQLite access. The npm lockfile pins RSMV to [a92b892](https://github.com/skillbert/rsmv/tree/a92b8920b9b9842adde78822646ecad1a6f4fc15).
- `src/models.js` resolves variants and decodes highest-detail meshes. `src/server.js` serves the UI and read-only API.
- `src/materials.js` reads DDS and PNG textures. `src/paint.js` samples the surface. `ui/palette.js` reduces colours using area-weighted OKLab clustering and filters small patches.
- `src/oldschool.js` reads OSRS groups, definitions and sequences. `src/osrsMesh.js` projects UVs from cache triangles, `src/osrsTexture.js` decodes sprite maps and `src/osrsMotion.js` samples frame-based animations. `src/osrsSkeleton.js` reads skeletal curves and shares the skinning code in `src/motion.js` with RS3.
- `src/player.js` decodes public avatar data using RSMV definitions and colour mappings from [Skillbert’s avatar implementation](https://github.com/skillbert/rsmv/blob/a92b8920b9b9842adde78822646ecad1a6f4fc15/src/3d/scene/avatar.ts). To test a real avatar, supply `RS3_APPEARANCE` together with `RS3_LIVE`. No personal appearance data is bundled.
- `ui/repair.js` seals and unions meshes. `ui/smooth.js` computes crease-aware normals and interpolating subdivision.
- `src/poses.js` uses RSMV and Three.js to decode animations. `src/motion.js` samples the indexed mesh locally for playback and export. `ui/base.js` uses Manifold WebAssembly for the base union.
- `ui/painter.js` handles surface editing. `ui/strokes.js` tracks connected triangles and paint layers.
- `ui/preview.js` renders the scene. The worker runs mesh analysis, repair and STL/3MF encoding away from the viewport.
- `ui/profiles.js` defines the FDM and SLA presets and how nozzle changes affect them.
- `ui/pieces.js` groups surfaces and writes per-piece files. `ui/pieceControls.js` manages review and reversible exclusion. `ui/cutouts.js` builds cutters from texture masks.
- `ui/textures.js` rebuilds UVs and material groups for the source view and GLB. `ui/analysis.js` handles local edits. `ui/diagnostics.js` maps measurement results to inspection colours and `ui/resin.js` handles hollowing, drill paths and resin risk estimates.
- For the published app, see [automated browser journeys](pages-testing.md).
- For the optional touch browser check, install Python Playwright and its Chromium browser, start `npm run web` and run `python tests/mobile.py` in another terminal. You can also pass the hosted app URL as the first argument. This loads NPC 50, checks the compact and desktop layouts and downloads a 3MF into the temporary browser session.
- `npm test` rebuilds and runs offline tests. To include real cache integration on PowerShell, run the following.

```powershell
$env:RS3_LIVE = "2798"
npm test
Remove-Item Env:RS3_LIVE
```

Set `OSRS_LIVE` to `2796` for the optional Old School tests. They check name search, all five parts of NPC 239 (2,611 visible triangles plus the 28-face shadow), Old School outfits, weighted animation and six models with non-triangle mappings, item 4151, scenery 1276, raw model 1570, texture layers and saved pose coordinates for legacy and skeletal clips. The optional mobile browser check also compares control positions before and after switching games when this variable is set.

Cache 2798 resolves NPC 50 to 77889, 77892, 77893 and 77890, totalling 9,087 source triangles or 9,082 with transparent markers hidden. The integration test also covers repeatable poses for NPCs 50 and 5917, items 1038, 1042 and 2353, scenery 1276, raw model 77889 and name lookup. Set `RS3_LIVE` to `local` for a populated local cache.

## Attribution and use

See the [licensing and release notes](licensing.md) before publishing source or distributing a build. Keep game assets and exports out of Git. Review the [Jagex Fan Content Policy](https://legal.jagex.com/docs/policies/fan-content-policy) before sharing any work.

Created using intellectual property belonging to Jagex Limited under the terms of Jagex's Fan Content Policy. This content is not endorsed by or affiliated with Jagex.
