import { Plane, Raycaster, Vector3 } from 'three';
import { figureView } from './figureView.js';
import { create, action, poseWorkspace } from './studio.js';
import { bounds } from './geometry.js';

export function arrangeScene(parts, commit) {
  const draft = parts.map((p) => ({ ...p, offset: p.offset.slice() }));
  const groups = [...new Set(draft.filter((p) => p.visible).map((p) => p.group))].map((id) =>
    draft.filter((p) => p.group === id),
  );
  const { content, notice, stage, close } = poseWorkspace({ name: groups.length + ' models' }, true);
  const panel = create('div', null, 'ikPanel');
  const selector = create('select');
  selector.setAttribute('aria-label', 'Scene object');
  selector.append(...groups.map((g, i) => new Option(i + 1 + ' · ' + g[0].owner, i)));
  const view = figureView(stage, true);
  view.set(groups);
  stage.classList.add('loaded');
  const { canvas, camera, orbit, grid } = view;
  const viewport = stage.parentElement.viewport;
  const initialGrid = grid.visible,
    initialWire = document.getElementById('wire').classList.contains('on');
  let wire = initialWire;
  view.wire(wire);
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
  const tools = create('div', null, 'toolRow');
  function extent(group) {
    const poses = [];
    for (const p of group.filter((p) => p.visible)) {
      const c = Math.cos((p.angle * Math.PI) / 180) * p.factor,
        s = Math.sin((p.angle * Math.PI) / 180) * p.factor;
      const v = p.xyz;
      for (let i = 0; i < v.length; i += 3)
        poses.push(
          v[i] * c - v[i + 1] * s + p.offset[0],
          v[i] * s + v[i + 1] * c + p.offset[1],
          v[i + 2] * p.factor + p.offset[2],
        );
    }
    return bounds(poses);
  }
  function shift(g, x, y, z = 0) {
    for (const p of g) {
      p.offset[0] += x;
      p.offset[1] += y;
      p.offset[2] += z;
    }
  }
  const ray = new Raycaster(),
    plane = new Plane(),
    point = new Vector3();
  const events = new AbortController();
  let drag;
  function aim(e) {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(
      { x: (2 * (e.clientX - r.left)) / r.width - 1, y: 1 - (2 * (e.clientY - r.top)) / r.height },
      camera,
    );
  }
  function draw(fit = false) {
    view.update(Number(selector.value));
    if (fit) view.frame();
  }
  const listen = (name, handler) =>
    canvas.addEventListener(name, handler, { capture: true, signal: events.signal });
  listen('pointerdown', (e) => {
    if (drag || e.button !== 0 || !e.isPrimary) return;
    aim(e);
    const hit = ray.intersectObjects(view.root.children, false)[0];
    if (!hit) return;
    selector.value = hit.object.userData.index;
    draw();
    // Hit depth prevents the model jumping under the pointer. In front
    // and side views drag vertically instead of projecting onto the horizon.
    const normal = camera.getWorldDirection(new Vector3());
    if (Math.abs(normal.z) > 0.15) normal.set(0, 0, 1);
    plane.setFromNormalAndCoplanarPoint(normal, hit.point);
    drag = { id: e.pointerId, at: hit.point.clone(), group: groups[+selector.value] };
    orbit.enabled = false;
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = 'grabbing';
  });
  listen('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    aim(e);
    if (!ray.ray.intersectPlane(plane, point)) return;
    const d = point.clone().sub(drag.at);
    shift(drag.group, d.x, d.y, d.z);
    drag.at.copy(point);
    draw();
  });
  function release(e) {
    if (!drag || drag.id !== e.pointerId) return;
    drag = null;
    orbit.enabled = true;
    canvas.style.cursor = '';
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) listen(name, release);
  content.addEventListener(
    'leave',
    () => {
      events.abort();
      canvas.style.cursor = '';
      if (grid.visible !== initialGrid) viewport.grid();
      if (wire !== initialWire) viewport.wire(wire);
      view.dispose();
    },
    { once: true },
  );
  selector.onchange = () => draw();
  function transform(factor, degrees) {
    const group = groups[+selector.value];
    const { min, size } = extent(group);
    const x = min[0] + size[0] / 2,
      y = min[1] + size[1] / 2;
    const c = factor * Math.cos((degrees * Math.PI) / 180),
      s = factor * Math.sin((degrees * Math.PI) / 180);
    if (group.some((p) => p.factor * factor > 100 || p.factor * factor < 0.001)) return;
    for (const p of group) {
      const [a, b, z] = p.offset;
      p.offset = [
        x + (a - x) * c - (b - y) * s,
        y + (a - x) * s + (b - y) * c,
        min[2] + (z - min[2]) * factor,
      ];
      p.angle = (p.angle + degrees) % 360;
      p.factor *= factor;
    }
    draw();
  }
  tools.append(
    action('Line up', () => {
      let x = 0;
      for (const group of groups) {
        const { min, size } = extent(group);
        shift(group, x - min[0], -min[1] - size[1] / 2, -min[2]);
        x += size[0] * 1.12;
      }
      draw(true);
    }),
    action('Ground all', () => {
      for (const g of groups) shift(g, 0, 0, -extent(g).min[2]);
      draw(true);
    }),
    action('↶ 15°', () => transform(1, -15)),
    action('↷ 15°', () => transform(1, 15)),
    action('Smaller', () => transform(0.9, 0)),
    action('Larger', () => transform(1 / 0.9, 0)),
  );

  const option = create('label', null, 'toggle');
  const connect = create('input');
  connect.type = 'checkbox';
  connect.checked = true;
  const actions = create('div', null, 'ikActions');
  panel.append(selector, tools, option);
  content.append(panel, notice, actions);
  option.append(connect, 'Connect on a display base for FDM and SLA');
  actions.append(
    action('Fit view', () => view.frame()),
    action(
      'Apply layout',
      () => {
        close();
        commit(draft, connect.checked);
      },
      'tool primary',
    ),
  );
  notice.textContent =
    'Drag a figure to move it. Drag empty space to orbit. Use Front or Side to adjust height. Line up separates overlapping figures.';
  draw();
}
