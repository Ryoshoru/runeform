import { Plane, Raycaster, Vector3, Object3D } from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { createElement, Hand, Move3d, Rotate3d, Scaling, Magnet, Focus, Undo2, Redo2 } from 'lucide';
import { figureView } from './figureView.js';
import { create, action, poseWorkspace, posing } from './studio.js';
import { movable } from './movable.js';
import { extent, visibleGroups, poseParts, shift, transform } from './layout.js';

const transforms = (parts) => parts.map(({ offset, angle, factor }) => [...offset, angle, factor]);
function restore(parts, values) {
  parts.forEach((p, i) => {
    const [x, y, z, angle, factor] = values[i];
    p.offset = [x, y, z];
    p.angle = angle;
    p.factor = factor;
  });
}
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function editScene({ parts, actors, states, options, getClip, query, commit, length }) {
  const draft = parts.map((p) => ({ ...p, offset: p.offset.slice() })),
    groups = visibleGroups(draft);
  if (!groups.length) return;
  const poses = states.slice(),
    tracks = [],
    multi = groups.length > 1;
  const workspace = poseWorkspace({ name: multi ? 'Scene' : groups[0][0].owner });
  const { content, stage, notice, bar, tabs, heading, close } = workspace;
  const selector = create('select');
  selector.setAttribute('aria-label', 'Scene object');
  selector.append(...groups.map((g, i) => new Option(i + 1 + ' · ' + g[0].owner, i)));
  if (multi) bar.append(selector);
  const panelTitle = heading.querySelector('h2');
  // Keep each actor's local pivot fixed through animation, rotation and
  // scaling. Recomputing a bounding-box centre would move the gizmo every
  // time a limb moved, and would cause repeated turns to drift.
  const pivots = groups.map((g) => {
    const p = g[0],
      a = (p.angle * Math.PI) / 180,
      c = Math.cos(a),
      s = Math.sin(a);
    const [x, y, z] = extent(g).pivot.map((v, k) => (v - p.offset[k]) / p.factor);
    return [x * c + y * s, y * c - x * s, z];
  });
  function actorPivot() {
    const [x, y, z] = pivots[index],
      p = group()[0],
      a = (p.angle * Math.PI) / 180,
      c = Math.cos(a),
      s = Math.sin(a);
    return [x * c - y * s, y * c + x * s, z].map((v, k) => p.offset[k] + v * p.factor);
  }
  const history = [transforms(draft)];
  let cursor = 0,
    index = 0,
    current,
    focus,
    version = 0,
    mode = 'drag',
    snap = false;
  const group = () => groups[index];
  const id = () => group()[0].group;
  const choices = new Map();
  if (options.length) choices.set(0, options);
  const bounds = extent(draft),
    floor = bounds.min[2],
    unit = length / Math.max(...bounds.size);
  function storePose() {
    if (!current?.snapshot) return;
    const { state, clip } = current.snapshot();
    const body = actors[id()];
    const previous = poses[id()];
    if (
      previous.sequence === state.sequence &&
      previous.percent === state.percent &&
      equal(previous.edit ?? {}, state.edit ?? {})
    )
      return;
    poseParts(group(), clip ? clip.sample(state.percent, state.edit) : body, body);
    poses[id()] = state;
    tracks[id()] = clip;
  }
  function apply() {
    try {
      storePose();
    } catch (e) {
      notice.textContent = e.message;
      return;
    }
    close();
    if (!equal(poses, states) || !equal(transforms(draft), transforms(parts))) commit(draft, poses, tracks);
  }
  function select(i) {
    index = i;
    selector.value = i;
    const m = actors[id()];
    panelTitle.textContent = multi ? 'Scene · ' + groups.length : m.name;
    const canPose = ['npc', 'player'].includes(m.kind) && m.choices[m.variant] === 'Body';
    for (const b of tabs.children)
      if (b.value !== 'Objects') {
        b.disabled = !canPose;
        b.title = canPose ? 'Edit this character’s pose' : 'Select a character with a body rig';
      }
    return canPose;
  }
  function mount(tab, i = index) {
    if (current) {
      if (
        stage.classList.contains('ikPlaying') ||
        current.dragging?.() ||
        (stage.inert && !content.classList.contains('ikError'))
      )
        return false;
      try {
        storePose();
      } catch (e) {
        notice.textContent = e.message;
        return false;
      }
      content.dispatchEvent(new Event('leave'));
      for (const node of [...content.children]) if (node !== bar) node.remove();
      stage.replaceChildren();
      stage.className = 'ikStage';
      stage.inert = false;
      stage.reportState = stage.cameraTools = undefined;
      content.classList.remove('ikError');
      tabs.inert = false;
      notice.replaceChildren();
    }
    if (!select(i)) tab = 'Objects';
    selector.inert = false;
    content.dataset.tab = tab;
    workspace.sync();
    const token = ++version;
    const active = () => workspace.active() && version === token;
    const context = { group: group(), groups, focus, floor, bounds, multi, saveCamera: (v) => (focus = v) };
    current = { ...workspace, active, context };
    if (tab === 'Objects') objects();
    else {
      const body = actors[id()],
        key = id();
      const loading = create('div', null, 'ikPanel');
      loading.append(create('p', 'Loading poses…', 'helper'));
      content.append(loading);
      async function start() {
        try {
          const list =
            choices.get(key) ??
            (await query('poses', {
              kind: body.kind,
              id: body.id,
              ...(body.rigKey ? { rig: body.rigKey } : {}),
            }));
          if (!active()) return;
          if (!list.length) throw Error('No supported poses for this body.');
          choices.set(key, list);
          loading.remove();
          const source = body.parts.map((p, j) => ({
            ...p,
            visible: group().some((q) => q.index === j && q.visible),
          }));
          posing(body, poses[key], apply, list, getClip, source, current);
        } catch (e) {
          if (!active()) return;
          mount('Objects');
          notice.textContent = e.message;
        }
      }
      start();
    }
    return true;
  }
  workspace.switchTab = (tab) => {
    if ((content.dataset.tab === 'Objects') === (tab === 'Objects')) return true;
    return mount(tab);
  };
  selector.onchange = () => {
    if (content.dataset.tab === 'Objects') current.pick(+selector.value);
    else if (!mount(content.dataset.tab, +selector.value)) selector.value = index;
  };
  mount(!multi && select(0) ? 'Motion' : 'Objects');

  function objects() {
    const viewport = stage.parentElement.viewport;
    const view = figureView(stage, true, focus, viewport.direction());
    const { canvas, camera, orbit, grid, scene } = view;
    view.set(groups);
    stage.classList.add('loaded');

    const initialGrid = grid.visible,
      initialWire = document.getElementById('wire').classList.contains('on');
    let wire = initialWire;
    if (wire) view.wire(true);
    stage.cameraTools = {
      frame: (label) => view.frame(viewport.directions[label]),
      lighting(name) {
        view.lights.set(name);
        view.render();
      },
      wire(flag) {
        wire = flag;
        view.wire(flag);
      },
      grid() {
        grid.visible = !grid.visible;
        view.render();
        return grid.visible;
      },
    };
    stage.reportState = () => ({
      canvas,
      position: camera.position.toArray(),
      target: orbit.target.toArray(),
      tab: 'Objects',
    });
    const panel = create('div', null, 'ikPanel');
    const actions = create('div', null, 'ikActions');
    const modes = create('div', null, 'ikModes toolbar objectModes');
    modes.setAttribute('role', 'toolbar');
    modes.setAttribute('aria-label', 'Object tools');
    stage.append(modes);
    const top = create('div', null, 'ikTop toolRow');
    stage.parentElement.querySelector('#topview').prepend(top);
    const releaseTools = movable(modes, stage, 'Object'),
      releaseHistory = movable(top, stage.parentElement, 'History');
    const events = new AbortController(),
      { signal } = events;
    const target = new Object3D(),
      gizmo = new TransformControls(camera, canvas);
    scene.add(target, gizmo.getHelper());
    gizmo.setSize(0.75);
    gizmo.showXYZE = false;
    let pivot, drag, start, raf;
    const updates = () => {
      if (!raf)
        raf = requestAnimationFrame(() => {
          raf = null;
          view.update(index);
          syncFields();
        });
    };
    function record() {
      const next = transforms(draft);
      if (next.some((row) => row.some((v) => !Number.isFinite(v) || Math.abs(v) > 1e6))) {
        restore(draft, history[cursor]);
        notice.textContent = 'Position is outside the scene limits.';
      } else if (!equal(next, history[cursor])) {
        history.splice(cursor + 1);
        history.push(next);
        if (history.length > 60) history.shift();
        cursor = history.length - 1;
      }
      refresh();
    }
    function travel(step) {
      if (!history[cursor + step] || drag || start) return;
      cursor += step;
      restore(draft, history[cursor]);
      refresh();
    }
    function icon(parent, glyph, label, fn) {
      const b = action('', fn, 'tool icon');
      b.title = label;
      b.setAttribute('aria-label', label);
      b.append(createElement(glyph));
      parent.append(b);
      return b;
    }
    const undo = icon(top, Undo2, 'Undo placement (Ctrl+Z)', () => travel(-1));
    const redo = icon(top, Redo2, 'Redo placement (Ctrl+Y)', () => travel(1));
    const controls = [
      ['drag', Hand, 'Drag on ground (G)'],
      ['translate', Move3d, 'Move on axes (T)'],
      ['rotate', Rotate3d, 'Rotate around Z (R)'],
      ['scale', Scaling, 'Uniform scale (S)'],
    ].map(([value, glyph, title]) => [value, icon(modes, glyph, title, () => change(value))]);
    const magnet = icon(modes, Magnet, 'Snap by 1 mm, 15° or 10% (Shift)', () => {
      snap = !snap;
      change(mode);
    });
    icon(modes, Focus, 'Frame selection (F)', () => view.frame(null, index));
    function change(next) {
      if (drag || start) return;
      mode = next;
      for (const [key, b] of [...controls, ['snap', magnet]]) {
        const on = key === 'snap' ? snap : key === next;
        b.classList.toggle('chosen', on);
        b.setAttribute('aria-pressed', String(on));
      }
      gizmo.detach();
      if (mode !== 'drag') {
        gizmo.setMode(mode);
        gizmo.showX = gizmo.showY = mode !== 'rotate';
        gizmo.showZ = true;
        gizmo.attach(target);
      }
      notice.textContent = {
        drag: 'Drag a figure to move it. Front and Side adjust height. Drag empty space to orbit.',
        translate: 'Drag an arrow for one axis or a square for two. Shift toggles snapping.',
        rotate: 'Drag the ring to turn the selection around its centre. Shift toggles 15° steps.',
        scale: 'Drag any scale handle to resize uniformly. The bottom of the model stays fixed.',
      }[mode];
      refresh();
    }
    const fields = create('div', null, 'placementFields');
    const inputs = ['X', 'Y', 'Z', 'Yaw °', 'Scale %'].map((name, k) => {
      const label = create('label', k < 3 ? name + ' (mm)' : name),
        input = create('input');
      input.type = 'number';
      input.step = k < 3 ? 0.1 : 1;
      input.onchange = () => {
        const n = input.valueAsNumber;
        if (!Number.isFinite(n)) return syncFields();
        const g = group();
        if (k < 3) {
          const delta = [0, 0, 0];
          delta[k] = n / unit + bounds.pivot[k] - pivot[k];
          shift(g, ...delta);
        } else transform(g, pivot, k === 3 ? n - g[0].angle : 0, k === 4 ? n / 100 / g[0].factor : 1);
        record();
      };
      label.append(input);
      fields.append(label);
      return input;
    });
    function syncFields() {
      const origin = actorPivot();
      const values = [
        ...origin.map((v, k) => (v - bounds.pivot[k]) * unit),
        group()[0].angle,
        group()[0].factor * 100,
      ];
      inputs.forEach((e, i) => (e.value = +values[i].toFixed(2)));
    }
    function refresh() {
      pivot = actorPivot();
      target.position.fromArray(pivot);
      target.quaternion.identity();
      target.scale.setScalar(1);
      undo.disabled = cursor === 0;
      redo.disabled = cursor === history.length - 1;
      syncFields();
      view.update(index);
    }
    current.pick = (i) => {
      select(i);
      refresh();
    };
    current.dragging = () => !!(drag || start);
    const tools = create('div', null, 'toolRow');
    tools.append(
      action('Ground', () => {
        shift(group(), 0, 0, floor - extent(group()).min[2]);
        record();
      }),
      action('Frame selected', () => view.frame(null, index)),
    );
    const batch = create('div', null, 'toolRow');
    batch.append(
      action('Line up', () => {
        let x = bounds.min[0];
        for (const g of groups) {
          const { min, size } = extent(g);
          shift(g, x - min[0], bounds.pivot[1] - min[1] - size[1] / 2, floor - min[2]);
          x += size[0] * 1.12;
        }
        record();
        view.frame();
      }),
      action('Ground all', () => {
        for (const g of groups) shift(g, 0, 0, floor - extent(g).min[2]);
        record();
      }),
    );
    panel.append(
      create('h3', 'Position · mm'),
      fields,
      tools,
      create(
        'p',
        'Measurements use the scene size when you opened the studio. Applying fits the whole scene to your target size.',
        'helper',
      ),
    );
    if (multi) panel.append(create('h3', 'All models'), batch);
    actions.append(
      action('Fit view', () => view.frame()),
      action('Apply scene', apply, 'tool primary'),
    );
    content.append(panel, notice, actions);
    const ray = new Raycaster(),
      plane = new Plane(),
      point = new Vector3();
    function aim(e) {
      ray.setFromCamera(pointer(e), camera);
    }
    let shiftKey = false;
    const snapped = (value, step) => (snap !== shiftKey ? Math.round(value / step) * step : value);
    // Recompute each change from the gesture origin. Incremental rounding
    // would otherwise swallow small movements when snapping is enabled.
    gizmo.addEventListener('mouseDown', () => {
      start = transforms(group());
      orbit.enabled = false;
    });
    gizmo.addEventListener('objectChange', () => {
      if (!start) return;
      restore(group(), start);
      if (mode === 'translate') {
        const d = target.position.toArray().map((v, i) => snapped(v - pivot[i], 1 / unit));
        shift(group(), ...d);
      } else if (mode === 'rotate') {
        const q = target.quaternion;
        transform(group(), pivot, snapped((360 * Math.atan2(q.z, q.w)) / Math.PI, 15), 1);
      } else {
        const s = target.scale.toArray().sort((a, b) => Math.abs(b - 1) - Math.abs(a - 1))[0];
        transform(group(), pivot, 0, Math.max(0.01, snapped(s, 0.1)));
      }
      updates();
    });
    gizmo.addEventListener('mouseUp', () => {
      start = null;
      orbit.enabled = true;
      record();
    });
    // Hover highlights only need a render. Avoid recalculating the
    // selected bounds and overwriting a field while it is being typed.
    gizmo.addEventListener('change', () => {
      if (!start && !drag) view.render();
    });
    const listen = (name, fn) => canvas.addEventListener(name, fn, { capture: true, signal });
    listen('pointerdown', (e) => {
      if (drag || start || e.button !== 0 || !e.isPrimary) return;
      stage.focus({ preventScroll: true });
      aim(e);
      if (mode !== 'drag') {
        gizmo.pointerHover({ button: 0, ...pointer(e) });
        if (gizmo.axis) return;
      }
      const hit = ray.intersectObjects(view.root.children, false)[0];
      if (!hit) return;
      current.pick(hit.object.userData.index);
      if (mode !== 'drag') return;
      const normal = camera.getWorldDirection(new Vector3());
      if (Math.abs(normal.z) > 0.15) normal.set(0, 0, 1);
      plane.setFromNormalAndCoplanarPoint(normal, hit.point);
      drag = { id: e.pointerId, at: hit.point.clone(), before: transforms(group()) };
      orbit.enabled = false;
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = 'grabbing';
    });
    function pointer(e) {
      const r = canvas.getBoundingClientRect();
      return { x: (2 * (e.clientX - r.left)) / r.width - 1, y: 1 - (2 * (e.clientY - r.top)) / r.height };
    }
    listen('dblclick', (e) => {
      aim(e);
      const hit = ray.intersectObjects(view.root.children, false)[0];
      if (hit) {
        current.pick(hit.object.userData.index);
        view.frame(null, index);
      } else view.frame();
    });
    listen('pointermove', (e) => {
      shiftKey = e.shiftKey;
      if (!drag || drag.id !== e.pointerId) return;
      aim(e);
      if (!ray.ray.intersectPlane(plane, point)) return;
      const d = point
        .sub(drag.at)
        .toArray()
        .map((v) => snapped(v, 1 / unit));
      restore(group(), drag.before);
      shift(group(), ...d);
      target.position.fromArray(pivot).add(new Vector3(...d));
      updates();
    });
    function release(e) {
      if (start && e.type !== 'pointerup') {
        gizmo.pointerUp({ button: 0 });
      }
      if (!drag || drag.id !== e.pointerId) return;
      if (e.type === 'pointercancel') restore(group(), drag.before);
      drag = null;
      orbit.enabled = true;
      canvas.style.cursor = '';
      record();
    }
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) listen(name, release);
    workspace.box.addEventListener(
      'keydown',
      (e) => {
        if (e.target.matches('input,select') || drag || start || e.altKey) return;
        const k = e.key.toLowerCase();
        if (e.metaKey || e.ctrlKey) {
          if (['z', 'y'].includes(k)) {
            e.preventDefault();
            travel(e.shiftKey || k === 'y' ? 1 : -1);
          }
          return;
        }
        if (k === 'f') view.frame(null, index);
        const next = { g: 'drag', t: 'translate', r: 'rotate', s: 'scale' }[k];
        if (next) change(next);
      },
      { signal },
    );
    content.addEventListener(
      'leave',
      () => {
        events.abort();
        canvas.style.cursor = '';
        focus = {
          position: camera.position.clone(),
          target: orbit.target.clone(),
          offset: camera.view?.enabled ? camera.view.offsetX : 0,
        };
        if (grid.visible !== initialGrid) viewport.grid();
        if (wire !== initialWire) viewport.wire(wire);
        releaseTools();
        releaseHistory();
        top.remove();
        gizmo.dispose();
        cancelAnimationFrame(raf);
        view.dispose();
      },
      { once: true },
    );
    grid.position.fromArray(bounds.pivot);
    grid.scale.setScalar(Math.hypot(...bounds.size) * 3);
    change(mode);
  }
}
