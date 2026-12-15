import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { movingBody } from './motionPreview.js';
import { sceneLights } from './lighting.js';
import { studioRenderer, releaseRenderer } from './poseView.js';

// The outfit and layout editors use the same unsealed, textured source
// parts. Keep the transformed objects separate for picking and dragging.
export function figureView(host, layout = false) {
  const renderer = studioRenderer(),
    canvas = renderer.domElement;
  host.append(canvas);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(32, 1, 0.1, 1e6);
  camera.up.set(0, 0, 1);
  camera.position.set(...(layout ? [0.46, -1, 0.62] : [0.12, -1, 0.05]));
  const orbit = new OrbitControls(camera, canvas);
  orbit.enablePan = layout;
  const lights = sceneLights(scene, document.getElementById('lightPreset').value);
  const grid = new T.GridHelper(1, 48, 0xb7aa86, 0x848582);
  grid.rotation.x = Math.PI / 2;
  grid.material.transparent = true;
  grid.material.opacity = 0.32;
  grid.visible = layout && document.getElementById('grid').classList.contains('on');
  const root = new T.Group();
  scene.add(grid, root);
  const selection = new T.Box3Helper(new T.Box3(), 0xf2cb77);
  selection.visible = false;
  scene.add(selection);
  const objects = [];
  function render() {
    renderer.render(scene, camera);
  }
  orbit.addEventListener('change', render);
  function frame(direction) {
    if (!objects.length) return;
    const box = new T.Box3().setFromObject(root, true);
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
    for (const { mesh } of objects) {
      const attr = mesh.geometry.attributes.position;
      for (let i = 0; i < attr.count; i++) {
        v.fromBufferAttribute(attr, i).applyMatrix4(mesh.matrixWorld).sub(center);
        distance = Math.max(
          distance,
          v.dot(dir) + Math.max(Math.abs(v.dot(right)) / camera.aspect, Math.abs(v.dot(up))) / tan,
        );
      }
    }
    const size = box.getSize(v).length();
    camera.near = Math.max(0.001, size / 10000);
    camera.far = Math.max(size, distance) * 100;
    camera.updateProjectionMatrix();
    camera.position
      .copy(center)
      .addScaledVector(dir, Math.max(distance * (layout ? 1.32 : 1.1), size * 0.55));
    grid.scale.setScalar(size * 3);
    grid.position.set(center.x, center.y, 0);
    orbit.update();
    render();
  }
  function resize() {
    const w = host.clientWidth,
      h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    frame();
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
      mesh.rotation.z = ((part.angle ?? 0) * Math.PI) / 180;
      if (mesh.userData.index === selected) selection.box.expandByObject(mesh, true);
    }
    render();
  }
  function set(groups) {
    clear();
    groups.forEach((parts, index) => {
      for (const part of parts) {
        if (part.visible === false || part.colors.length === part.markers?.length) continue;
        const local = {
          ...part,
          visible: true,
          offset: [0, 0, 0],
          factor: 1,
          angle: 0,
          layers: part.layers?.map((l) => ({ ...l, corners: new Float32Array(l.corners) })),
        };
        const body = movingBody([local], 1, true, false, true, false);
        body.part = part;
        body.mesh.userData.index = index;
        objects.push(body);
        root.add(body.mesh);
      }
    });
    update();
    frame();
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
  return { canvas, orbit, camera, root, grid, frame, update, set, dispose, wire, render, lights };
}
