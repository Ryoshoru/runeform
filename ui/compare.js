import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { bounds, arrange, inspect, withoutMarkers } from './geometry.js';
import { create, dialog, action } from './studio.js';
import { movable } from './movable.js';
import { printPalette, paintSlots } from './palette.js';

export function measurements({ verts: v, faces: f, open, bad }) {
  let sum = 0;
  if (!open && !bad)
    for (let i = 0; i < f.length; i += 3) {
      const a = 3 * f[i],
        b = 3 * f[i + 1],
        c = 3 * f[i + 2];
      sum +=
        v[a] * (v[b + 1] * v[c + 2] - v[b + 2] * v[c + 1]) +
        v[a + 1] * (v[b + 2] * v[c] - v[b] * v[c + 2]) +
        v[a + 2] * (v[b] * v[c + 1] - v[b + 1] * v[c]);
    }
  return { size: bounds(v).size, volume: open || bad ? null : Math.abs(sum) / 6000 };
}

// Count surface colour intervals per horizontal layer. This estimates the
// minimum changes within a layer and excludes travel between layers.
export function changes({ verts, faces }, colors, step = 0.2) {
  const { min, size } = bounds(verts);
  const n = Math.max(1, Math.ceil(size[2] / step)),
    layers = new Uint8Array(n),
    ranges = new Map();
  for (let i = 0; i < colors.length; i++) {
    const c = colors[i];
    if (!ranges.has(c)) ranges.set(c, new Int32Array(n + 1));
    const r = ranges.get(c);
    const layer = (k) =>
      Math.min(n - 1, Math.max(0, Math.floor((verts[3 * faces[3 * i + k] + 2] - min[2]) / step)));
    const a = layer(0),
      b = layer(1),
      d = layer(2);
    r[Math.min(a, b, d)]++;
    r[Math.max(a, b, d) + 1]--;
  }
  for (const r of ranges.values()) {
    let sum = 0;
    for (let i = 0; i < n; i++) if ((sum += r[i]) > 0) layers[i]++;
  }
  return layers.reduce((sum, c) => sum + Math.max(0, c - 1), 0);
}
function report(mesh) {
  const { size, volume } = measurements(mesh);
  return (
    size.map((k) => k.toFixed(1)).join(' × ') +
    ' mm · ' +
    (mesh.faces.length / 3).toLocaleString('en-US') +
    ' faces' +
    (volume == null ? ' · Open mesh' : ' · ≈ ' + volume.toFixed(2) + ' cm³')
  );
}
function sourceMesh(m, length, hide) {
  const parts = m.parts
    .map((p) => ({
      ...p,
      xyz: new Float32Array(p.xyz),
      colors: new Uint32Array(p.colors),
      visible: true,
      offset: [0, 0, 0],
      factor: 1,
      angle: 0,
    }))
    .map((p) => (hide ? withoutMarkers(p) : p));
  return inspect(
    arrange(parts, length),
    false,
    parts.flatMap((p) => Array.from(p.colors)),
  );
}
function pair(title) {
  const { box, content, notice, active } = dialog(title);
  box.classList.add('compareBox');
  const top = create('div', null, 'toolRow');
  const stage = create('div', null, 'compareStage'),
    line = create('div', null, 'divider');
  const labels = create('div', null, 'compareLabels'),
    left = create('div'),
    right = create('div');
  labels.append(left, right);
  const range = create('input');
  range.type = 'range';
  range.min = 0;
  range.max = 100;
  range.value = 50;
  range.setAttribute('aria-label', 'Comparison divider');
  const layout = action('', () => {
    side = !side;
    resize();
  });
  top.append(
    layout,
    action('Fit', () => frame()),
  );
  content.append(top, stage, range, labels);
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  const canvas = renderer.domElement;
  stage.append(canvas, line);
  const camera = new T.PerspectiveCamera(36, 1, 0.01, 50000);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, canvas);
  const scene = new T.Scene();
  scene.add(new T.HemisphereLight(0xfffaf2, 0x8992ad, 1.55));
  for (const [x, y, z, p] of [
    [-3, -4, 6, 2.1],
    [4, -2, 2, 1.1],
    [0, 4, 3, 1.7],
  ]) {
    const light = new T.DirectionalLight(0xffffff, p);
    light.position.set(x, y, z);
    scene.add(light);
  }
  const material = new T.MeshStandardMaterial({ flatShading: true, vertexColors: true, side: T.DoubleSide });
  const meshes = [0, 1].map(() => {
    const mesh = new T.Mesh(new T.BufferGeometry(), material);
    scene.add(mesh);
    return mesh;
  });
  const color = new T.Color(),
    centre = new T.Vector3();
  let w,
    h,
    dim = 0,
    side = innerWidth > 700;
  function paint(i, colors) {
    const g = meshes[i].geometry;
    const attr = g.attributes.color;
    for (let j = 0; j < attr.count; j += 3) {
      color.setHex(colors?.[j / 3] ?? 0xdbcdb5);
      for (let k = j; k < j + 3; k++) color.toArray(attr.array, k * 3);
    }
    attr.needsUpdate = true;
  }
  function draw() {
    if (!dim || !active()) return;
    const at = Math.round(w * (side ? 0.5 : +range.value / 100));
    line.style.left = at + 'px';
    renderer.setScissorTest(true);
    for (let i = 0; i < 2; i++) {
      meshes[i].visible = true;
      meshes[1 - i].visible = false;
      const x = i ? at : 0,
        dx = i ? w - at : at;
      if (dx === 0) continue;
      renderer.setViewport(side ? x : 0, 0, side ? dx : w, h);
      renderer.setScissor(x, 0, dx, h);
      renderer.render(scene, camera);
    }
  }
  function frame() {
    if (!dim) return;
    const distance = (dim * 2.15) / Math.min(1, camera.aspect);
    controls.target.copy(centre);
    camera.position.copy(centre).addScaledVector(new T.Vector3(0.36, -1, 0.27).normalize(), distance);
    controls.update();
    draw();
  }
  function resize() {
    w = stage.clientWidth;
    h = stage.clientHeight;
    if (!w || !h) return;
    layout.textContent = side ? 'Show slider' : 'Side by side';
    range.hidden = side;
    renderer.setSize(w, h, false);
    camera.aspect = w / h / (side ? 2 : 1);
    camera.updateProjectionMatrix();
    frame();
  }
  function load(a, b, la, lb) {
    const bounds = new T.Box3();
    [a, b].forEach((m, i) => {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(m.verts, 3));
      g.setIndex(new T.BufferAttribute(m.faces, 1));
      meshes[i].geometry.dispose();
      const geo = (meshes[i].geometry = g.toNonIndexed());
      geo.setAttribute('color', new T.BufferAttribute(new Float32Array(m.faces.length * 3), 3));
      geo.computeBoundingBox();
      bounds.union(geo.boundingBox);
      paint(i, m.colors);
      const label = i ? right : left;
      label.replaceChildren(create('b', i ? lb : la), create('span', report(m)));
    });
    dim = Math.max(...bounds.getSize(new T.Vector3()).toArray());
    bounds.getCenter(centre);
    resize();
  }
  function pick(e) {
    const box = canvas.getBoundingClientRect();
    const u = (e.clientX - box.x) / box.width,
      v = (e.clientY - box.y) / box.height;
    const index = u < (side ? 0.5 : +range.value / 100) ? 0 : 1;
    const ray = new T.Raycaster();
    ray.setFromCamera({ x: (side ? u * 2 - index : u) * 2 - 1, y: 1 - 2 * v }, camera);
    return ray.intersectObject(meshes[index], false)[0]?.faceIndex;
  }
  range.oninput = draw;
  controls.addEventListener('change', draw);
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  box.addEventListener(
    'close',
    () => {
      box.classList.remove('compareBox');
      observer.disconnect();
      controls.dispose();
      meshes.forEach((m) => m.geometry.dispose());
      material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
    { once: true },
  );
  return { top, canvas, notice, content, active, load, paint, draw, pick, box };
}

