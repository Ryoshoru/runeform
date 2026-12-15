import * as T from 'three';
// Both spaces fit the entire visible assembly uniformly. Recompute this
// mapping after applying a pose, since tilting can change the longest side.
export function studioMapping(source, printed) {
  const center = (box) => new T.Vector3(...box.min).addScaledVector(new T.Vector3(...box.size), 0.5);
  const scale = Math.max(...source.size) / Math.max(...printed.size);
  const offset = center(source).addScaledVector(center(printed), -scale);
  return {
    scale,
    intoScene: (v) => v.clone().multiplyScalar(scale).add(offset),
    intoPrint: (v) => v.clone().sub(offset).divideScalar(scale),
  };
}
// The print view uses millimetres and the editors use cache units. Scale
// depth precision with the orbit, including a camera inherited from another view.
export function studioDepth(camera, target, span) {
  const distance = camera.position.distanceTo(target);
  const near = Math.max(0.0001, distance / 200);
  const far = Math.max(1, distance * 10, span * 4);
  if (camera.near === near && camera.far === far) return;
  camera.near = near;
  camera.far = far;
  camera.updateProjectionMatrix();
}
export function floorGrid() {
  const grid = new T.GridHelper(1, 32, 0x84a8ae, 0x748797);
  grid.rotation.x = Math.PI / 2;
  grid.material.transparent = true;
  grid.material.depthWrite = false;
  grid.renderOrder = 1;
  grid.material.opacity = 0.26;
  grid.position.z = -0.08;
  return grid;
}
// Measure the actual projected extents once per frame. A bounding sphere
// wastes most of a tall cover screen on narrow, upright player models.
export function measure(camera, dir, positions, target) {
  const right = new T.Vector3().crossVectors(camera.up, dir).normalize();
  const up = dir.clone().cross(right);
  const v = new T.Vector3();

  const tan = Math.tan((camera.fov * Math.PI) / 360);
  let fitX = 0,
    fitY = 0;
  let x = 0,
    y = 0,
    depth = 0;
  for (let i = 0; positions && i < positions.count; i++) {
    v.fromBufferAttribute(positions, i).sub(target);
    x = Math.max(x, Math.abs(v.dot(right)));
    y = Math.max(y, Math.abs(v.dot(up)));
    const z = v.dot(dir);
    depth = Math.max(depth, z);
    fitX = Math.max(fitX, Math.abs(v.dot(right)) / tan + z);
    fitY = Math.max(fitY, Math.abs(v.dot(up)) / tan + z);
  }
  return { x, y, depth, fitX, fitY };
}
export function fitDistance(camera, host, radius, extent) {
  const tangent = Math.tan((camera.fov * Math.PI) / 360);
  let distance = (radius * 0.98) / Math.sin(Math.atan(tangent * Math.min(camera.aspect, 1)));
  if (document.body.classList.contains('compact') && extent?.x && extent?.y) {
    const h = host.clientHeight,
      w = host.clientWidth;
    const focus = document.body.classList.contains('focusView');
    const sideTools = h < 420 && w >= 540 && h >= 240;
    const usableWidth = sideTools && !focus ? w - 130 : w;
    const usableHeight = focus || sideTools || h < 200 ? h : h - (h >= 465 ? 190 : 120);
    distance =
      extent.depth + Math.max((extent.x * h) / usableWidth, (extent.y * h) / usableHeight) / (tangent * 0.93);
  }
  if (!document.body.classList.contains('compact') && extent?.x && extent?.y) {
    const room = Math.max(
      0.52,
      1 -
        (130 * (Number(getComputedStyle(document.documentElement).getPropertyValue('--ui')) || 1)) /
          host.clientHeight,
    );
    distance = Math.max(
      (extent.fitX + Math.max(0, camera.aspect * 0.92 - 1) * extent.depth) / (camera.aspect * 0.92),
      extent.fitY / room,
    );
  }
  return distance;
}
