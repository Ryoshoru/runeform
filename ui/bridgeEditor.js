import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createElement, Focus, ScanEye, RotateCcw } from 'lucide';
import { action, create } from './studio.js';
import { movable } from './movable.js';
import { bridgeSurface, nearestBridge, pillar, validBridges } from './bridge.js';

// Editing the unjoined pair lets a user pick through the old pillar, and
// keeps a neighbouring necklace fragment from intercepting a click.
export function editBridge({ mesh, review, id, profile, bridges, view, apply, onClose }) {
  const piece = review.items[id];
  const surfaces = {
    body: bridgeSurface(mesh, review, piece.body),
    detail: bridgeSurface(mesh, review, id),
  };
  const automatic = nearestBridge(surfaces.body, surfaces.detail, piece, profile);
  const saved = bridges.find((b) => b.id === id);
  let draft = { ...(saved ?? automatic) };
  const stage = document.getElementById('stage');
  const direction = view.direction();
  const content = create('section', null, 'bridgeEditor');
  content.setAttribute('aria-label', 'Edit bridge for piece ' + id);
  const surface = create('div', null, 'bridgeStage');
  const notice = create('div', null, 'bridgeNotice');
  notice.setAttribute('role', 'status');
  const panel = create('div', null, 'bridgePanel');
  const fieldsBar = create('div', null, 'bridgeSettings');
  const listeners = new AbortController();
  const { signal } = listeners;
  const scene = new T.Scene();
  // Keep the depth buffer precise enough for sub-millimetre joins.
  const body = review.items[piece.body];
  const extent = Math.hypot(...body.max.map((x, i) =>
    Math.max(x, piece.max[i]) - Math.min(body.min[i], piece.min[i])));
  const distance = extent + 12;
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.001, distance * 2);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, surface);
  controls.zoomToCursor = true;
  const ray = new T.Raycaster();
  const light = new T.DirectionalLight(0xfff6e5, 2);
  light.position.set(1, 2, 4);
  camera.add(light);
  scene.add(camera, new T.HemisphereLight(0xffffff, 0xb9cbe8, 1.65));

  const ends = ['detail', 'body'];
  const colors = { body: 0x8795a7, detail: 0x46dfbd };
  const objects = {}, markers = {}, buttons = {};
  const toolbar = create('div', null, 'toolbar bridgeTools');
  toolbar.setAttribute('role', 'toolbar');
  toolbar.setAttribute('aria-label', 'Bridge tools');
  function icon(symbol, title, fn) {
    const button = action('', fn, 'icon');
    button.title = title;
    button.setAttribute('aria-label', title);
    button.append(createElement(symbol));
    return button;
  }
  let selected, dragging, down, pending = false;
  function select(key) {
    selected = key;
    for (const end of ends) {
      buttons[end].classList.toggle('on', key === end);
      buttons[end].setAttribute('aria-pressed', String(key === end));
      markers[end].classList.toggle('selected', key === end);
    }
    hint();
  }

  for (const end of ends) {
    const material = new T.MeshStandardMaterial({
      color: colors[end], side: T.DoubleSide, flatShading: true, roughness: 0.85,
    });
    objects[end] = new T.Mesh(surfaces[end].tree.geometry, material);
    scene.add(objects[end]);
    const button = action(end === 'body' ? 'Body end' : 'Piece end', () => select(end));
    button.dataset.end = end;
    buttons[end] = button;
    markers[end] = create('span', null, 'bridgeDot');
    markers[end].dataset.end = end;
    toolbar.append(button);
    surface.append(markers[end]);
  }
  const cylinder = new T.CylinderGeometry(1, 1, 1, 20);
  const axis = new T.Vector3(0, 1, 0);
  function position(object, spec) {
    const { radius, start, direction, length } = pillar(spec);
    object.scale.set(radius, length, radius);
    object.quaternion.setFromUnitVectors(axis, direction);
    object.position.copy(start).addScaledVector(direction, length / 2);
  }
  const bar = new T.Mesh(cylinder, new T.MeshStandardMaterial({
    color: 0xff9f42, flatShading: true, transparent: true, opacity: 0.84,
  }));
  scene.add(bar);
  const neighbours = new Map();
  const nearby = new T.MeshStandardMaterial({ color: 0x998473, flatShading: true });
  for (const bridge of bridges) {
    if (bridge.id === id || review.items[bridge.id].body !== piece.body) continue;
    const other = new T.Mesh(cylinder, nearby);
    neighbours.set(bridge, other);
    scene.add(other);
  }

  const match = create('label', null, 'bridgeMatch');
  const sameSize = create('input');
  sameSize.type = 'checkbox';
  sameSize.onchange = update;
  const count = neighbours.size;
  match.hidden = !count;
  match.append(sameSize, 'Use these dimensions for ' + count +
    (count === 1 ? ' other bridge' : ' other bridges') + ' on this body');
  function resized(b) {
    return { ...b, diameter: draft.diameter, depth: draft.depth, manual: true };
  }

  const dimensions = create('output', null, 'bridgeDimensions');
  const fields = create('div', null, 'bridgeFields');
  function number(title, key, min, max, step) {
    const label = create('label', title);
    const input = create('input');
    Object.assign(input, { type: 'number', min, max, step, value: draft[key].toFixed(3) });
    input.name = key;
    input.oninput = () => {
      draft[key] = input.valueAsNumber;
      update();
    };
    label.append(input);
    fields.append(label);
    return input;
  }
  const diameter = number('Diameter (mm)', 'diameter', 0.1, 8, 0.01);
  const depth = number('Overlap per end (mm)', 'depth', 0.01, 4, 0.01);
  const reset = icon(RotateCcw, 'Reset to automatic', () => {
    draft = { ...automatic };
    sameSize.checked = false;
    diameter.value = draft.diameter.toFixed(3);
    depth.value = draft.depth.toFixed(3);
    update();
    focus();
  });
  const commit = action('Apply bridge', () => {
    pending = true;
    content.inert = true;
    controls.enabled = false;
    notice.textContent = 'Joining and checking the mesh…';
    const overrides = [{ ...draft, manual: true }];
    for (const bridge of bridges) {
      if (bridge.id === id) continue;
      if (sameSize.checked && neighbours.has(bridge)) overrides.push(resized(bridge));
      else if (bridge.manual) overrides.push(bridge);
    }
    apply(overrides);
  }, 'tool primary');
  const xray = icon(ScanEye, 'X-ray', () => {
    const material = objects.body.material;
    material.transparent = !material.transparent;
    material.opacity = material.transparent ? 0.34 : 1;
    material.depthWrite = !material.transparent;
    material.needsUpdate = true;
    bar.material.opacity = material.transparent ? 0.32 : 0.84;
    for (const other of neighbours.values()) other.visible = !material.transparent;
    xray.classList.toggle('on', material.transparent);
    xray.setAttribute('aria-pressed', String(material.transparent));
    render();
  });
  xray.setAttribute('aria-pressed', 'false');
  toolbar.append(icon(Focus, 'Focus bridge (F)', focus), xray, reset);
  const footer = create('div', null, 'bridgeFooter');
  const heading = create('div', null, 'bridgeHeading');
  heading.append(create('strong', 'Bridge · Piece ' + id), dimensions);
  footer.append(heading, action('Cancel', close), commit);
  fieldsBar.append(fields, match, footer, notice);
  panel.append(fieldsBar);
  content.append(surface, toolbar, panel);
  const inactive = [...document.querySelectorAll('header, #panels, #dock')].filter((el) => !el.inert);
  for (const el of inactive) el.inert = true;
  document.body.classList.add('bridgeEditing');
  stage.append(content);
  const viewport = view.showTool(scene, camera);
  const releaseTools = movable(toolbar, stage, 'Bridge');
  const releaseSettings = movable(panel, stage, 'Bridge settings');

  function hint() {
    notice.textContent = commit.disabled
      ? 'Use a diameter of 0.1–8 mm, overlap of 0.01–4 mm and two distinct points.'
      : 'Tap the ' + (selected === 'body' ? 'grey body' : 'teal piece') +
        ' or drag either dot. Drag elsewhere to orbit. Scroll or pinch to zoom.';
  }
  function update() {
    commit.disabled = !validBridges([draft], [id]) || pillar(draft).span <= 1e-5;
    bar.visible = !commit.disabled;
    if (bar.visible) position(bar, draft);
    for (const [b, other] of neighbours)
      position(other, sameSize.checked && bar.visible ? resized(b) : b);
    dimensions.textContent = bar.visible ? pillar(draft).span.toFixed(3) + ' mm span' : 'Check dimensions';
    hint();
    render();
  }
  const v = new T.Vector3();
  function render() {
    if (signal.aborted) return;
    viewport.render();
    for (const end of ends) {
      v.fromArray(draft[end]).project(camera);
      const dot = markers[end];
      dot.style.left = (v.x + 1) * 50 + '%';
      dot.style.top = (1 - v.y) * 50 + '%';
    }
  }
  // Frame the work area between the controls. Moving either toolbar
  // should not move the model, so use layout sizes, not drag offsets.
  let fitScale = 1;
  function resize() {
    const w = surface.clientWidth, h = surface.clientHeight;
    if (!w || !h) return;
    const side = panel.offsetTop < toolbar.offsetTop + toolbar.offsetHeight;
    const top = toolbar.offsetHeight + 20;
    const width = side ? w - panel.offsetWidth - 16 : w;
    const height = h - top - (side ? 0 : panel.offsetHeight + 20);
    const scale = Math.max(50, Math.min(width, height));
    const previous = fitScale;
    fitScale = scale / h;
    camera.left = -width / h;
    camera.right = camera.left + 2 * w / h;
    camera.top = (2 * top + height) / h;
    camera.bottom = camera.top - 2;
    camera.zoom *= fitScale / previous;
    camera.updateProjectionMatrix();
    render();
  }
  function focus() {
    const { span, direction: line } = pillar(draft);
    const size = Math.max(...piece.max.map((x, i) => x - piece.min[i]), span,
      bar.visible ? draft.diameter : 0, bar.visible ? draft.depth : 0);
    const eye = new T.Vector3().fromArray(direction);
    // Keep an end-on view from hiding the length of a new pillar.
    if (Math.abs(eye.dot(line)) > 0.85) eye.add(new T.Vector3(-eye.y, eye.x, 0).normalize());
    controls.target.fromArray(draft.body).lerp(v.fromArray(draft.detail), 0.5);
    camera.position.copy(controls.target).addScaledVector(eye.normalize(), distance);
    camera.zoom = fitScale / (size * 1.4);
    camera.updateProjectionMatrix();
    controls.update();
    render();
  }
  function pick(e) {
    const r = surface.getBoundingClientRect();
    ray.setFromCamera(
      { x: (e.clientX - r.left) * 2 / r.width - 1, y: 1 - (e.clientY - r.top) * 2 / r.height },
      camera,
    );
    const hit = surfaces[selected].tree.raycastFirst(ray.ray, T.DoubleSide);
    if (!hit) {
      notice.textContent =
        selected === 'body' ? 'Pick a point on the grey body.' : 'Pick a point on the teal piece.';
      return;
    }
    draft[selected] = hit.point.toArray();
    update();
  }
  surface.addEventListener('pointerdown', (e) => {
    down = e.isPrimary && !e.button ? [e.clientX, e.clientY] : null;
    if (!down) return;
    const closest = [selected, selected === 'body' ? 'detail' : 'body'].find((end) => {
      const r = markers[end].getBoundingClientRect();
      return Math.hypot(e.clientX - r.x - r.width / 2, e.clientY - r.y - r.height / 2) <= 12;
    });
    if (closest) {
      e.stopImmediatePropagation();
      select(closest);
      dragging = e.pointerId;
      surface.setPointerCapture(dragging);
    }
  }, true);
  surface.addEventListener('pointermove', (e) => {
    if (e.pointerId === dragging && e.buttons) pick(e);
  });
  surface.addEventListener('pointerup', (e) => {
    if (e.pointerId === dragging) dragging = null;
    else if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 4) pick(e);
    down = null;
  });
  surface.onpointercancel = () => { down = dragging = null; };
  controls.addEventListener('change', render);
  const observer = new ResizeObserver(resize);
  observer.observe(surface);
  observer.observe(panel);
  observer.observe(toolbar);
  select('body');
  resize();
  update();
  focus();
  buttons.body.focus({ preventScroll: true });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
    } else if (!pending && event.key.toLowerCase() === 'f' && !event.ctrlKey && !event.metaKey &&
      !event.altKey && event.target.tagName !== 'INPUT') {
      event.preventDefault();
      focus();
    }
  }, { capture: true, signal });
  function close() {
    if (pending || signal.aborted) return;
    listeners.abort();
    releaseTools();
    releaseSettings();
    observer.disconnect();
    controls.dispose();
    for (const obj of Object.values(objects)) {
      obj.geometry.dispose();
      obj.material.dispose();
    }
    cylinder.dispose();
    bar.material.dispose();
    nearby.dispose();
    content.remove();
    document.body.classList.remove('bridgeEditing');
    for (const el of inactive) el.inert = false;
    viewport.restore();
    onClose();
  }
  return {
    finish(error) {
      if (signal.aborted || !pending) return false;
      pending = false;
      if (error) {
        content.inert = false;
        controls.enabled = true;
        notice.textContent = error;
      } else close();
      return true;
    },
  };
}