export function compareModel({
  view,
  original,
  current,
  model,
  options,
  source,
  api,
  length,
  hide,
  parts,
  textures,
  close,
}) {
  const stage = document.getElementById('stage');

  const panel = create('div', null, 'wipe');
  const top = create('div', null, 'wipeControls');
  const handle = create('input', null, 'wipeHandle');
  handle.type = 'range';
  handle.min = 0;
  handle.max = 100;
  handle.value = 50;
  handle.setAttribute('aria-label', 'Original and result divider');
  const line = create('div', '↔', 'wipeLine');
  const left = create('span', null, 'wipeLeft'),
    right = create('span', null, 'wipeRight');
  const info = create('details', null, 'wipeInfo');
  const stats = create('div');
  const notice = create('p');
  const body = create('div');
  body.append(stats, notice);
  info.append(create('summary', 'Details'), body);
  const done = action('Done', close);
  const difference = action('Changes', () => {
    if (scan) return reset();
    notice.textContent = 'Measuring surfaces…';
    difference.classList.add('chosen');
    scan = new Worker(new URL('./work.js', import.meta.url), { type: 'module' });
    const running = scan;
    scan.onmessage = ({ data }) => {
      if (!panel.isConnected || running !== scan) return;
      if (data.error) {
        reset();
        notice.textContent = data.error;
        info.open = true;
        return;
      }
      view.compare({ ...original, colors: data.removed.colors }, { ...current, colors: data.added.colors });
      notice.textContent =
        'Peak before ' +
        data.removed.peak.toFixed(2) +
        ' mm · after ' +
        data.added.peak.toFixed(2) +
        ' mm. Includes bases.';
      legend.hidden = false;
    };
    scan.onerror = () => {
      reset();
      notice.textContent = 'Could not measure changes.';
      info.open = true;
    };
    scan.postMessage({ distances: true, original, current });
  });
  const legend = create('span', 'Teal < 0.1 mm · Amber ≤ 0.5 mm · Red > 0.5 mm', 'wipeLegend');
  const cache = create('select');
  cache.setAttribute('aria-label', 'Compare cache snapshots');
  cache.append(
    new Option('Original vs result', ''),
    ...options.filter((o) => o.value !== source).map((o) => new Option(o.text, o.value)),
  );
  cache.hidden = model.kind === 'player' || options.length < 2;
  cache.title = 'Compare a different cache snapshot';
  if (!cache.hidden) body.prepend(create('span', 'Compare with'), cache);
  body.append(difference);
  top.append(info, done);
  panel.append(left, right, handle, line, top, legend);
  let token = 0,
    scan;
  function labels(a, b, la, lb) {
    left.textContent = la;
    right.textContent = lb;
    stats.replaceChildren(create('p', la + ' · ' + report(a)), create('p', lb + ' · ' + report(b)));
  }
  function reset() {
    scan?.terminate();
    scan = null;
    difference.classList.remove('chosen');
    legend.hidden = true;
    labels(original, current, 'Original', 'Result');
    notice.textContent =
      'Original shares the result’s scale and position. Volume estimates require closed geometry.';
    const sourceParts =
      textures && parts.some((p) => p.visible && p.layers?.length)
        ? parts.map((p) => (p.override == null ? p : { ...p, override: null }))
        : null;
    view.compare(original, null, sourceParts, hide);
  }
  cache.onchange = async () => {
    const version = ++token;
    reset();
    difference.hidden = !!cache.value;
    if (!cache.value) return;
    right.textContent = 'Loading…';
    try {
      const other = await api('model', {
        kind: model.kind,
        id: model.id,
        variant: model.variant,
        source: cache.value,
        compare: 1,
      });
      if (!panel.isConnected || token !== version) return;
      const a = sourceMesh(model, length, hide),
        b = sourceMesh(other, length, hide);
      view.compare(a, b);
      labels(a, b, 'Cache ' + source, 'Cache ' + cache.value);
      notice.textContent = 'Primary model only · original pose in both snapshots. IDs may be reused.';
    } catch (e) {
      if (version !== token) return;
      cache.value = '';
      difference.hidden = false;
      reset();
      notice.textContent = 'Snapshot unavailable. ' + e.message;
      info.open = true;
    }
  };
  handle.oninput = () => {
    panel.style.setProperty('--divide', handle.value + '%');
    // Keep each label beside its half, and fade a side as it disappears.
    left.style.opacity = Math.min(1, +handle.value / 7);
    right.style.opacity = Math.min(1, (100 - handle.value) / 7);
    view.divide(+handle.value / 100);
  };
  function drag(e) {
    const bounds = panel.getBoundingClientRect();
    handle.value = (100 * (e.clientX - bounds.left)) / bounds.width;
    handle.oninput();
  }
  line.onpointerdown = (e) => {
    line.setPointerCapture(e.pointerId);
    handle.focus({ preventScroll: true });
    drag(e);
  };
  line.onpointermove = (e) => {
    if (line.hasPointerCapture(e.pointerId)) drag(e);
  };
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });
  stage.append(panel);
  const releaseBar = movable(top, stage, 'Comparison');
  // Anchor the details popover inside the viewport even after moving
  // the toolbar into the upper half or against the right edge.
  function placeInfo() {
    if (!info.open) return;
    const rect = top.getBoundingClientRect(),
      area = stage.getBoundingClientRect();
    const zoom = rect.width / top.offsetWidth;
    const above = rect.top - area.top,
      below = area.bottom - rect.bottom;
    body.style.bottom = above >= below ? 'calc(100% + 6px)' : 'auto';
    body.style.top = above >= below ? 'auto' : 'calc(100% + 6px)';
    body.style.maxHeight = Math.max(50, Math.max(above, below) / zoom - 12) + 'px';
    body.style.width = Math.min(300, (area.width - 14) / zoom) + 'px';
    body.style.left = Math.min(0, (area.right - rect.left - 6) / zoom - body.offsetWidth) + 'px';
  }
  info.ontoggle = placeInfo;
  const observer = new ResizeObserver(placeInfo);
  observer.observe(stage);
  top.querySelector('.grip').addEventListener('pointerdown', () => (info.open = false));
  top.querySelector('.grip').addEventListener('keydown', () => (info.open = false));
  stage.classList.add('comparing');
  handle.oninput();
  reset();
  handle.focus({ preventScroll: true });
  function dispose() {
    token++;
    scan?.terminate();
    view.compare(null);
    observer.disconnect();
    releaseBar();
    stage.classList.remove('comparing');
    panel.remove();
  }
  dispose.update = (next) => {
    token++;
    original = next.original ?? original;
    ({ current, parts, length, hide, textures } = next);
    const measuring = !!scan;
    if (cache.value) cache.onchange();
    else {
      reset();
      if (measuring) difference.click();
    }
  };
  return dispose;
}

