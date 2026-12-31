import { partInPreview } from './layout.js';
import { withoutMarkers } from './geometry.js';
import { texturedOBJ } from './obj.js';
import { terrainEditor } from './terrainEditor.js';
import { hiddenLines } from './wireframe.js';
import { sceneLights } from './lighting.js';
import { measure, fitDistance, floorGrid, studioMapping } from './framing.js';
import { movingBody } from './motionPreview.js';
import { textureGeometry } from './textures.js';
import { MeshBVH } from 'three-mesh-bvh';
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

export function preview(host) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  host.append(renderer.domElement);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(36, 1, 0.1, 10000);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, renderer.domElement);
  let toolView,
    comparison,
    split = 0.5;
  // Geometry, colours, overlays and camera are often updated together.
  // Submit the final state once, before the next browser paint.
  let poseBounds, poseRect;
  let paused = false,
    dirty = false;
  function render() {
    if (dirty) return;
    dirty = true;
    if (!paused) queueMicrotask(draw);
  }
  const edges = hiddenLines();
  function drawSurface() {
    // Comparison swaps casters for each half. Animation changes the
    // positions every frame, even when it reuses the geometry buffer.
    if (comparison || moving) invalidateShadow();
    if (mat.wireframe && (moving || mesh.visible)) edges.draw(renderer, scene, camera, moving?.mesh ?? mesh);
    else renderer.render(scene, camera);
  }
  function draw() {
    if (paused || !dirty) return;
    dirty = false;
    if (toolView) return renderer.render(toolView.scene, toolView.camera);
    if (!comparison) return drawSurface();
    const { width: w, height: h } = renderer.getSize(new T.Vector2());
    const cut = Math.round(w * split);
    const { geometry, material } = mesh;
    renderer.setScissorTest(true);
    try {
      for (let i = 0; i < 2; i++) {
        const surface = comparison[i];
        mesh.geometry = surface?.geometry ?? geometry;
        mesh.material = surface?.material ?? material;
        renderer.setScissor(i ? cut : 0, 0, i ? w - cut : cut, h);
        if (i ? cut < w : cut > 0) drawSurface();
      }
    } finally {
      mesh.geometry = geometry;
      mesh.material = material;
      renderer.setScissorTest(false);
    }
  }
  controls.addEventListener('change', render);
  const { key, set } = sceneLights(scene, document.getElementById('lightPreset').value);
  key.castShadow = true;
  // A camera move, brush hover or selection changes no light-space depth.
  // Cache only this light. Other tool scenes own their lighting.
  key.shadow.autoUpdate = false;
  function invalidateShadow() {
    key.shadow.needsUpdate = true;
  }
  invalidateShadow();
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    invalidateShadow();
    render();
  });
  // Keep Three's five PCF samples, but compare one texel per sample.
  // Linear filtering of depth comparisons is driver-dependent in WebGL.
  const shadowSize = Math.min(2048, renderer.capabilities.maxTextureSize);
  const depthTexture = new T.DepthTexture(shadowSize, shadowSize);
  depthTexture.compareFunction = T.LessEqualCompare;
  depthTexture.minFilter = depthTexture.magFilter = T.NearestFilter;
  key.shadow.mapSize.set(shadowSize, shadowSize);
  key.shadow.map = new T.WebGLRenderTarget(shadowSize, shadowSize, { depthTexture });
  key.shadow.bias = -0.0002;
  key.shadow.radius = 4;
  const ground = new T.Mesh(
    new T.PlaneGeometry(1, 1),
    new T.ShadowMaterial({ opacity: 0.34, depthWrite: false }),
  );
  ground.receiveShadow = true;
  scene.add(ground);
  const mat = new T.MeshStandardMaterial({
    color: 0xe6e1d8,
    roughness: 0.72,
    side: T.DoubleSide,
    flatShading: true,
  });
  const mesh = new T.Mesh(new T.BufferGeometry(), mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const grid = floorGrid();
  scene.add(mesh, grid);
  const marker = new T.Box3Helper(new T.Box3(), 0x6ef4d4);
  marker.material.depthTest = false;
  marker.material.transparent = true;
  marker.renderOrder = 10;
  marker.visible = false;
  scene.add(marker);
  const ghost = new T.Mesh(
    new T.BufferGeometry(),
    new T.MeshBasicMaterial({
      color: 0x46dfbd,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      depthTest: false,
      side: T.DoubleSide,
    }),
  );
  ghost.visible = false;
  ghost.renderOrder = 9;
  scene.add(ghost);
  // A separate draw keeps the printable surface, picking and exports untouched.
  // Show a faint silhouette through armour and a brighter tint on visible faces.
  const tint = new T.MeshBasicMaterial({
    color: 0xffba24,
    transparent: true,
    opacity: 0.66,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    side: T.DoubleSide,
  });
  tint.forceSinglePass = true;
  const silhouette = tint.clone();
  silhouette.opacity = 0.16;
  silhouette.depthFunc = T.GreaterDepth;
  let selection;
  function clearSelection() {
    if (!selection) return;
    const { visible, hidden, release } = selection;
    selection = null;
    scene.remove(visible, hidden);
    visible.geometry.dispose();
    release();
    render();
  }
  let textureParents, sourceFaces, renderFaces, duplicates;
  let topology,
    tree,
    textured,
    display = mesh.geometry,
    diagnostics,
    section = null;
  const overlay = new T.MeshStandardMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    flatShading: true,
    roughness: 0.8,
  });
  const clip = new T.Plane(new T.Vector3(0, 0, -1), 0);
  renderer.localClippingEnabled = true;
  const unpainted = mat.clone();
  unpainted.color.set(0xe6e1d8);
  let filePreview = null;
  function releaseGeometry() {
    invalidateShadow();
    display.dispose();
    textured?.dispose();
    diagnostics?.dispose();
    diagnostics = textured = section = null;
    mesh.material = mat;
    mat.clippingPlanes = null;
    tree = null;
    topology?.dispose();
  }
  function updateSurface() {
    invalidateShadow();
    mesh.geometry = diagnostics ?? textured?.geometry ?? display;
    mesh.material = diagnostics ? overlay : (textured?.materials ?? mat);
    if (filePreview && !diagnostics) {
      mesh.geometry = display;
      mesh.material = filePreview === 'stl' ? unpainted : mat;
    }
    for (const m of [mat, unpainted, overlay, ...(textured?.materials ?? [])]) {
      m.clippingPlanes = section == null ? null : [clip];
      m.clipShadows = true;
      m.wireframe = mat.wireframe;
    }
    render();
  }
  const raycaster = new T.Raycaster();
  let mode = '3D',
    size = [100, 100, 100];
  const directions = { '3D': [0.42, -1, 0.56], Front: [0, -1, 0], Side: [1, 0, 0], Top: [0, -0.00001, 1] };
  let framedDistance = 0,
    extent;
  function fit() {
    const radius = Math.hypot(...size) / 2;
    const distance = fitDistance(camera, host, radius, extent);
    controls.minDistance = radius * 0.025;
    controls.maxDistance = distance * 5;
    camera.near = radius * 0.001;
    camera.far = distance * 10;
    camera.updateProjectionMatrix();
    return distance;
  }
  const centre = new T.Vector3();
  function frame(next = mode) {
    mode = next;
    const dir = new T.Vector3(...directions[mode]).normalize();
    controls.target.copy(centre);
    extent = measure(camera, dir, topology?.attributes.position, controls.target);
    framedDistance = fit();
    camera.position.copy(dir).multiplyScalar(framedDistance).add(controls.target);
    controls.update();
    render();
  }
  const drawingSize = new T.Vector2();
  function resize() {
    if (paused) return;
    const { clientWidth: w, clientHeight: h } = host;
    renderer.getSize(drawingSize);
    if (!w || !h || (framedDistance && drawingSize.x === w && drawingSize.y === h)) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    if (!framedDistance) return frame();
    // Keep pan, orbit and the user's zoom relative to the fitted model.
    const distance = fit();
    camera.position
      .sub(controls.target)
      .multiplyScalar(distance / framedDistance)
      .add(controls.target);
    framedDistance = distance;
    controls.update();
    render();
  }
  new ResizeObserver(resize).observe(host);
  // Both halves use the same camera, lighting and pixel coordinates. Reuse
  // the live surface on the right, including paint, texture and mono modes.
  function surface(data, parts, hide) {
    if (!data) return null;
    const g = new T.BufferGeometry();
    const xyz = new Float32Array(data.faces.length * 3);
    const rgb = new Float32Array(xyz.length),
      c = new T.Color();
    data.faces.forEach((v, i) => {
      xyz.set(data.verts.subarray(3 * v, 3 * v + 3), 3 * i);
      if (i % 3 === 0) c.setHex(data.colors?.[i / 3] ?? 0xe6e1d8);
      c.toArray(rgb, 3 * i);
    });
    g.setAttribute('position', new T.BufferAttribute(xyz, 3));
    g.setAttribute('color', new T.BufferAttribute(rgb, 3));
    g.computeVertexNormals();
    const textured = parts && textureGeometry(g, parts, hide, 0);
    const material = textured?.materials ?? overlay.clone();
    if (!textured) material.roughness = mat.roughness;
    for (const m of [material].flat()) m.wireframe = mat.wireframe;
    return {
      geometry: textured?.geometry ?? g,
      material,
      dispose() {
        if (textured) textured.dispose();
        else material.dispose();
        g.dispose();
      },
    };
  }
  let moving;
  const canvas = renderer.domElement;
  function focus(x, y) {
    if (!topology || !controls.enabled || moving || host.classList.contains('painting') || section != null)
      return;
    const rect = canvas.getBoundingClientRect();
    const u = (x - rect.left) / rect.width;
    raycaster.setFromCamera({ x: 2 * u - 1, y: 1 - (2 * (y - rect.top)) / rect.height }, camera);
    const side = comparison?.[u < split ? 0 : 1];
    const visible = side ? new T.Mesh(side.geometry, side.material) : mesh;
    const hit = raycaster.intersectObject(visible, false)[0];
    if (!hit) return;
    camera.position.add(hit.point.clone().sub(controls.target));
    controls.target.copy(hit.point);
    controls.update();
    render();
    const cue = document.createElement('span');
    cue.className = 'pivot';
    host.append(cue);
    setTimeout(() => cue.remove(), 650);
  }
  // Pointer events avoid firing twice on devices synthesising mouse dblclick.
  let tap, previous;
  canvas.addEventListener('pointerdown', (e) => {
    tap = e.isPrimary && !e.button ? { x: e.clientX, y: e.clientY, time: e.timeStamp } : null;
    if (!tap) previous = null;
  });
  canvas.addEventListener('pointercancel', () => {
    tap = previous = null;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 6) tap = previous = null;
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!tap || e.timeStamp - tap.time > 350) return;
    if (
      previous &&
      tap.time - previous.time < 400 &&
      Math.hypot(tap.x - previous.x, tap.y - previous.y) < 16
    ) {
      focus(e.clientX, e.clientY);
      previous = null;
    } else previous = tap;
    tap = null;
  });
  return {
    clearSelection,
    highlight(part, from, to, hide, release) {
      clearSelection();
      if (toolView || paused || moving || filePreview || diagnostics) return false;
      const xyz = (hide ? withoutMarkers(part) : part).xyz;
      if (!xyz.length) return false;
      const geometry = new T.BufferGeometry();
      geometry.setAttribute('position', new T.BufferAttribute(xyz, 3));
      const matrix = partInPreview(part, from, to);
      const visible = new T.Mesh(geometry, tint);
      const hidden = new T.Mesh(geometry, silhouette);
      for (const object of [visible, hidden]) {
        object.matrixAutoUpdate = false;
        object.matrix.copy(matrix);
        object.renderOrder = object === hidden ? 6 : 7;
        scene.add(object);
      }
      selection = { visible, hidden, release };
      render();
      return true;
    },
    lighting(name) {
      set(name);
      render();
    },
    // Keep the prepared mesh (including the display base) and its last
    // rendered frame intact while the rig editor covers the viewport.
    pauseForPose() {
      clearSelection();
      poseRect = host.getBoundingClientRect();
      paused = true;
      // The stage expands under the outgoing sidebar before the rig is
      // ready. Keep the last frame at its original screen coordinates.
      const oldStyle = canvas.style.cssText;
      const pin = () => {
        const rect = host.getBoundingClientRect();
        Object.assign(canvas.style, {
          position: 'absolute',
          left: poseRect.left - rect.left + 'px',
          top: poseRect.top - rect.top + 'px',
          width: poseRect.width + 'px',
          height: poseRect.height + 'px',
        });
      };
      queueMicrotask(() => {
        if (paused) pin();
      });
      return () => {
        canvas.style.cssText = oldStyle;
        paused = false;
        // An orientation change can leave the host at the same size it
        // was while paused. Reconcile it even if no resize event follows.
        resize();
        if (dirty) queueMicrotask(draw);
      };
    },
    compare(a, b, parts, hide) {
      clearSelection();
      invalidateShadow();
      comparison?.forEach((s) => s?.dispose());
      comparison = a ? [surface(a, parts, hide), surface(b)] : null;
      render();
    },
    divide(fraction) {
      split = fraction;
      render();
    },
    animate(frame, parts, length, hideMarkers, mono, withTextures) {
      clearSelection();
      // Rebuild animation buffers only at a visibility transition.
      const dynamic = hideMarkers && frame.parts.some((p) => p.markers);
      const mask = dynamic ? frame.parts.map((p) => p.markers?.join(',') ?? '').join('/') : '';
      const previous = moving?.mesh;
      if (moving && mask !== moving.mask) {
        scene.remove(moving.mesh);
        moving.dispose();
        moving = null;
      }
      if (!moving) {
        const visibleParts = dynamic
          ? parts.map((p) => ({ ...p, markers: frame.parts[p.primary]?.markers ?? p.markers }))
          : parts;
        moving = movingBody(visibleParts, length, hideMarkers, mono, withTextures, mat.wireframe);
        if (previous) {
          moving.mesh.position.copy(previous.position);
          moving.mesh.scale.copy(previous.scale);
        }
        moving.mask = mask;
        scene.add(moving.mesh);
        mesh.visible = marker.visible = ghost.visible = false;
      }
      moving.update(frame);
      render();
    },
    endMotion(redraw = true) {
      if (!moving) return;
      scene.remove(moving.mesh);
      moving.dispose();
      moving = null;
      mesh.visible = true;
      invalidateShadow();
      if (redraw) render();
    },
    frame,
    directions,
    // Draw the isolated edit pair on the existing canvas. The model
    // camera and its orbit target stay intact until the tool exits.
    showTool(scene, camera) {
      clearSelection();
      toolView = { scene, camera };
      controls.enabled = false;
      render();
      return {
        render,
        restore() {
          toolView = null;
          controls.enabled = true;
          render();
        },
      };
    },
    editBase(data, hills, worker, apply) {
      clearSelection();
      const objects = [mesh, marker, ghost];
      const saved = objects.map((o) => o.visible);

      invalidateShadow();
      const stage = {
        scene, camera, controls, canvas, render, invalidateShadow, directions,
        grid, ground, wireframe: mat.wireframe,
      };
      const finish = (draft) => {
        invalidateShadow();
        objects.forEach((o, i) => (o.visible = saved[i]));
        host.classList.remove('painting');
        render();
        apply(draft);
      };
      terrainEditor(stage, data, hills, worker, finish);
      host.classList.add('painting');

      for (const o of objects) o.visible = false;
      render();
    },
    poseCamera() {
      return {
        rect: poseRect,
        gridPosition: grid.position.clone(),
        gridSize: grid.scale.x,
        poseBounds,
        target: controls.target.clone(),
        position: camera.position.clone(),
        restore(point, eye) {
          controls.target.copy(point);
          camera.position.copy(eye);
          controls.update();
          render();
        },
      };
    },
    direction: () => camera.position.clone().sub(controls.target).normalize().toArray(),
    reportFrame() {
      dirty = true;
      draw();
      return {
        canvas,
        position: camera.position.toArray(),
        target: controls.target.toArray(),
        split: comparison ? split : null,
      };
    },
    snapshot() {
      dirty = true;
      draw();
      const canvas = document.createElement('canvas');
      const source = renderer.domElement;
      const ratio = Math.min(240 / source.width, 170 / source.height);
      canvas.width = 240;
      canvas.height = 170;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#19242d';
      ctx.fillRect(0, 0, 240, 170);
      ctx.drawImage(
        source,
        (240 - source.width * ratio) / 2,
        (170 - source.height * ratio) / 2,
        source.width * ratio,
        source.height * ratio,
      );
      return canvas.toDataURL('image/webp', 0.84);
    },
    mark(piece, original, labels) {
      ghost.visible = !!original;
      if (original) {
        const index = [];
        labels.forEach((id, i) => {
          if (id === piece.id) for (let k = 0; k < 3; k++) index.push(original.faces[3 * i + k]);
        });
        ghost.geometry.dispose();
        ghost.geometry = new T.BufferGeometry();
        ghost.geometry.setAttribute('position', new T.BufferAttribute(original.verts, 3));
        ghost.geometry.setIndex(index);
      }
      marker.visible = !!piece;
      if (piece) {
        marker.box.min.fromArray(piece.min);
        marker.box.max.fromArray(piece.max);
        marker.box.expandByScalar(Math.max(...size) * 0.008);
      }
      render();
    },
    sourceFace(index) {
      return sourceFaces?.[index] ?? index;
    },
    grid() {
      grid.visible = !grid.visible;
      ground.visible = grid.visible && !mat.wireframe;
      render();
      return grid.visible;
    },
    wire(flag) {
      mat.wireframe = flag;
      renderer.shadowMap.enabled = !flag;
      ground.visible = grid.visible && !flag;
      for (const surface of comparison ?? [])
        if (surface) for (const m of [surface.material].flat()) m.wireframe = flag;
      updateSurface();
    },
    filePreview(value) {
      clearSelection();
      filePreview = value;
      updateSurface();
    },
    textures(parts, hideMarkers, levels) {
      textured?.dispose();
      textured = parts
        ? textureGeometry(display, parts, hideMarkers, levels, sourceFaces, textureParents)
        : null;
      updateSurface();
    },
    diagnostic(colors, reference) {
      if (colors || reference) clearSelection();
      diagnostics?.dispose();
      diagnostics = null;
      if (reference) colors = reference.colors;
      if (colors) {
        diagnostics = new T.BufferGeometry();
        if (reference) {
          const vertices = Float32Array.from(
            { length: reference.faces.length * 3 },
            (_, i) => reference.verts[3 * reference.faces[Math.floor(i / 3)] + (i % 3)],
          );
          diagnostics.setAttribute('position', new T.BufferAttribute(vertices, 3));
          diagnostics.computeVertexNormals();
        } else {
          diagnostics.setAttribute('position', display.attributes.position);
          diagnostics.setAttribute('normal', display.attributes.normal);
        }
        const rgb = new Float32Array(colors.length * 9),
          c = new T.Color();
        colors.forEach((value, i) => {
          c.setHex(value);
          for (let j = 0; j < 3; j++) c.toArray(rgb, 9 * i + 3 * j);
        });
        diagnostics.setAttribute('color', new T.BufferAttribute(rgb, 3));
      }
      updateSurface();
    },
    section(fraction) {
      section = fraction;
      clip.constant = size[2] * fraction;
      updateSurface();
    },
    pick(x, y) {
      const rect = renderer.domElement.getBoundingClientRect();
      raycaster.setFromCamera(
        { x: ((x - rect.left) / rect.width) * 2 - 1, y: 1 - ((y - rect.top) / rect.height) * 2 },
        camera,
      );
      tree ??= new MeshBVH(topology, { indirect: true });
      return tree.raycastFirst(raycaster.ray, T.DoubleSide);
    },
    pixelsPerMm() {
      return (
        renderer.domElement.clientHeight /
        (2 * camera.position.distanceTo(controls.target) * Math.tan((camera.fov * Math.PI) / 360))
      );
    },
    retouch(indices, colors) {
      const attr = display.getAttribute('color'),
        c = new T.Color();
      for (const i of indices) {
        const index = renderFaces ? renderFaces[i] : i;
        if (index == null || index < 0) continue;
        c.setHex(colors[i]);
        for (const target of duplicates?.get(i) ?? [index])
          for (let j = 0; j < 3; j++) attr.setXYZ(3 * target + j, c.r, c.g, c.b);
      }
      attr.needsUpdate = true;
      render();
    },
    color(colors) {
      const g = display;
      if (colors) {
        const rgb = new Float32Array(colors.length * 9);
        const cache = new Map();
        for (let i = 0; i < colors.length; i++) {
          const c = colors[i];
          if (!cache.has(c)) cache.set(c, new T.Color(c).toArray());
          const v = cache.get(c);
          for (let j = 0; j < 9; j += 3) rgb.set(v, i * 9 + j);
        }
        const attr = g.getAttribute('color');
        if (attr) {
          attr.array.set(rgb);
          attr.needsUpdate = true;
        } else g.setAttribute('color', new T.BufferAttribute(rgb, 3));
      }
      mat.color.set(colors ? 0xffffff : 0xe6e1d8);
      mat.vertexColors = !!colors;
      mat.needsUpdate = true;
      render();
    },
    clear() {
      clearSelection();
      this.endMotion(false);
      releaseGeometry();
      topology = textureParents = sourceFaces = renderFaces = duplicates = null;
      display = mesh.geometry = new T.BufferGeometry();
      marker.visible = ghost.visible = false;
      ghost.geometry.dispose();
      ghost.geometry = new T.BufferGeometry();
    },
    show(data, reset, studioView) {
      clearSelection();
      if (!data.filtered) textureParents = data.textureParents;
      this.endMotion(false);
      ghost.visible = marker.visible = false;
      if (data.poseBounds) poseBounds = data.poseBounds;
      sourceFaces = data.sourceFaces;
      duplicates = renderFaces = null;
      if (sourceFaces) {
        renderFaces = new Int32Array(sourceFaces.reduce((a, b) => Math.max(a, b), 0) + 1).fill(-1);
        duplicates = new Map();
        sourceFaces.forEach((face, i) => {
          if (renderFaces[face] === -1) renderFaces[face] = i;
          else {
            if (!duplicates.has(face)) duplicates.set(face, [renderFaces[face]]);
            duplicates.get(face).push(i);
          }
        });
      }
      releaseGeometry();
      const g = new T.BufferGeometry();
      topology = g;
      g.setAttribute('position', new T.BufferAttribute(data.verts, 3));
      g.setIndex(new T.BufferAttribute(data.faces, 1));
      // Share the printed triangles. Split the render copy for face colours and flat normals.
      display = mesh.geometry = g.toNonIndexed();
      mesh.geometry.computeVertexNormals();
      // Track the object through reprocessing while retaining a user's pan.
      display.computeBoundingBox();
      const nextCentre = display.boundingBox.getCenter(new T.Vector3());
      const delta = nextCentre.clone().sub(centre);
      centre.copy(nextCentre);
      if (studioView && data.poseBounds) {
        const { intoPrint } = studioMapping(studioView.source, data.poseBounds);
        controls.target.copy(intoPrint(studioView.target));
        camera.position.copy(intoPrint(studioView.position));
      } else {
        controls.target.add(delta);
        camera.position.add(delta);
      }
      size = data.size;
      const dim = Math.max(...size);
      grid.scale.setScalar(dim * 1.6);
      ground.scale.setScalar(dim * 3);
      key.position.set(-3, -4, 6).multiplyScalar(dim);
      key.shadow.normalBias = dim * 0.00055;
      Object.assign(key.shadow.camera, {
        left: -dim,
        right: dim,
        bottom: -dim,
        top: dim,
        near: dim,
        far: dim * 12,
      });
      key.shadow.camera.updateProjectionMatrix();
      if (reset || !framedDistance) frame();
      else {
        const dir = camera.position.clone().sub(controls.target).normalize();
        extent = measure(camera, dir, display.attributes.position, controls.target);
        framedDistance = fit();
        controls.update();
        render();
      }
    },
    texturePacket() {
      if (!textured) throw Error('Enable original textures first.');
      const { geometry, materials } = textured;
      const wrap = (v) =>
        v === T.ClampToEdgeWrapping ? 'clamp' : v === T.MirroredRepeatWrapping ? 'mirror' : 'wrap';
      const images = [],
        seen = new Map();
      const groups = geometry.groups.map(({ start, count, materialIndex }) => {
        const { map } = materials[materialIndex];
        if (map && !seen.has(map)) {
          seen.set(map, images.length);
          const { width, height, data } = map.image;
          images.push({ width, height, data, u: wrap(map.wrapS), v: wrap(map.wrapT) });
        }
        return { start, count, image: seen.get(map) ?? -1 };
      });
      return { images, groups, uv: geometry.attributes.uv.array, tint: geometry.attributes.color.array };
    },
    obj: () =>
      texturedOBJ({
        geometry: textured?.geometry ?? display,
        materials: textured?.materials ?? [mat],
        topology,
        mono: !mat.vertexColors,
      }),
    async glb() {
      const copy = mesh.clone();
      copy.material = textured
        ? textured.materials.map((m) => m.clone())
        : new T.MeshStandardMaterial({
            color: mat.vertexColors ? 0xffffff : 0xdddddd,
            vertexColors: mat.vertexColors,
            side: T.DoubleSide,
          });
      // Keep exactly the same per-face normals and colours as the preview.
      copy.geometry = (textured?.geometry ?? display).clone();
      if (!mat.vertexColors) copy.geometry.deleteAttribute('color');
      // glTF uses metres and Y-up. STL and 3MF remain Z-up in millimetres.
      copy.rotation.x = -Math.PI / 2;
      copy.scale.setScalar(0.001);
      copy.updateMatrixWorld();
      try {
        return await new GLTFExporter().parseAsync(copy, { binary: true });
      } finally {
        for (const material of [copy.material].flat()) material.dispose();
        copy.geometry.dispose();
      }
    },
  };
}
