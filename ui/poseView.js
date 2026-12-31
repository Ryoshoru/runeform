import { partMatrix, orientation } from './layout.js';
import { textureGeometry } from './textures.js';
import { movingBody } from './motionPreview.js';
import { hiddenLines } from './wireframe.js';
import { sceneLights } from './lighting.js';
import { movable } from './movable.js';
import { measure, fitDistance, floorGrid, studioDepth } from './framing.js';
import { createElement, Hand, Move3d, Rotate3d, Undo2, Redo2 } from 'lucide';
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { skeleton } from '../src/kinematics.js';
import { poseSkin } from './poseSkin.js';

const vector = () => new T.Vector3();
const name = (n) => n.label || 'Joint ' + n.id;
const reflect = (q) => new T.Quaternion(q.x, -q.y, -q.z, q.w);
const mirror = (v) => new T.Vector3(-v.x, v.y, v.z);
const radians = Math.PI / 180;

// Keep one WebGL context warm for repeated visits. Controls and model
// geometry belong to a single session and are always released on close.
let cachedRenderer, retire;
export function studioRenderer() {
  clearTimeout(retire);
  if (!cachedRenderer || cachedRenderer.getContext().isContextLost()) {
    cachedRenderer?.dispose();
    cachedRenderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  }
  const ratio = Math.min(2, devicePixelRatio);
  if (cachedRenderer.getPixelRatio() !== ratio) cachedRenderer.setPixelRatio(ratio);
  return cachedRenderer;
}
export function releaseRenderer(renderer) {
  // A retained canvas must not keep the detached controls and rig alive.
  renderer.domElement.remove();
  renderer.renderLists.dispose();
  retire = setTimeout(() => {
    renderer.dispose();
    renderer.forceContextLoss();
    cachedRenderer = null;
  }, 60000);
}

