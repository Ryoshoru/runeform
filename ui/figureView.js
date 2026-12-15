import { floorGrid, studioDepth } from './framing.js';
import { orientation } from './layout.js';
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { movingBody } from './motionPreview.js';
import { sceneLights } from './lighting.js';
import { studioRenderer, releaseRenderer } from './poseView.js';

// The outfit and layout editors use the same unsealed, textured source
// parts. Keep the transformed objects separate for picking and dragging.
export function figureView(host, layout = false, focus, direction) {
  const renderer = studioRenderer(),
    canvas = renderer.domElement;
  host.append(canvas);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(layout ? 36 : 32, 1, 0.1, 1e6);
  camera.up.set(0, 0, 1);
  camera.position.set(...(layout ? [0.46, -1, 0.62] : [0.12, -1, 0.05]));
  const orbit = new OrbitControls(camera, canvas);
  orbit.enablePan = layout;
  const lights = sceneLights(scene, document.getElementById('lightPreset').value);
  const grid = floorGrid();
  grid.visible = layout && document.getElementById('grid').classList.contains('on');
  const root = new T.Group();
  scene.add(grid, root);
  const selection = new T.Box3Helper(new T.Box3(), 0xf2cb77);
  selection.visible = false;
  scene.add(selection);
  const objects = [];
  function render() {
    studioDepth(camera, orbit.target, grid.scale.x);
    renderer.render(scene, camera);
  }
  orbit.addEventListener('change', render);
  let framed,
    initialized = false;
  function frame(direction, selected) {
    framed = selected;
    if (!objects.length) return;
    const box = new T.Box3();
    const shown = objects.filter((o) => selected == null || o.mesh.userData.index === selected);
    for (const { mesh } of shown) box.expandByObject(mesh, true);
    if (box.isEmpty()) return;
    const dir = (
      direction ? new T.Vector3(...direction) : camera.position.clone().sub(orbit.target)
    ).normalize();
    const center = box.getCenter(orbit.target);
    const right = camera.up.clone().cross(dir).normalize(),
      up = dir.clone().cross(right);
    const v = new T.Vector3();
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    let distance = 0;
    for (const { mesh } of shown) {
      const attr = mesh.geometry.attributes.position;
      for (let i = 0; i < attr.count; i++) {
        v.fromBufferAttribute(attr, i).applyMatrix4(mesh.matrixWorld).sub(center);
        distance = Math.max(
          distance,
          v.dot(dir) + Math.max(Math.abs(v.dot(right)) / camera.aspect, Math.abs(v.dot(up))) / tan,
        );
      }
    }
    // Leave room for the tool strip in compact viewports. Move the
    // optical centre, so a pick still projects onto the displayed point.
    if (layout) {
      const w = host.clientWidth,
        h = host.clientHeight;
      const gutter = w < 620 ? (h < 334 ? 90 : 52) : 0;
      if (gutter && w > gutter) {
        camera.setViewOffset(w, h, -gutter / 2, 0, w, h);
        distance *= w / (w - gutter);
      } else camera.clearViewOffset();
    }
    const size = box.getSize(v).length();
    camera.updateProjectionMatrix();
    camera.position
      .copy(center)
      .addScaledVector(dir, Math.max(distance * (layout ? 1.32 : 1.1), size * 0.55));

    orbit.update();
    render();
  }
  let width, height;
  function resize() {
    const w = host.clientWidth,
      h = host.clientHeight;
    if (!w || !h || (w === width && h === height)) return;
    width = w;
    height = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (layout && objects.length) frame(null, framed);
    else render();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();
  function clear() {
    for (const object of objects) object.dispose();
    objects.length = 0;
    root.clear();
  }
  function update(selected) {
    selection.visible = selected != null;
    selection.box.makeEmpty();
    for (const { mesh, part } of objects) {
      mesh.position.fromArray(part.offset ?? [0, 0, 0]);
      mesh.scale.setScalar(part.factor ?? 1);
      mesh.quaternion.copy(orientation(part));
      if (mesh.userData.index === selected) selection.box.expandByObject(mesh);
    }
    render();
  }
  function set(groups, appearance) {
    const hide = appearance?.hideMarkers ?? true;
    // An incremental preview can reference the same decoded part twice.
    // Keep distinct meshes and release every retained GPU allocation.
    const old = new Map();
    for (const o of objects) {
      if (!old.has(o.part)) old.set(o.part, []);
      old.get(o.part).push(o);
    }
    objects.length = 0;
    groups.forEach((parts, index) => {
      for (const part of parts) {
        if (part.visible === false || (hide && part.colors.length === part.markers?.length)) continue;
        if (old.get(part)?.length) {
          const retained = old.get(part).pop();
          retained.mesh.userData.index = index;
          objects.push(retained);
          continue;
        }
        const style = appearance ? appearance.part(part) : part;
        const local = {
          ...style,
          visible: true,
          offset: [0, 0, 0],
          factor: 1,
          angle: 0,
          pitch: 0,
          roll: 0,
          layers: style.layers?.map((l) => ({ ...l, corners: new Float32Array(l.corners) })),
        };
        const body = movingBody([local], 1, hide, false, appearance?.textures ?? true, false);
        body.part = part;
        body.mesh.userData.index = index;
        objects.push(body);
        root.add(body.mesh);
      }
    });
    for (const remaining of old.values())
      for (const o of remaining) {
        root.remove(o.mesh);
        o.dispose();
      }
    update();
    if (initialized || !objects.length) return;
    initialized = true;
    if (!focus) frame(direction);
    else {
      camera.position.copy(focus.position);
      orbit.target.copy(focus.target);
      if (focus.offset)
        camera.setViewOffset(
          host.clientWidth,
          host.clientHeight,
          focus.offset,
          0,
          host.clientWidth,
          host.clientHeight,
        );
      else camera.clearViewOffset();
      orbit.update();
      render();
    }
  }
  function wire(flag) {
    for (const { mesh } of objects) for (const m of [mesh.material].flat()) m.wireframe = flag;
    render();
  }
  function dispose() {
    observer.disconnect();
    orbit.dispose();
    clear();
    for (const obj of [grid, selection]) {
      obj.geometry.dispose();
      obj.material.dispose();
    }
    releaseRenderer(renderer);
  }
  return { scene, canvas, orbit, camera, root, grid, frame, update, set, dispose, wire, render, lights };
}
