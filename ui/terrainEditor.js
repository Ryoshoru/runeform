import * as T from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { contactSelection } from './strokes.js';

// Keep the prepared figure and the pre-union height field separate. Only
// edited heights or face colours change while dragging. The worker performs
// the expensive boolean union, painting and shell checks once on Apply.
export function terrainEditor(
  { scene, camera, controls, canvas, render, directions, wireframe },
  { surface, connected, figure, translation = [0, 0], marks, key },
  saved,
  done,
) {
  const $ = (id) => document.getElementById(id);
  const panel = $('terrainTools3D'),
    modes = $('terrainMode'),
    connect = $('draftConnect'),
    selection = $('contactTool'),
    down = $('downOnly'),
    downAngle = $('downAngle'),
    fillAngle = $('fillAngle'),
    radius = $('hillRadius'),
    height = $('hillHeight');
  let mode = 'raise';
  connect.checked = $('connectFeet').checked;
  const group = new T.Group();
  group.position.set(translation[0], translation[1], 0);
  const { a, b, x, y, lift, influence } = surface;
  function geometry({ verts, faces }) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(verts, 3));
    g.setIndex(new T.BufferAttribute(faces, 1));
    return g;
  }
  const geo = geometry({ verts: surface.verts.slice(), faces: surface.faces.slice() });
  const material = { wireframe, side: T.DoubleSide, flatShading: true };
  const base = new T.Mesh(geo, new T.MeshStandardMaterial({ ...material, color: surface.color }));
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
    const sign = patches.get(i);
    pigment.setHex(sign === 1 ? 0x24ff89 : sign === -1 ? 0xff3048 : figure.colors[i]);
    for (let j = i * 3; j < i * 3 + 3; j++) colors.setXYZ(j, pigment.r, pigment.g, pigment.b);
  }
  function recolor() {
    for (let i = 0; i < figure.faces.length / 3; i++) tint(i);
    colors.needsUpdate = true;
  }
  recolor();
  const pos = geo.attributes.position;
  let original, lastSurface;
  const added = new Float32Array(influence.length);
  let baseTree, bodyTree;
  function stamp([u, v, r, h]) {
    const cx = x + a * u,
      cy = y + b * v;
    for (let i = 0; i < added.length; i++) {
      const dx = original[3 * i] - cx,
        dy = original[3 * i + 1] - cy;
      const f = 1 - (dx * dx + dy * dy) / (r * r);
      if (f <= 0) continue;
      added[i] = Math.max(0, Math.min(6, added[i] + h * f * f));
      pos.setZ(i, original[3 * i + 2] + influence[i] * added[i]);
    }
  }
  function refresh() {
    pos.needsUpdate = true;
    geo.boundingSphere = null;
    if (baseTree) baseTree.refit();
    else baseTree = new MeshBVH(geo, { indirect: true });
  }
  function rebuild() {
    const terrain = connect.checked ? connected : surface;
    original = terrain.verts;
    pos.array.set(original);
    if (!baseTree || original !== lastSurface) {
      lastSurface = original;
      baseTree = null;
      geo.index.array.set(terrain.faces);
      geo.index.needsUpdate = true;
    }
    added.fill(0);
    for (const h of hills) stamp(h);
    refresh();
  }
  rebuild();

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
    $('radiusValue').textContent = radius.value + ' mm';
    $('heightValue').textContent = height.value + ' mm';
    $('downValue').textContent = downAngle.value + '°';
    $('fillValue').textContent = fillAngle.value + '°';
    $('terrainUndo').disabled = !history.length;
    $('terrainClear').disabled = !(painting ? patches.size : hills.length);
    $('terrainCount').textContent = painting
      ? patches.size + ' faces'
      : hills.length === 256
        ? 'Brush limit reached'
        : hills.length + ' / 256 dabs';
  }
  function tool() {
    const orbit = mode === 'orbit';
    const contact = ['enforce', 'block', 'erase'].includes(mode);
    if (!orbit && contact !== painting) {
      painting = contact;
      base.visible = !painting;
      body.material.emissive.setHex(painting ? 0x292929 : 0);
    }
    brush.visible = false;
    brush.material.color.setHex(
      { raise: 0xffe98a, lower: 0x5ddcff, enforce: 0x24ff89, block: 0xff3048 }[mode] ?? 0xffffff,
    );
    height.parentElement.hidden = painting || orbit;
    const fill = selection.value === 'fill';
    radius.parentElement.hidden = orbit || (painting && fill);
    $('contactOptions').hidden = !painting || orbit;
    downAngle.parentElement.hidden = !down.checked;
    fillAngle.parentElement.hidden = !fill;
    for (const button of modes.children) {
      button.classList.toggle('on', button.value === mode);
      button.setAttribute('aria-pressed', String(button.value === mode));
    }
    $('terrainHint').textContent = orbit
      ? 'Drag to orbit. Choose a brush to resume.'
      : painting
        ? (fill ? 'Click a face to fill connected faces within the seed angle. ' : 'Drag to paint. ') +
          'Green requests a rise, red blocks one. Apply rebuilds contacts.'
        : 'Drag over the base. Lower removes added height. Alt-drag or choose Orbit to rotate.';
    info();
    render();
  }
  function remember() {
    history.push({ hills: hills.slice(), patches, painted, connect: connect.checked });
    if (painting) patches = new Map(patches);
    if (history.length > 20) history.shift();
  }
  const ray = new T.Raycaster(),
    up = new T.Vector3(0, 0, 1);
  function move(e) {
    const rect = canvas.getBoundingClientRect();
    ray.setFromCamera(
      {
        x: (2 * (e.clientX - rect.left)) / rect.width - 1,
        y: 1 - (2 * (e.clientY - rect.top)) / rect.height,
      },
      camera,
    );
    ray.ray.origin.sub(group.position);
    if (painting) ray.ray.origin.z -= lift;
    const tree = painting ? (bodyTree ??= new MeshBVH(bodyGeo, { indirect: true })) : baseTree;
    const hit = tree.raycastFirst(ray.ray, T.DoubleSide);
    const p = hit?.point;
    brush.visible =
      !!hit && (painting || (hit.face.normal.z > 0 && Math.abs(p.x - x) <= a && Math.abs(p.y - y) <= b));
    render();
    if (!brush.visible) {
      prev = null;
      return;
    }
    const r = +radius.value;
    brush.position.copy(p);
    if (painting) brush.position.z += lift;
    brush.quaternion.setFromUnitVectors(up, painting ? hit.face.normal : up);
    brush.scale.setScalar(painting && selection.value === 'fill' ? Math.min(r, 1.2) : r);
    if (pointer !== e.pointerId || (started && painting && selection.value === 'fill')) return;
    if (
      prev &&
      (painting ? prev.distanceTo(p) < r * 0.16 : Math.hypot(p.x - prev.x, p.y - prev.y) < r * 0.36)
    )
      return;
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
    } else {
      // Fill gaps between pointer events even on a slow GPU.
      const count = prev ? Math.ceil(Math.hypot(p.x - prev.x, p.y - prev.y) / (r * 0.55)) : 1;
      for (let j = 1; j <= count && hills.length < 256; j++) {
        const point = prev ? prev.clone().lerp(p, j / count) : p;
        const dab = [(point.x - x) / a, (point.y - y) / b, r, +height.value * (mode === 'lower' ? -1 : 1)];
        hills.push(dab);
        stamp(dab);
      }
      refresh();
    }
    prev = p;
    info();
  }
  const controller = new AbortController();
  const on = (el, type, fn) => el.addEventListener(type, fn, { capture: true, signal: controller.signal });
  let pending, frame;
  function flush() {
    cancelAnimationFrame(frame);
    frame = null;
    if (pending) move(pending);
    pending = null;
  }
  on(angles, 'click', (e) => {
    if (!directions[e.target.textContent]) return;
    e.stopImmediatePropagation();
    focus(false, e.target.textContent);
  });
  on(canvas, 'pointerdown', (e) => {
    if (pointer != null) {
      e.stopImmediatePropagation();
      return;
    }
    if (mode === 'orbit' || e.altKey || e.button !== 0 || !e.isPrimary) return;
    e.stopImmediatePropagation();
    flush();
    pointer = e.pointerId;
    canvas.setPointerCapture(pointer);
    started = false;
    move(e);
  });
  on(canvas, 'pointermove', (e) => {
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
    history.push({ hills: hills.slice(), patches, painted, connect: !connect.checked });
    if (history.length > 20) history.shift();
    rebuild();
    info();
    render();
  });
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
      hills = [];
      rebuild();
    }
    info();
    render();
  });
  canvas.terrainDraft = () => ({ hills, marks: [...patches], key, painted, connect: connect.checked });
  function close(apply) {
    delete canvas.terrainDraft;
    controller.abort();
    cancelAnimationFrame(frame);
    panel.hidden = true;
    scene.remove(group);
    for (const item of group.children) {
      item.geometry.dispose();
      item.material.dispose();
    }
    for (const button of angles.querySelectorAll('button:not(.grip)'))
      button.classList.toggle('on', button === current);
    camera.position.copy(position);
    controls.target.copy(target);
    controls.update();
    done(apply ? { marks: [...patches], hills, painted, connect: connect.checked } : null);
  }
  on($('terrainApply'), 'click', () => close(true));
  on($('terrainCancel'), 'click', () => close(false));
  on(window, 'keydown', (e) => {
    if (document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape') close(false);
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') undo();
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  });
  scene.add(group);
  panel.hidden = false;
  modes.firstElementChild.focus({ preventScroll: true });
  tool();
}
