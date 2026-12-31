import * as T from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { brushShortcuts } from './brushShortcuts.js';
import { cell, keyXY, maxDabs } from './sculpt.js';
import { deformBase, replayFreeform } from './freeform.js';
import { sculptUpdates } from './sculptUpdates.js';
import { positionTool } from './basePositionEditor.js';
import { contactSelection } from './strokes.js';

// Keep the prepared figure separate from the editable base. The worker performs
// the expensive boolean union, painting and shell checks once on Apply.
export function terrainEditor(
  stage,
  { surface, figure, translation = [0, 0], marks, key, mono, multiple, freeform },
  saved,
  worker,
  done,
) {
  const { scene, camera, controls, canvas, render, directions, grid, ground, wireframe } = stage;
  const showGrid = grid.visible,
    showGround = ground.visible;
  const $ = (id) => document.getElementById(id);
  const panel = $('terrainTools3D'),
    modes = $('terrainMode'),
    layers = $('sculptLayer'),
    lock = $('lockBottom'),
    strength = $('brushStrength'),
    connect = $('draftConnect'),
    selection = $('contactTool'),
    down = $('downOnly'),
    downAngle = $('downAngle'),
    fillAngle = $('fillAngle'),
    radius = $('hillRadius'),
    height = $('hillHeight');
  let mode = 'raise',
    free = false,
    strokes = freeform.slice();
  lock.checked = true;
  connect.checked = $('connectFeet').checked;
  const group = new T.Group();
  group.position.set(translation[0], translation[1], (translation[2] ?? surface.lift) - surface.lift);
  const { a, b, x, y, lift, lettering } = surface;
  let moving = true,
    seated,
    influence = surface.influence;
  function geometry({ verts, faces }) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(verts, 3));
    g.setIndex(new T.BufferAttribute(faces, 1));
    return g;
  }
  const geo = geometry({ verts: surface.verts.slice(), faces: surface.faces.slice() });
  const material = { wireframe, side: T.DoubleSide, flatShading: true };
  const base = new T.Mesh(geo, new T.MeshStandardMaterial({ ...material, color: mono ?? surface.color }));
  // Raking light in camera space makes a recess on the underside as
  // legible as a bump on top. Only the freeform base preview uses clay.
  const finish = base.material;
  const clay = new T.ShaderMaterial({
    side: T.DoubleSide,
    vertexShader: `
      varying vec3 view;
      void main() {
        vec4 p = modelViewMatrix * vec4(position,1.);
        view = p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      varying vec3 view;
      void main() {
        vec3 n = normalize(cross(dFdx(view),dFdy(view)));
        float key = max(dot(n,normalize(vec3(-.72,.6,.35))),0.);
        float fill = max(dot(n,normalize(vec3(.8,-.25,.25))),0.);
        gl_FragColor = vec4(vec3(.94,.88,.79) * (.11+.66*key+.18*fill),1.);
        #include <colorspace_fragment>
      }`,
  });
  function shade() {
    const sculpting = free && !moving;
    base.material = sculpting && !wireframe ? clay : finish;
    grid.visible = !sculpting && showGrid;
    ground.visible = !sculpting && showGround;
  }
  const letters =
    lettering &&
    new T.Mesh(
      geometry(lettering),
      new T.MeshStandardMaterial({ ...material, color: mono ?? lettering.color }),
    );
  if (letters) group.add(letters);
  const bodyGeo = geometry(figure).toNonIndexed();
  const colors = new T.BufferAttribute(new Float32Array(figure.faces.length * 3), 3);
  bodyGeo.setAttribute('color', colors);
  const body = new T.Mesh(bodyGeo, new T.MeshStandardMaterial({ ...material, vertexColors: true }));
  base.receiveShadow = body.castShadow = body.receiveShadow = true;
  body.position.z = lift;
  const brush = new T.Mesh(
    new T.RingGeometry(0.91, 1, 56),
    new T.MeshBasicMaterial({ transparent: true, side: T.DoubleSide, depthTest: false, depthWrite: false }),
  );
  brush.renderOrder = 10;
  brush.visible = false;
  group.add(base, body, brush);
  const paint = contactSelection(figure);
  const pigment = new T.Color();
  let patches = new Map(marks),
    hills = saved.slice();
  function tint(i) {
    const sign = !moving && patches.get(i);
    pigment.setHex(sign === 1 ? 0x24ff89 : sign === -1 ? 0xff3048 : (mono ?? figure.colors[i]));
    for (let j = i * 3; j < i * 3 + 3; j++) colors.setXYZ(j, pigment.r, pigment.g, pigment.b);
  }
  function recolor() {
    for (let i = 0; i < figure.faces.length / 3; i++) tint(i);
    colors.needsUpdate = true;
  }
  const pos = geo.attributes.position;
  const edits = sculptUpdates(geo);
  let original, lastSurface;
  const added = new Float32Array(influence.length);
  let baseTree, bodyTree;
  // Bucket original XY positions once. Freeform edits are replayed after
  // heights, so they never move a point between terrain brush buckets.
  let bins;
  function stamp([u, v, r, h], touch) {
    const cx = x + a * u,
      cy = y + b * v;
    for (let col = cell(cx - r); col <= cell(cx + r); col++)
      for (let row = cell(cy - r); row <= cell(cy + r); row++) {
        const indices = bins.get(keyXY(col, row));
        if (!indices) continue;
        for (const i of indices) {
          const dx = original[3 * i] - cx,
            dy = original[3 * i + 1] - cy;
          const f = 1 - (dx * dx + dy * dy) / (r * r);
          if (f <= 0) continue;
          added[i] = Math.max(0, Math.min(6, added[i] + h * f * f));
          touch?.(i);
          pos.setZ(i, original[3 * i + 2] + influence[i] * added[i]);
        }
      }
  }
  function refresh() {
    edits.rebuild();
    if (baseTree) baseTree.refit();
    else baseTree = new MeshBVH(geo, { indirect: true });
  }
  function rebuild() {
    const terrain = moving ? surface : connect.checked ? seated.connected : seated.surface;
    influence = terrain.influence;
    original = terrain.verts;
    pos.array.set(original);
    if (!baseTree || original !== lastSurface) {
      lastSurface = original;
      bins = new Map();
      for (let i = 0; i < added.length; i++) {
        const id = keyXY(cell(original[3 * i]), cell(original[3 * i + 1]));
        if (!bins.has(id)) bins.set(id, []);
        bins.get(id).push(i);
      }
      baseTree = null;
      geo.index.array.set(terrain.faces);
      geo.index.needsUpdate = true;
    }
    added.fill(0);
    for (const h of hills) stamp(h);
    replayFreeform(pos.array, surface, strokes);
    refresh();
  }

  const position = camera.position.clone(),
    target = controls.target.clone();
  const angles = $('angles');
  const current = angles.querySelector('.on');
  function focus(below, view) {
    for (const button of angles.querySelectorAll('button:not(.grip)'))
      button.classList.toggle('on', button.textContent === (view ?? (below ? '' : '3D')));
    const dir = view
      ? new T.Vector3(...directions[view]).normalize()
      : below
        ? new T.Vector3(0, -0.001, -1)
        : new T.Vector3(0.2, -0.68, 1).normalize();
    const distance = (Math.max(a, b) * 4.6) / Math.min(1, camera.aspect);
    controls.target.copy(group.position).add(new T.Vector3(x, y, lift));
    camera.position.copy(controls.target).addScaledVector(dir, distance);
    controls.update();
  }
  // Store references to strokes while editing terrain. Only snapshot
  // face paint when the next operation will change it.
  const history = [];
  let pointer,
    prev,
    started,
    painting = false,
    painted = false;
  function info() {
    $('strengthValue').textContent = strength.value + '%';
    $('radiusValue').textContent = radius.value + ' mm';
    $('heightValue').textContent = height.value + ' mm';
    $('downValue').textContent = downAngle.value + '°';
    $('fillValue').textContent = fillAngle.value + '°';
    $('terrainUndo').disabled = !history.length;
    const count = free ? strokes.length : hills.length;
    $('terrainClear').disabled = !(painting ? patches.size : count);
    $('terrainClear').title = free
      ? 'Clear freeform edits'
      : painting
        ? 'Clear contact paint'
        : 'Clear terrain heights';
    $('terrainCount').textContent = painting
      ? patches.size + ' faces'
      : count === maxDabs
        ? 'Brush limit reached'
        : count + (count === 1 ? ' dab' : ' dabs');
  }
  function tool() {
    shade();
    const orbit = mode === 'orbit';
    const contact = ['enforce', 'block', 'erase'].includes(mode);
    if (!orbit && contact !== painting) {
      painting = contact;
      base.visible = !painting;
      if (letters) letters.visible = base.visible;
      body.material.emissive.setHex(painting ? 0x292929 : 0);
    }
    brush.visible = false;
    brush.material.color.setHex(
      { raise: 0xffe98a, lower: 0x5ddcff, enforce: 0x24ff89, block: 0xff3048 }[mode] ?? 0xffffff,
    );
    height.parentElement.hidden = free || painting || orbit;
    strength.parentElement.hidden = !free || orbit;
    radius.min = free ? '1' : '2';
    if (!free && +radius.value < 2) radius.value = '2';
    for (const button of layers.children) {
      const active = free === (button.value === 'freeform');
      button.classList.toggle('on', active);
      button.setAttribute('aria-pressed', String(active));
    }
    connect.parentElement.hidden = free;
    lock.parentElement.hidden = $('baseBelow').hidden = !free;
    modes.classList.toggle('freeform', free);
    modes.children[0].textContent = free ? 'Pull' : 'Raise';
    modes.children[1].textContent = free ? 'Push' : 'Lower';
    const fill = selection.value === 'fill';
    radius.parentElement.hidden = orbit || (painting && fill);
    $('contactOptions').hidden = !painting || orbit;
    downAngle.parentElement.hidden = !down.checked;
    fillAngle.parentElement.hidden = !fill;
    for (const button of modes.children) {
      button.hidden = free && ['block', 'erase', 'enforce'].includes(button.value);
      button.classList.toggle('on', button.value === mode);
      button.setAttribute('aria-pressed', String(button.value === mode));
    }
    const compact = document.body.classList.contains('compact');
    $('terrainHint').textContent = orbit
      ? 'Drag to orbit. Choose a brush to resume.'
      : painting
        ? (fill ? 'Click a face to fill connected faces within the seed angle. ' : 'Drag to paint. ') +
          'Green requests a rise, red blocks one. Apply rebuilds contacts.'
        : free
          ? (lock.checked ? 'Bottom protected.' : 'Underside editable. Check flatness.') +
            (compact ? '' : ' F radius · Shift+F strength · Ctrl invert')
          : 'Lower removes added height.' + (compact ? '' : ' F radius · Shift+F height');
    info();
    render();
  }
  function remember(before = connect.checked) {
    history.push({ hills: hills.slice(), strokes: strokes.slice(), patches, painted, connect: before });
    if (painting) patches = new Map(patches);
    if (history.length > 20) history.shift();
  }
  const ray = new T.Raycaster(),
    up = new T.Vector3(0, 0, 1);
  function move(e, preview = false) {
    const rect = canvas.getBoundingClientRect();
    ray.setFromCamera(
      {
        x: (2 * (e.clientX - rect.left)) / rect.width - 1,
        y: 1 - (2 * (e.clientY - rect.top)) / rect.height,
      },
      camera,
    );
    ray.ray.origin.sub(group.position);
    if (painting) ray.ray.origin.sub(body.position);
    const tree = painting ? (bodyTree ??= new MeshBVH(bodyGeo, { indirect: true })) : baseTree;
    const hit = tree.raycastFirst(ray.ray, T.DoubleSide);
    const p = hit?.point;
    const underside =
      hit && hit.face.a >= surface.bottom && hit.face.b >= surface.bottom && hit.face.c >= surface.bottom;
    brush.visible =
      !!hit &&
      (painting ||
        (free
          ? !(lock.checked && underside)
          : !underside && hit.face.normal.z > 0 && Math.abs(p.x - x) <= a && Math.abs(p.y - y) <= b));
    if (brush.visible && free) {
      // Do not paint through a foot or a piece of overhanging equipment.
      const local = ray.ray.clone();
      local.origin.sub(body.position);
      bodyTree ??= new MeshBVH(bodyGeo, { indirect: true });
      const front = bodyTree.raycastFirst(local, T.DoubleSide);
      if (front && front.distance < hit.distance) brush.visible = false;
    }
    render();
    if (!brush.visible) {
      prev = null;
      return;
    }
    const r = +radius.value;
    brush.position.copy(p);
    if (painting) brush.position.add(body.position);
    const lower = (mode === 'lower') !== e.ctrlKey;
    if (!painting) brush.material.color.setHex(lower ? 0x5ddcff : 0xffe98a);
    brush.quaternion.setFromUnitVectors(up, painting || free ? hit.face.normal : up);
    brush.scale.setScalar(painting && selection.value === 'fill' ? Math.min(r, 1.2) : r);
    if (preview || pointer !== e.pointerId || (started && painting && selection.value === 'fill')) return;
    // A stroke moves the hit point toward the camera. Count tangential
    // motion only so a slow pass cannot keep stamping the same spot.
    const delta = prev && p.clone().sub(prev);
    const gap = !delta
      ? 0
      : free
        ? delta.projectOnPlane(hit.face.normal).length()
        : painting
          ? delta.length()
          : Math.hypot(delta.x, delta.y);
    if (prev && gap < r * (painting ? 0.16 : free ? 0.28 : 0.36)) return;
    if (!painting && (free ? strokes : hills).length >= maxDabs) return;
    if (!started) {
      remember();
      started = true;
    }
    if (painting) {
      const sign = mode === 'enforce' ? 1 : mode === 'block' ? -1 : 0;
      paint(
        hit.faceIndex,
        p,
        r,
        {
          down: down.checked ? +downAngle.value : null,
          fill: selection.value === 'fill' ? +fillAngle.value : null,
        },
        (i) => {
          if (sign) connect.checked = true;
          if (!sign) patches.delete(i);
          else if (patches.size < 100000 || patches.has(i)) patches.set(i, sign);
          tint(i);
        },
      );
      painted = true;
      colors.needsUpdate = true;
    } else if (free) {
      // Interpolate locally, without drawing a chord through the whole
      // base when the pointer leaves one surface and hits another.
      const steps = prev && prev.distanceTo(p) < 2 * r ? Math.ceil(gap / (0.45 * r)) : 1;
      for (let j = 1; j <= steps && strokes.length < maxDabs; j++) {
        const c = steps === 1 ? p : prev.clone().lerp(p, j / steps);
        const dab = [
          (c.x - x) / a,
          (c.y - y) / b,
          c.z / surface.height,
          ...hit.face.normal.toArray(),
          r,
          ((lower ? -1 : 1) * strength.value) / 100,
          Number(lock.checked),
        ];
        strokes.push(dab);
        deformBase(pos.array, surface, dab, undefined, edits.touch);
      }
      edits.flush(baseTree);
    } else {
      // Fill gaps between pointer events even on a slow GPU.
      const count = prev ? Math.ceil(Math.hypot(p.x - prev.x, p.y - prev.y) / (r * 0.55)) : 1;
      const changed = edits.vertices;
      for (let j = 1; j <= count && hills.length < maxDabs; j++) {
        const point = prev ? prev.clone().lerp(p, j / count) : p;
        const dab = [(point.x - x) / a, (point.y - y) / b, r, +height.value * (lower ? -1 : 1)];
        hills.push(dab);
        stamp(dab, edits.touch);
      }
      if (strokes.length && changed.size) {
        // Warps depend only on each vertex's own position. Restore XY and
        // replay the upper layer for the touched top vertices alone.
        const patch = new Float32Array(changed.size * 3);
        let at = 0;
        for (const i of changed) {
          patch[at++] = original[3 * i];
          patch[at++] = original[3 * i + 1];
          patch[at++] = pos.getZ(i);
        }
        replayFreeform(patch, { ...surface, bottom: changed.size }, strokes);
        at = 0;
        for (const i of changed) pos.setXYZ(i, patch[at++], patch[at++], patch[at++]);
      }
      edits.flush(baseTree);
    }
    prev = p;
    info();
  }
  const controller = new AbortController();
  const on = (el, type, fn, options) =>
    el.addEventListener(type, fn, { capture: true, signal: controller.signal, ...options });
  let pending, frame;
  function flush() {
    cancelAnimationFrame(frame);
    frame = null;
    if (pending) move(pending);
    pending = null;
  }
  brushShortcuts({
    on,
    canvas,
    radius,
    strength: () => (free ? strength : height),
    enabled: () => !moving && pointer == null && mode !== 'orbit',
    preview: (e) => {
      pending = null;
      move(e, true);
    },
    hint: $('terrainHint'),
  });
  on(angles, 'click', (e) => {
    if (!directions[e.target.textContent]) return;
    e.stopImmediatePropagation();
    focus(false, e.target.textContent);
  });
  on(canvas, 'pointerdown', (e) => {
    if (moving) return;
    if (pointer != null) {
      e.stopImmediatePropagation();
      return;
    }
    if (mode === 'orbit' || e.altKey || e.button !== 0 || !e.isPrimary) return;
    if (e.cancelable) e.preventDefault();
    e.stopImmediatePropagation();
    flush();
    pointer = e.pointerId;
    canvas.setPointerCapture(pointer);
    started = false;
    move(e);
  });
  on(canvas, 'pointermove', (e) => {
    if (moving) return;
    if (mode === 'orbit' || e.altKey || !e.isPrimary || (e.buttons && pointer == null)) return;
    if (pointer != null) e.stopImmediatePropagation();
    pending = e;
    frame ??= requestAnimationFrame(flush);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    on(canvas, type, (e) => {
      if (e.pointerId !== pointer) return;
      e.stopImmediatePropagation();
      flush();
      pointer = prev = null;
    });
  on(canvas, 'pointerleave', () => {
    if (pointer == null) {
      pending = null;
      brush.visible = false;
      render();
    }
  });
  on(connect, 'change', () => {
    remember(!connect.checked);
    rebuild();
    info();
    render();
  });
  on(layers, 'click', (e) => {
    if (!e.target.value) return;
    free = e.target.value === 'freeform';
    mode = 'raise';
    pending = null;
    if (painting) rebuild();
    tool();
  });
  on(lock, 'change', tool);
  on($('baseBelow'), 'click', () => focus(true));
  on(strength, 'input', info);
  on(selection, 'change', tool);
  on(down, 'change', tool);
  on(downAngle, 'input', info);
  on(fillAngle, 'input', info);
  on($('underside'), 'click', () => focus(true));
  on($('focusBase'), 'click', () => focus(painting));
  on(modes, 'click', (e) => {
    if (!e.target.value) return;
    mode = e.target.value;
    if (['raise', 'lower'].includes(mode) && painting) rebuild();
    pending = null;
    tool();
  });
  on(radius, 'input', info);
  on(height, 'input', info);
  function undo() {
    if (!history.length) return;
    const old = history.pop();
    hills = old.hills;
    strokes = old.strokes;
    patches = old.patches;
    painted = old.painted;
    connect.checked = old.connect;
    rebuild();
    recolor();
    info();
    render();
  }
  on($('terrainUndo'), 'click', undo);
  on($('terrainClear'), 'click', () => {
    remember();
    if (painting) {
      patches.clear();
      painted = true;
      recolor();
    } else {
      if (free) strokes = [];
      else hills = [];
      rebuild();
    }
    info();
    render();
  });
  const placement = positionTool(stage, { surface, group, body, multiple }, on);
  const moveButton = $('modeMove'),
    sculptButton = $('modeSculpt');
  const fold = $('foldSculpt');
  function foldBrushes(collapsed) {
    $('sculptControls').hidden = moving || collapsed;
    fold.hidden = moving;
    fold.setAttribute('aria-expanded', String(!collapsed));
    fold.title = collapsed ? 'Expand sculpt controls' : 'Collapse sculpt controls';
    fold.setAttribute('aria-label', fold.title);
  }
  on(fold, 'click', () => foldBrushes(!$('sculptControls').hidden));
  let reply;
  function switchMode(move) {
    moving = move;
    pending = pointer = prev = null;
    brush.visible = false;
    painting = false;
    base.visible = true;
    if (letters) letters.visible = true;
    body.material.emissive.setHex(0);
    for (const button of [moveButton, sculptButton]) {
      const active = move === (button === moveButton);
      button.classList.toggle('on', active);
      button.setAttribute('aria-pressed', String(active));
    }
    $('positionTools').hidden = $('moveView').hidden = !moving;
    foldBrushes(false);
    $('terrainCount').hidden = $('focusBase').hidden = moving;
    shade();
    placement.setActive(move);
    panel.scrollTop = 0;
    recolor();
    rebuild();
    if (move) render();
    else tool();
  }
  on(moveButton, 'click', () => {
    if (!moving) switchMode(true);
  });
  on(sculptButton, 'click', () => {
    if (!moving || reply) return;
    const offset = placement.offset;
    if (seated && offset.every((v, i) => seated.offset[i] === v)) return switchMode(false);
    // Refit the foot seats to the current draft. Keep the same scene,
    // camera, brush history and fixed base origin throughout the edit.
    const { port1, port2 } = new MessageChannel();
    reply = port1;
    sculptButton.setAttribute('aria-busy', 'true');
    port1.onmessage = ({ data }) => {
      port1.close();
      reply = null;
      sculptButton.removeAttribute('aria-busy');
      if (data.error) {
        $('positionHint').textContent = data.error;
        return;
      }
      if (offset.some((v, i) => v !== placement.offset[i])) return;
      for (const field of new Set([data.surface, data.connected])) {
        for (let i = 0; i < field.verts.length; i += 3) {
          field.verts[i] += x - field.x;
          field.verts[i + 1] += y - field.y;
        }
      }
      seated = { ...data, offset };
      switchMode(false);
    };
    worker.postMessage({ editTerrain: true, offset, reply: port2 }, [port2]);
  });
  const draft = () => ({
    moving,
    offset: placement.offset,
    hills,
    freeform: strokes,
    marks: [...patches],
    key,
    painted,
    connect: connect.checked,
  });
  canvas.terrainDraft = draft;
  function close(apply) {
    delete canvas.terrainDraft;
    reply?.close();
    sculptButton.removeAttribute('aria-busy');
    placement.dispose();
    controller.abort();
    cancelAnimationFrame(frame);
    panel.hidden = true;
    scene.remove(group);
    base.material = finish;
    clay.dispose();
    grid.visible = showGrid;
    ground.visible = showGround;
    for (const item of group.children) {
      item.geometry.dispose();
      item.material.dispose();
    }
    for (const button of angles.querySelectorAll('button:not(.grip)'))
      button.classList.toggle('on', button === current);
    camera.position.copy(position);
    controls.target.copy(target);
    controls.update();
    done(apply ? draft() : null);
  }
  on($('terrainApply'), 'click', () => close(true));
  on($('terrainCancel'), 'click', () => close(false));
  on(window, 'keydown', (e) => {
    if (document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape') close(false);
    else if (!moving && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') undo();
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  });
  scene.add(group);
  panel.hidden = false;
  switchMode(true);
  moveButton.focus({ preventScroll: true });
}
