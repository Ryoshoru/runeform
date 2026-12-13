import * as T from 'three';
import { textureGeometry } from './textures.js';

// Freeze scale and origin for a drag or playback session. Refitting on
// every frame makes a walking character appear to breathe and slide.
export function movingBody(parts, length, hideMarkers, mono, textured, wireframe) {
  const groups = parts
    .filter((p) => p.visible)
    .map((p) => {
      const angle = (p.angle * Math.PI) / 180,
        skip = new Set(hideMarkers ? p.markers : []);
      const faces = [];
      for (let i = 0; i < p.colors.length; i++) if (!skip.has(i)) faces.push(i);
      return { p, faces, c: Math.cos(angle) * p.factor, s: Math.sin(angle) * p.factor };
    });
  const xyz = new Float32Array(groups.reduce((sum, g) => sum + g.faces.length * 9, 0));
  const rgb = new Float32Array(xyz.length),
    color = new T.Color();
  let at = 0;
  for (const { p, faces } of groups)
    for (const face of faces) {
      color.setHex(mono ? 0xe6e1d8 : (p.override ?? p.colors[face]));
      for (let i = 0; i < 3; i++) {
        color.toArray(rgb, at);
        at += 3;
      }
    }
  const geometry = new T.BufferGeometry();
  const attr = new T.BufferAttribute(xyz, 3).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('position', attr);
  geometry.setAttribute('color', new T.BufferAttribute(rgb, 3));
  const surface = textured ? textureGeometry(geometry, parts, hideMarkers, 0) : null;
  const material =
    surface?.materials ??
    new T.MeshStandardMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      flatShading: true,
      roughness: 0.78,
    });
  for (const m of [material].flat()) m.wireframe = wireframe;
  const mesh = new T.Mesh(surface?.geometry ?? geometry, material);
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  let first = true;
  function update(frame) {
    let i = 0;
    for (const { p, faces, c, s } of groups) {
      const src = frame && p.primary != null ? frame.parts[p.primary].xyz : p.xyz;
      for (const face of faces)
        for (let k = face * 9; k < face * 9 + 9; k += 3) {
          xyz[i++] = c * src[k] - s * src[k + 1] + p.offset[0];
          xyz[i++] = s * src[k] + c * src[k + 1] + p.offset[1];
          xyz[i++] = p.factor * src[k + 2] + p.offset[2];
        }
    }
    if (first) {
      const bounds = new T.Box3().setFromBufferAttribute(attr);
      const scale = length / Math.max(...bounds.getSize(new T.Vector3()).toArray(), 0.00001);
      mesh.scale.setScalar(scale);
      bounds.getCenter(mesh.position);
      mesh.position.z = bounds.min.z;
      mesh.position.multiplyScalar(-scale);
      first = false;
    }
    attr.needsUpdate = true;
  }
  update();
  return {
    mesh,
    update,
    dispose() {
      geometry.dispose();
      if (surface) surface.dispose();
      else material.dispose();
    },
  };
}