export function comparePalette({ mesh, visible, limit, threshold, locked, apply }) {
  const v = pair('Compare colours');
  const cap = create('select');
  cap.setAttribute('aria-label', 'Candidate palette limit');
  for (let n = 2; n <= 9; n++) cap.append(new Option(n + ' colours', n));
  cap.value = limit;
  const pins = create('div', null, 'toolRow');
  const stats = create('div', null, 'helper');
  const map = (colors) =>
    visible.sourceFaces ? Uint32Array.from(visible.sourceFaces, (i) => colors[i]) : colors;
  const source = map(mesh.colors);
  const chosen = new Set(locked);
  const done = action(
    'Use palette',
    () => {
      v.box.close();
      apply(+cap.value, [...chosen]);
    },
    'tool primary',
  );
  v.top.append(cap, done);
  v.content.append(
    create(
      'p',
      'Tap a face to protect its source colour, then try a smaller palette. Tap a swatch below to release it.',
      'helper',
    ),
    pins,
    stats,
  );
  v.load(
    { ...visible, colors: source },
    { ...visible, colors: source },
    'Source colours',
    'Automatic palette',
  );
  let down;
  v.canvas.addEventListener('pointerdown', (e) => {
    down = e.isPrimary && e.button === 0 ? [e.clientX, e.clientY] : null;
  });
  v.canvas.addEventListener('pointercancel', () => {
    down = null;
  });
  v.canvas.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(down[0] - e.clientX, down[1] - e.clientY) > 5) return;
    const face = v.pick(e);
    if (face == null) return;
    const c = source[face];
    if (chosen.has(c)) chosen.delete(c);
    else if (chosen.size < +cap.value) chosen.add(c);
    else {
      v.notice.textContent = 'Raise the limit or release a protected colour first.';
      return;
    }
    update();
  });
  function update() {
    for (const option of cap.options) option.disabled = +option.value < chosen.size;
    const { palette, slots } = printPalette(mesh, +cap.value, threshold, [...chosen]);
    const colors = map(paintSlots(slots, palette));
    v.paint(1, colors);
    v.draw();
    pins.replaceChildren(create('span', 'Protected · ' + chosen.size, 'helper'));
    for (const c of chosen) {
      const b = action('×', () => {
        chosen.delete(c);
        update();
      });
      b.style.background = '#' + c.toString(16).padStart(6, '0');
      b.classList.add('unpin');
      b.title = 'Release ' + b.style.background;
      pins.append(b);
    }
    stats.textContent =
      new Set(colors).size +
      ' colours · ≈ ' +
      changes(visible, colors).toLocaleString('en-US') +
      ' within-layer changes at 0.2 mm. Surface estimate only.';
    v.notice.textContent =
      'Protection applies to the exact sampled colour. Custom paint, spool matching and slicer choices can override it.';
  }
  cap.onchange = update;
  update();
}