export function poseView(host, panel, box, create, action, changed, context) {
  const renderer = studioRenderer();
  const canvas = renderer.domElement;
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(36, 1, 0.1, 1e6);
  // Keep the horizon in world space while solving in local rig space.
  const { group: actor, groups, appearance } = context;
  const anchor = actor.find((p) => p.slot === 'Body' || p.slot === 'Torso') ?? actor[0];
  const localToWorld = partMatrix(anchor),
    worldToLocal = localToWorld.clone().invert();
  camera.up.set(0, 0, 1).transformDirection(worldToLocal);
  const orbit = new OrbitControls(camera, canvas);
  const gizmo = new TransformControls(camera, canvas);
  const target = new T.Object3D();
  scene.add(target, gizmo.getHelper());
  gizmo.setSize(0.75);
  const mat = new T.MeshStandardMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.82,
    flatShading: true,
  });
  const mesh = new T.Mesh(new T.BufferGeometry(), mat);
  mesh.frustumCulled = false;
  scene.add(mesh);
  // Highlight new intersections without overwriting UV tints or multiplying
  // warning red by a dark diffuse texture.
  const overlaps = new T.Mesh(
    new T.BufferGeometry(),
    new T.MeshBasicMaterial({
      color: 0xff334b,
      side: T.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      depthWrite: false,
      transparent: true,
    }),
  );
  overlaps.renderOrder = 2;
  overlaps.visible = overlaps.frustumCulled = false;
  scene.add(overlaps);
  // Per-part offsets are applied after skinning, exactly as they are in
  // the print worker. Most parts share the actor transform and skip this.
  const relative = new Map();
  for (const p of actor) {
    if (
      p.angle === anchor.angle &&
      p.pitch === anchor.pitch &&
      p.roll === anchor.roll &&
      p.factor === anchor.factor &&
      p.offset.every((v, k) => v === anchor.offset[k])
    )
      continue;
    const matrix = partMatrix(p);
    relative.set(p.index, matrix.premultiply(worldToLocal));
  }
  function positionParts() {
    const point = vector();
    for (const [index, matrix] of relative) {
      const { output } = parts[index];
      for (let j = 0; j < output.length; j += 3)
        point.fromArray(output, j).applyMatrix4(matrix).toArray(output, j);
    }
  }
  const neighbours = groups.filter((g) => g !== actor).flat();
  const background = neighbours.length
    ? movingBody(
        neighbours.map(appearance.part),
        1,
        appearance.hideMarkers,
        false,
        appearance.textures,
        false,
      )
    : null;
  if (background) {
    background.mesh.matrixAutoUpdate = false;
    background.mesh.matrix.copy(worldToLocal);
    scene.add(background.mesh);
  }
  const { set } = sceneLights(scene, document.getElementById('lightPreset').value);
  const grid = floorGrid();
  scene.add(grid);
  const lines = create('canvas', null, 'ikLines'),
    handles = create('div', null, 'ikHandles');
  const top = create('div', null, 'ikTop toolRow');
  top.setAttribute('role', 'toolbar');
  top.setAttribute('aria-label', 'Pose history');
  const status = create('div', null, 'ikStatus');
  const hint = create('div', null, 'ikHint');
  const goal = create('div', null, 'ikGoal');
  goal.hidden = true;
  host.append(canvas, lines, handles, goal);
  // History and the shared viewport controls participate in the same flex
  // row. No assumed toolbar widths, even with zoom or a different theme.
  const stage = host.parentElement;
  stage.querySelector('#topview').prepend(status, top);
  stage.querySelector('#bottomview').prepend(hint);
  const chain = lines.getContext('2d');
  const select = create('select');
  select.setAttribute('aria-label', 'Joint');
  const row = () => create('div', null, 'toolRow');
  const modes = row(),
    history = row(),
    opts = row(),
    tools = row();
  const explain = create('p', null, 'helper'),
    report = create('p', null, 'helper');
  const button = (label, fn) => action(label, fn, 'tool');
  function toggle(label, checked, fn) {
    const el = create('label', null, 'toggle'),
      c = create('input');
    c.type = 'checkbox';
    c.checked = checked;
    c.onchange = fn;
    el.append(c, document.createTextNode(label));
    opts.append(el);
    return c;
  }
  const symmetry = toggle('Mirror', false, refresh);
  const limits = toggle('Bend limits', true);
  const all = toggle('All joints', false, refresh);
  const show = toggle('Handles', true, refresh);
  const pin = button('Pin joint', () => togglePin([chosen]));
  const feet = button('Pin feet', () => togglePin(footNodes()));
  const plant = button('Plant feet', () => {
    const legs = footNodes();
    rig.plant(
      legs,
      legs.map((n) => n.gap),
      limits.checked,
    );
    commit('plant feet');
  });
  const undo = button('Undo'),
    redo = button('Redo');
  const reset = button('Reset edits', () => {
    rig.load();
    commit('reset pose edits');
  });
  const bend = create('input');
  bend.type = 'range';
  bend.min = -180;
  bend.max = 180;
  bend.value = 0;
  const pole = create('label', 'Bend direction', 'ikBend');
  pole.append(bend);
  const checks = button('Check overlaps', () => {
    automatic = !automatic;
    checks.classList.toggle('chosen', automatic);
    scan();
  });
  checks.title = 'Highlight newly intersecting triangles after each edit';
  const move = button('Drag', () => setMode('move')),
    axes = button('Axes', () => setMode('translate')),
    rotate = button('Rotate', () => setMode('rotate'));
  function icon(b, symbol, title) {
    b.title = title;
    b.setAttribute('aria-label', b.textContent);
    b.replaceChildren(createElement(symbol));
    b.classList.add('icon');
  }
  icon(move, Hand, 'Drag in view plane (G)');
  icon(axes, Move3d, 'Move along an axis (T)');
  icon(rotate, Rotate3d, 'Rotate (R)');
  icon(undo, Undo2, 'Undo (Ctrl+Z)');
  icon(redo, Redo2, 'Redo (Ctrl+Y)');
  context.history.bind(undo, redo);
  modes.className = 'ikModes toolbar';
  modes.setAttribute('role', 'toolbar');
  modes.setAttribute('aria-label', 'Pose tools');
  modes.append(move, axes, rotate);
  host.append(modes);
  const releaseModes = movable(modes, host, 'Pose');
  const releaseHistory = movable(top, stage, 'History');
  tools.append(pin, feet, plant);
  history.append(undo, redo, reset);
  top.append(history);
  const viewport = host.parentElement.viewport;
  const enabled = (id) => document.getElementById(id).classList.contains('on');
  const initialGrid = enabled('grid'),
    initialWire = enabled('wire');
  grid.visible = initialGrid;
  mat.wireframe = initialWire;
  const wireBackground = (flag) => {
    if (background) for (const material of [background.mesh.material].flat()) material.wireframe = flag;
  };
  wireBackground(initialWire);
  host.cameraTools = {
    lighting(name) {
      set(name);
      render();
    },
    frame: (label) =>
      frame(vector().fromArray(viewport.directions[label]).transformDirection(worldToLocal).toArray()),
    grid() {
      grid.visible = !grid.visible;
      render();
      return grid.visible;
    },
    wire(flag) {
      mat.wireframe = flag;
      wireBackground(flag);
      render();
    },
  };
  all.parentElement.title =
    'Show every joint, including small pivots. The default shows named handles or a spaced selection on unnamed rigs.';
  const control = create('section', null, 'ikControls');
  select.setAttribute('aria-label', 'Selected joint');
  const group = create('div', null, 'jointSetup');
  group.append(select, explain, pole, tools);
  const options = create('div', null, 'jointOptions');
  options.append(opts, checks);
  control.append(create('h3', 'Joint controls'), group, options, report);
  panel.append(control);
  let sampleFrame,
    rig,
    chosen,
    parts,
    positions,
    surface,
    main,
    center,
    size,
    floor,
    drag,
    preferred = 'move',
    mode = 'move',
    checking,
    automatic = false,
    timer,
    disposed = false;
  function footNodes() {
    return rig.nodes.filter((n) => / (foot|paw)$/.test(n.label ?? '') && n.movable);
  }
  let extent, distance, width, height, pendingRender;
  function fit() {
    return fitDistance(camera, host, size * 0.6, extent);
  }
  function frame(
    dir = vector()
      .fromArray(viewport.directions[document.querySelector('#angles .on').textContent])
      .transformDirection(worldToLocal)
      .toArray(),
    zoom = 1,
  ) {
    if (!rig) return;
    camera.clearViewOffset();
    extent = measure(camera, vector().fromArray(dir).normalize(), mesh.geometry.attributes.position, center);
    distance = fit();
    const dist = distance * zoom;
    camera.updateProjectionMatrix();
    orbit.target.copy(center);
    camera.position.copy(center).addScaledVector(vector().fromArray(dir).normalize(), dist);
    orbit.update();
    render();
  }
  function project(p) {
    const v = p.clone().project(camera);
    return [((v.x + 1) * width) / 2, ((1 - v.y) * height) / 2, v.z];
  }
  // Orbit, gizmo, mesh and selection can all change in the same frame.
  // Project the handles only once, without re-reading layout after each dot.
  function render() {
    if (!rig || !chosen || disposed || pendingRender) return;
    pendingRender = requestAnimationFrame(drawScene);
  }
  const wirePass = hiddenLines();
  function drawScene() {
    pendingRender = null;
    if (!rig || !chosen || disposed) return;
    studioDepth(camera, orbit.target, Math.max(grid.scale.x, size));
    if (mat.wireframe) wirePass.draw(renderer, scene, camera, mesh);
    else renderer.render(scene, camera);
    if (host.classList.contains('ikPlaying')) return;
    chain.clearRect(0, 0, width, height);
    const active = new Set([chosen, chosen.up, chosen.two ? chosen.up?.up : null]);
    // Keep the real path through helper bones without adding their
    // handles. Stop at each actual root, including multi-root legacy rigs.
    const edges = new Set();
    for (const n of rig.nodes) {
      if (show.checked && (main.has(n) || all.checked || n.pin || n === chosen)) {
        for (let child = n; child?.up && !edges.has(child); child = child.up) edges.add(child);
      }
    }
    for (const n of rig.nodes) {
      const visible = show.checked && (main.has(n) || all.checked || n.pin || n === chosen);
      const dot = n.dot;
      if (!visible && !edges.has(n)) {
        if (!dot.hidden) dot.hidden = true;
        continue;
      }
      const [x, y, z] = project(n.pos);
      const hidden = !visible || Math.abs(z) > 1;
      if (dot.hidden !== hidden) dot.hidden = hidden;
      if (!dot.hidden) {
        const transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%,-50%)';
        if (n.transform !== transform) dot.style.transform = n.transform = transform;
        const classes =
          'ikDot' +
          (n === chosen ? ' selected' : '') +
          (n.pin ? ' pinned' : '') +
          (n === chosen.twin && symmetry.checked ? ' twin' : '');
        if (dot.className !== classes) dot.className = classes;
      }
      if (!edges.has(n)) continue;
      const [a, b] = project(n.up.pos);
      const lit = active.has(n) && active.has(n.up);
      chain.strokeStyle = lit ? '#ffbf68' : all.checked ? '#93ebda60' : '#a0e9db85';
      chain.lineWidth = lit ? 2.5 : 1.4;
      chain.beginPath();
      chain.moveTo(x, y);
      chain.lineTo(a, b);
      chain.stroke();
    }
  }
  function resize() {
    const w = host.clientWidth,
      h = host.clientHeight;
    if (!w || !h || (width === w && height === h)) return;
    width = w;
    height = h;
    const current = renderer.getSize(new T.Vector2());
    if (current.x !== w || current.y !== h) renderer.setSize(w, h, false);
    lines.width = w * 2;
    lines.height = h * 2;
    chain.scale(2, 2);
    const aspect = w / h;
    camera.aspect = aspect;
    if (rig && chosen && distance) {
      camera.clearViewOffset();
      const next = fit();
      const ratio = next / distance;
      distance = next;
      camera.position.sub(orbit.target).multiplyScalar(ratio).add(orbit.target);
    }
    camera.updateProjectionMatrix();
    render();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  orbit.addEventListener('change', render);
  gizmo.addEventListener('change', render);
  function refresh() {
    if (!rig) return;
    select.value = chosen.id;
    limits.parentElement.hidden = !rig.nodes.some((n) => / (hand|foot)$/.test(n.label ?? ''));
    symmetry.parentElement.hidden = !rig.nodes.some((n) => n.twin);
    pin.disabled = !chosen.movable;
    pin.textContent = chosen.pin ? 'Unpin joint' : 'Pin joint';
    const legs = footNodes();
    feet.hidden = !legs.length;
    feet.textContent = legs.every((n) => n.pin) ? 'Unpin feet' : 'Pin feet';
    symmetry.disabled = !chosen.twin;
    symmetry.parentElement.title = chosen.twin
      ? 'Mirror changes to ' + name(chosen.twin)
      : 'No matching joint on the other side';
    move.disabled = axes.disabled = !chosen.movable || !!chosen.pin;
    mode = move.disabled ? 'rotate' : preferred;
    for (const [b, key] of [
      [move, 'move'],
      [axes, 'translate'],
      [rotate, 'rotate'],
    ]) {
      b.classList.toggle('chosen', mode === key);
      b.setAttribute('aria-pressed', String(mode === key));
    }
    pole.hidden = !chosen.two || !!chosen.pin;
    explain.textContent = chosen.pin
      ? 'Pinned in place. Unpin to move.'
      : !chosen.movable
        ? 'Rotate this pivot using the coloured rings.'
        : mode === 'rotate'
          ? 'Drag the dot freely or use a coloured rotation ring.'
          : mode === 'translate'
            ? 'Drag an arrow to move along one axis.'
            : 'Drag a dot to move the limb. Orbit to change the drag plane.';
    explain.title = '';
    if (!chosen.pin && !chosen.translate) {
      const pivot = mode === 'rotate' ? chosen : chosen.two ? chosen.up.up : chosen.up;
      const path = chosen === pivot ? [pivot] : chosen.two ? [pivot, chosen.up, chosen] : [pivot, chosen];
      explain.title =
        'Pivot chain ' + path.map((n) => '#' + n.id).join(' → ') + '. Children follow the pivot.';
    }
    hint.textContent = 'Orbit on empty space  ·  Scroll to zoom  ·  Right-drag to pan';
    status.textContent =
      name(chosen) +
      (chosen.pin
        ? '  ·  Pinned'
        : mode === 'rotate'
          ? '  ·  Rotation'
          : mode === 'translate'
            ? '  ·  Axis move'
            : chosen.translate
              ? '  ·  Move body'
              : chosen.two
                ? '  ·  Two-bone IK'
                : '  ·  Pivot');
    status.title = status.textContent;
    gizmo.detach();
    if (mode !== 'move') {
      target.position.copy(chosen.pos);
      target.quaternion.copy(chosen.world);
      gizmo.setMode(mode);
      gizmo.setSpace(mode === 'rotate' ? 'local' : 'world');
      gizmo.attach(target);
    }
    render();
  }
  function setMode(next) {
    preferred = next;
    refresh();
  }
  function choose(n) {
    chosen = n;

    refresh();
  }
  select.onchange = () => choose(rig.index.get(+select.value));
  const warning = (text) => context.group[0].owner + ' · ' + text;
  let warningsText = '';
  function update() {
    skin.update();
    const loose = rig.nodes.filter((n) => n.pin && n.pos.distanceTo(n.pin) > size * 0.002);
    const warnings = [];
    if (loose.length) warnings.push('Out of reach · ' + loose.map(name).join(', '));
    let low = Infinity;
    for (let i = 2; i < positions.length; i += 3) low = Math.min(low, positions[i]);

    let raised = false;
    for (const n of footNodes()) {
      const gap = n.sole.length
        ? n.sole.reduce((z, i) => Math.min(z, positions[i]), Infinity) - low
        : n.pos.z - n.start.z + floor - low;
      n.gap = gap;
      if (gap > size * 0.01) {
        raised = true;
        warnings.push(name(n) + ' raised');
      }
    }
    plant.hidden = !raised || !footNodes().every((n) => n.two && n.sole.length);
    report.textContent = warningsText = warnings.length ? warning(warnings.join(' · ')) : '';
    render();
  }
  function scan() {
    clearTimeout(timer);
    checking?.terminate();
    checking = null;
    overlaps.visible = false;
    render();
    if (!automatic) {
      report.textContent = warningsText;
      return;
    }
    if (positions.length > 9 * 80000) {
      report.textContent = 'Overlap scan limited to 80,000 triangles.';
      return;
    }
    timer = setTimeout(() => {
      checking = new Worker(new URL('./work.js', import.meta.url), { type: 'module' });
      checking.onerror = () => {
        checking?.terminate();
        checking = null;
        report.textContent = 'Overlap scan unavailable.';
      };
      checking.onmessage = ({ data }) => {
        checking?.terminate();
        checking = null;
        if (!data.hits) {
          report.textContent = 'Overlap scan incomplete.';
          return;
        }
        const visible = mesh.geometry.index.array;
        const hits = overlaps.geometry.index;
        let count = 0;
        for (const t of data.hits) {
          const start = t * 3;
          if (visible[start + 1] !== start + 1) continue;
          hits.array.set([start, start + 1, start + 2], count);
          count += 3;
        }
        hits.needsUpdate = true;
        overlaps.geometry.setDrawRange(0, count);
        overlaps.visible = count > 0;
        report.textContent +=
          (report.textContent ? ' · ' : '') +
          (count ? warning(count / 3 + ' faces in new crossings (red)') : 'No new crossings detected');
        render();
      };
      checking.postMessage({ poseScan: true, original: parts.map((p) => p.xyz), positions });
    }, 250);
  }
  function commit(label) {
    const state = { ...rig.save(), frame: sampleFrame };
    drag = null;
    bend.value = 0;
    goal.hidden = true;
    orbit.enabled = true;
    rig.load(state);
    changed(
      state.turns.length || state.pins.length || state.shift.some(Boolean)
        ? { ...state, limits: limits.checked }
        : undefined,
      label,
      chosen.id,
    );
    update();
    refresh();
    scan();
  }
  function finishJoint() {
    if (drag) commit((mode === 'rotate' ? 'rotate ' : 'move ') + name(chosen));
  }
  function togglePin(list) {
    const enable = !list.every((n) => n.pin);
    for (const n of list) {
      n.pin = enable ? n.pos.clone() : null;
      n.lock = n.world.clone();
    }

    commit((enable ? 'pin ' : 'unpin ') + (list.length === 1 ? name(list[0]) : 'feet'));
  }
  function start() {
    clearTimeout(timer);
    checking?.terminate();
    checking = null;
    overlaps.visible = false;
    drag = { saved: rig.save(), from: chosen.pos.clone(), rotation: chosen.world.clone() };
    orbit.enabled = false;
  }
  function change(point, rotation, twist = 0) {
    rig.load(drag.saved);
    const twin = symmetry.checked && chosen.twin && !chosen.twin.pin ? chosen.twin : null;
    const other = twin?.pos.clone(),
      otherQ = twin?.world.clone();
    if (rotation) {
      const delta = rotation.clone().multiply(drag.rotation.clone().invert());
      rig.rotate(chosen, rotation, limits.checked);
      if (chosen.pin) chosen.lock = chosen.world.clone();
      if (twin) rig.rotate(twin, otherQ.premultiply(reflect(delta)), limits.checked);
    } else {
      rig.reach(chosen, point, limits.checked, twist);
      if (twin) rig.reach(twin, other.add(mirror(point.clone().sub(drag.from))), limits.checked, -twist);
    }
    rig.pins(limits.checked);
    update();
    if (point && point.distanceTo(chosen.pos) > size * 0.005)
      report.textContent = warning('Target beyond reach. Limb length preserved.');
  }
  bend.oninput = () => {
    if (!drag) start();
    change(drag.from, null, +bend.value * radians);
  };
  bend.onchange = () => commit('bend ' + name(chosen));
  gizmo.addEventListener('mouseDown', start);
  gizmo.addEventListener('objectChange', () => {
    if (drag)
      change(mode === 'translate' ? target.position : null, mode === 'rotate' ? target.quaternion : null);
  });
  gizmo.addEventListener('mouseUp', finishJoint);
  function handle(n) {
    const dot = create('button', null, 'ikDot');
    dot.type = 'button';
    dot.title = name(n);
    dot.setAttribute('aria-label', name(n));
    const ray = new T.Raycaster(),
      plane = new T.Plane();
    const point = (e) => {
      const r = canvas.getBoundingClientRect();
      ray.setFromCamera(
        { x: (2 * (e.clientX - r.left)) / r.width - 1, y: 1 - (2 * (e.clientY - r.top)) / r.height },
        camera,
      );
      return ray.ray.intersectPlane(plane, vector());
    };
    dot.onpointerdown = (e) => {
      if (e.button !== 0 || drag) return;
      if (n !== chosen) choose(n);
      if (mode === 'translate') return;
      if (mode === 'rotate') {
        start();
        drag.pointer = e.pointerId;
        drag.spin = [e.clientX, e.clientY];
        dot.setPointerCapture(e.pointerId);
        return;
      }
      if (!n.movable || n.pin) return;
      plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(vector()), n.pos);
      start();
      drag.offset = n.pos.clone().sub(point(e));
      drag.pointer = e.pointerId;
      dot.setPointerCapture(e.pointerId);
    };
    dot.onpointermove = (e) => {
      if (!drag || drag.pointer !== e.pointerId || n !== chosen) return;
      if (drag.spin) {
        const dx = (e.clientX - drag.spin[0]) * 0.012,
          dy = (e.clientY - drag.spin[1]) * 0.012;
        const turn = new T.Quaternion().setFromEuler(new T.Euler(dy, dx, 0));
        const q = turn
          .premultiply(camera.quaternion)
          .multiply(camera.quaternion.clone().invert())
          .multiply(drag.rotation);
        target.quaternion.copy(q);
        change(null, q);
        return;
      }
      const p = point(e);
      if (!p) return;
      p.add(drag.offset);
      const [x, y] = project(p);
      goal.hidden = false;
      goal.style.left = x + 'px';
      goal.style.top = y + 'px';
      change(p);
    };
    dot.onpointerup = (e) => {
      if (drag?.pointer === e.pointerId) finishJoint();
    };
    dot.onpointercancel = (e) => {
      if (drag?.pointer === e.pointerId) {
        rig.load(drag.saved);
        commit();
      }
    };
    dot.onclick = (e) => {
      if (!e.detail) choose(n);
    };
    n.dot = dot;
    handles.append(dot);
  }
  function key(e) {
    if (
      !rig ||
      drag ||
      host.inert ||
      host.classList.contains('ikPlaying') ||
      e.target.matches('input,select')
    )
      return;
    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      const key = e.key.toLowerCase();
      if (key === 'r') setMode('rotate');
      if (key === 't') setMode('translate');
      if (key === 'g') setMode('move');
      if (key === 'f') frame();
    }
  }
  box.addEventListener('keydown', key);
  let updateMask, skin;
  function load(data, source, saved, joint) {
    drag = null;
    goal.hidden = true;
    orbit.enabled = true;
    const previous = chosen?.id,
      keep = rig && data.controlRig.key === rig.save().key;
    rig = skeleton(data.controlRig, saved);
    limits.checked = saved?.limits !== false;
    if (!rig.nodes.length) throw Error('No editable joints in this pose.');
    const length = data.parts.reduce((sum, p) => sum + p.xyz.length, 0);
    const initialize = positions?.length !== length;
    if (initialize) positions = new Float32Array(length);
    let at = 0;
    parts = data.parts.map((p, i) => {
      const output = positions.subarray(at, at + p.xyz.length);
      output.set(p.xyz);
      at += p.xyz.length;
      return { ...p, output };
    });
    positionParts();
    const feet = footNodes();
    for (const n of feet) n.sole = [];
    let corner = 0;
    for (const part of parts) {
      for (let k = 0; k < part.weights.length; corner += 3) {
        const count = part.weights[k++];
        let owner,
          weight = 0;
        for (let i = 0; i < count; i++) {
          const joint = rig.index.get(part.weights[k++]),
            w = part.weights[k++];
          if (w > weight) {
            weight = w;
            owner = joint;
          }
        }
        while (owner && !owner.sole) owner = owner.up;
        if (owner) owner.sole.push(corner + 2);
      }
    }
    if (initialize) {
      // Keep every corner in rig order. A hidden triangle uses a degenerate
      // index triplet so changing a frame never shifts a UV or material group.
      if (surface) surface.dispose();
      else mesh.geometry.dispose();
      overlaps.geometry.dispose();
      const geometry = new T.BufferGeometry();
      const position = new T.BufferAttribute(positions, 3).setUsage(T.DynamicDrawUsage);
      geometry.setAttribute('position', position);
      const colors = new Float32Array(length);
      const color = new T.Color();
      let offset = 0;
      for (const p of source) {
        for (const rgb of p.colors) {
          color.setHex(rgb);
          for (let k = 0; k < 3; k++, offset += 3) color.toArray(colors, offset);
        }
      }
      geometry.setAttribute('color', new T.BufferAttribute(colors, 3));
      surface =
        appearance.textures && source.some((p) => p.visible && p.layers?.length)
          ? textureGeometry(
              geometry,
              source.map((p) => ({ ...p, visible: true })),
              false,
              0,
            )
          : null;
      mesh.geometry = surface?.geometry ?? geometry;
      mesh.material = surface?.materials ?? mat;
      const indices = new Uint32Array(length / 3);
      const index = new T.BufferAttribute(indices, 1).setUsage(T.DynamicDrawUsage);
      mesh.geometry.setIndex(index);
      overlaps.geometry = new T.BufferGeometry();
      overlaps.geometry.setAttribute('position', position);
      overlaps.geometry.setIndex(
        new T.BufferAttribute(new Uint32Array(length / 3), 1).setUsage(T.DynamicDrawUsage),
      );
      let lastMask;
      updateMask = (frame) => {
        const markers = frame.parts.map((p, i) =>
          appearance.hideMarkers ? (p.markers ?? source[i].markers) : null,
        );
        const key = markers.map((m) => m?.join(',') ?? '').join('/');
        if (key === lastMask) return;
        lastMask = key;
        let start = 0;
        for (const [i, p] of frame.parts.entries()) {
          const skip = new Set(markers[i]);
          for (let f = 0; f < p.xyz.length / 9; f++, start += 3) {
            const show = source[i].visible !== false && !skip.has(f);
            indices[start] = start;
            indices[start + 1] = show ? start + 1 : start;
            indices[start + 2] = show ? start + 2 : start;
          }
        }
        index.needsUpdate = true;
      };
    }
    overlaps.visible = false;
    updateMask(data);
    skin = poseSkin(parts, rig, relative, mesh.geometry.attributes.position);
    mesh.geometry.computeBoundingBox();
    const bounds = mesh.geometry.boundingBox;
    center = bounds.getCenter(vector());
    size = Math.max(...bounds.getSize(vector()).toArray(), 1);
    grid.position.copy(context.gridPosition).applyMatrix4(worldToLocal);
    grid.scale.setScalar(context.gridSize / anchor.factor);
    grid.quaternion
      .copy(orientation(anchor).invert())
      .multiply(new T.Quaternion().setFromAxisAngle(vector().set(1, 0, 0), Math.PI / 2));
    floor = bounds.min.z;
    handles.replaceChildren();
    main = new Set(rig.nodes.filter((n) => n.label));
    if (main.size === rig.nodes.length) all.parentElement.hidden = true;
    else all.parentElement.hidden = false;
    if (!main.size) {
      const rank = rig.nodes.filter((n) => n.movable).sort((a, b) => b.offset.length() - a.offset.length());
      for (const n of rank)
        if (main.size < 18 && [...main].every((m) => m.pos.distanceTo(n.pos) > size * 0.067)) main.add(n);
      if (!main.size) main.add(rig.nodes[0]);
    }
    rig.nodes.forEach(handle);
    const options = [...rig.nodes].sort((a, b) => Number(main.has(b)) - Number(main.has(a)) || a.id - b.id);
    select.replaceChildren(
      ...options.map((n) => new Option(n.label ? n.label + ' · ' + n.id : name(n), n.id)),
    );
    sampleFrame = data.frame;
    chosen = null;
    resize();
    if (previous == null && !context.focus)
      frame(vector().fromArray(viewport.direction()).transformDirection(worldToLocal).toArray());
    host.classList.add('loaded');
    choose(
      rig.index.get(joint) ||
        (keep && rig.index.get(previous)) ||
        options.find((n) => n.label === 'Left hand' || n.label === 'Centre head') ||
        options.find((n) => n.two) ||
        options[0],
    );
    if (saved && saved.frame != null && saved.frame !== data.frame) rig.pins(limits.checked);
    commit();
    if (!keep && context.focus) {
      if (context.focus.offset) camera.setViewOffset(width, height, context.focus.offset, 0, width, height);
      camera.position.copy(context.focus.position).applyMatrix4(worldToLocal);
      orbit.target.copy(context.focus.target).applyMatrix4(worldToLocal);
      studioDepth(camera, orbit.target, size);
      camera.updateProjectionMatrix();
      orbit.update();
      context.focus = null;
    }
  }
  return {
    load,
    dragging: () => !!drag,
    restore(saved, joint) {
      rig.load(saved);
      limits.checked = saved?.limits !== false;
      if (rig.index.has(joint)) chosen = rig.index.get(joint);
      commit();
    },
    reportFrame() {
      cancelAnimationFrame(pendingRender);
      drawScene();
      return {
        canvas: renderer.domElement,
        position: camera.position.toArray(),
        target: orbit.target.toArray(),
        joint: chosen?.id,
        tool: mode,
        mirror: symmetry.checked,
        limits: limits.checked,
        allJoints: all.checked,
        handles: show.checked,
      };
    },
    showFrame(data) {
      if (gizmo.object) gizmo.detach();
      clearTimeout(timer);
      if (checking) {
        checking.terminate();
        checking = null;
      }
      overlaps.visible = false;
      updateMask?.(data);
      for (const [i, p] of data.parts.entries()) parts[i].output.set(p.xyz);
      positionParts();
      skin.reset();
      render();
    },
    dispose() {
      if (rig)
        context.saveCamera({
          position: camera.position.clone().applyMatrix4(localToWorld),
          target: orbit.target.clone().applyMatrix4(localToWorld),
          offset: camera.view?.enabled ? camera.view.offsetX : 0,
        });
      background?.dispose();
      disposed = true;
      cancelAnimationFrame(pendingRender);
      releaseModes();
      releaseHistory();
      top.remove();
      status.remove();
      hint.remove();
      clearTimeout(timer);
      checking?.terminate();
      observer.disconnect();
      box.removeEventListener('keydown', key);
      orbit.dispose();
      gizmo.dispose();
      if (surface) surface.dispose();
      else mesh.geometry.dispose();
      overlaps.geometry.dispose();
      overlaps.material.dispose();
      mat.dispose();
      wirePass.dispose();

      if (grid.visible !== initialGrid) viewport.grid();
      if (mat.wireframe !== initialWire) viewport.wire(mat.wireframe);
      grid.dispose();
      releaseRenderer(renderer);
    },
  };
}
