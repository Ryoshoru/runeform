import { shadingNormals } from './smooth.js';
import { MeshBVH } from 'three-mesh-bvh';
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

export function preview(host) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  host.append(renderer.domElement);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(36, 1, 0.1, 10000);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, renderer.domElement);
  const render = () => renderer.render(scene, camera);
  controls.addEventListener('change', render);
  scene.add(new T.HemisphereLight(0xfffaff, 0x697f9f, 1.3));
  function light(color, strength, ...pos) {
    const l = new T.DirectionalLight(color, strength);
    l.position.set(...pos);
    scene.add(l);
    return l;
  }
  const key = light(0xffead1, 2.15, -3, -4, 6);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0002;
  key.shadow.radius = 4;
  const ground = new T.Mesh(new T.PlaneGeometry(1, 1), new T.ShadowMaterial({ opacity: 0.34 }));
  ground.receiveShadow = true;
  scene.add(ground);
  light(0xc8e5ff, 1.05, 4, -2, 2);
  light(0x9ffff6, 2.15, 0, 5, 3);
  const mat = new T.MeshStandardMaterial({
    color: 0xe6e1d8,
    roughness: 0.72,
    side: T.DoubleSide,
    flatShading: true,
  });
  const mesh = new T.Mesh(new T.BufferGeometry(), mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const grid = new T.GridHelper(1, 32, 0x84a8ae, 0x748797);
  grid.rotation.x = Math.PI / 2;
  grid.material.transparent = true;
  grid.material.opacity = 0.26;
  grid.position.z = -0.08;
  scene.add(mesh, grid);
  let topology, faceColors, tree, baseFaces, smoothNormals;
  let shading = false,
    voxel = false;
  function updateShading(redraw = true) {
    if (!topology) return;
    const g = mesh.geometry;
    mat.flatShading = !shading && !voxel;
    if (shading && !voxel) {
      smoothNormals ??= shadingNormals({
        verts: topology.attributes.position.array,
        faces: topology.index.array,
      });
      g.setAttribute('normal', new T.BufferAttribute(smoothNormals, 3));
    } else if (!voxel) {
      g.deleteAttribute('normal');
      g.computeVertexNormals();
    }
    mat.needsUpdate = true;
    if (redraw) render();
  }
  const raycaster = new T.Raycaster();
  let mode = '3D',
    size = [100, 100, 100];
  function frame(next = mode) {
    mode = next;
    const [x, y, z] = size;
    const dir = { '3D': [0.42, -1, 0.56], Front: [0, -1, 0], Side: [1, 0, 0], Top: [0, -0.00001, 1] }[mode];
    const radius = Math.hypot(x, y, z) / 2;
    const distance =
      (radius * 0.98) / Math.sin(Math.atan(Math.tan(Math.PI / 10) * Math.min(camera.aspect, 1)));
    controls.target.set(0, 0, z / 2);
    camera.position
      .set(...dir)
      .setLength(distance)
      .add(controls.target);
    controls.minDistance = radius * 0.025;
    controls.maxDistance = distance * 5;
    camera.near = radius * 0.001;
    camera.far = distance * 10;
    camera.updateProjectionMatrix();
    controls.update();
    render();
  }
  new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    frame();
  }).observe(host);
  return {
    frame,
    shade(flag) {
      shading = flag;
      updateShading();
    },
    grid() {
      ground.visible = grid.visible = !grid.visible;
      render();
      return grid.visible;
    },
    wire(flag) {
      mat.wireframe = flag;
      render();
    },
    pick(x, y) {
      const rect = renderer.domElement.getBoundingClientRect();
      raycaster.setFromCamera(
        { x: ((x - rect.left) / rect.width) * 2 - 1, y: 1 - ((y - rect.top) / rect.height) * 2 },
        camera,
      );
      tree ??= new MeshBVH(topology, { indirect: true });
      return tree.raycastFirst(raycaster.ray, T.DoubleSide);
    },
    pixelsPerMm() {
      return (
        renderer.domElement.clientHeight /
        (2 * camera.position.distanceTo(controls.target) * Math.tan((camera.fov * Math.PI) / 360))
      );
    },
    retouch(indices, colors) {
      const attr = mesh.geometry.getAttribute('color'),
        c = new T.Color();
      for (const i of indices) {
        c.setHex(colors[i]);
        for (let j = 0; j < 3; j++) attr.setXYZ(3 * i + j, c.r, c.g, c.b);
      }
      attr.needsUpdate = true;
      render();
    },
    color(colors) {
      faceColors = colors;
      const g = mesh.geometry;
      if (colors) {
        const rgb = new Float32Array(colors.length * 9);
        const cache = new Map();
        for (let i = 0; i < colors.length; i++) {
          const c = colors[i];
          if (!cache.has(c)) cache.set(c, new T.Color(c).toArray());
          const v = cache.get(c);
          for (let j = 0; j < 9; j += 3) rgb.set(v, i * 9 + j);
        }
        const attr = g.getAttribute('color');
        if (attr) {
          attr.array.set(rgb);
          attr.needsUpdate = true;
        } else g.setAttribute('color', new T.BufferAttribute(rgb, 3));
      }
      mat.color.set(colors ? 0xffffff : 0xe6e1d8);
      mat.vertexColors = !!colors;
      mat.needsUpdate = true;
      render();
    },
    show(data, reset) {
      mesh.geometry.dispose();
      tree = null;
      topology?.dispose();
      const g = new T.BufferGeometry();
      topology = g;
      g.setAttribute('position', new T.BufferAttribute(data.verts, 3));
      g.setIndex(new T.BufferAttribute(data.faces, 1));
      if (data.smooth) g.computeVertexNormals();
      voxel = data.smooth;
      smoothNormals = null;
      mat.flatShading = !data.smooth && !shading;
      mat.needsUpdate = true;
      // Split only the render copy at seams. Printable topology stays welded.
      mesh.geometry = g.toNonIndexed();
      if (!voxel) updateShading(false);
      baseFaces = data.baseFaces;
      if (baseFaces) {
        // Keep the plinth rim crisp. Smooth body normals otherwise spill over
        // the cut and across the long triangles of the flat cap.
        const { position, normal } = mesh.geometry.attributes;
        const a = new T.Vector3(),
          b = new T.Vector3(),
          c = new T.Vector3(),
          n = new T.Vector3();
        for (const [first, end] of baseFaces)
          for (let i = first; i < end; i += 3) {
            a.fromBufferAttribute(position, i);
            b.fromBufferAttribute(position, i + 1);
            c.fromBufferAttribute(position, i + 2);
            T.Triangle.getNormal(a, b, c, n);
            for (let j = 0; j < 3; j++) normal.setXYZ(i + j, n.x, n.y, n.z);
          }
      }

      size = data.size;
      const dim = Math.max(...size);
      grid.scale.setScalar(dim * 1.6);
      ground.scale.setScalar(dim * 3);
      key.position.set(-3, -4, 6).multiplyScalar(dim);
      key.shadow.normalBias = dim * 0.00055;
      Object.assign(key.shadow.camera, {
        left: -dim,
        right: dim,
        bottom: -dim,
        top: dim,
        near: dim,
        far: dim * 12,
      });
      key.shadow.camera.updateProjectionMatrix();
      if (reset) frame();
      else render();
    },
    async glb() {
      const copy = mesh.clone();
      copy.material = new T.MeshStandardMaterial({
        color: mat.vertexColors ? 0xffffff : 0xdddddd,
        vertexColors: mat.vertexColors,
        side: T.DoubleSide,
      });
      // glTF attaches colour to vertices. Split only where neighbouring
      // triangles disagree, and reuse the original indices in mono mode.
      copy.geometry = topology;
      if (shading && !voxel) {
        // Creases and colour boundaries can both split vertex attributes.
        copy.geometry = mesh.geometry.clone();
        if (!faceColors) copy.geometry.deleteAttribute('color');
      } else if (faceColors || baseFaces) {
        const src = topology.index.array;
        const remap = new Map(),
          index = new Uint32Array(src.length);
        const dst = new T.BufferGeometry();
        const split = new Uint8Array(src.length);
        for (const [a, b] of baseFaces || []) split.fill(1, a, b);
        for (let i = 0; i < src.length; i++) {
          const key = split[i] ? -i - 1 : src[i] * 16777216 + (faceColors?.[Math.floor(i / 3)] ?? 0);
          if (!remap.has(key)) remap.set(key, remap.size);
          index[i] = remap.get(key);
        }
        dst.setIndex(new T.BufferAttribute(index, 1));
        for (const name of topology.hasAttribute('normal')
          ? ['position', 'normal', 'color']
          : ['position', 'color']) {
          if (name === 'color' && !faceColors) continue;
          const input = mesh.geometry.getAttribute(name).array;
          const array = new Float32Array(remap.size * 3);
          for (let i = 0; i < src.length; i++) {
            for (let j = 0; j < 3; j++) array[3 * index[i] + j] = input[3 * i + j];
          }
          dst.setAttribute(name, new T.BufferAttribute(array, 3));
        }
        copy.geometry = dst;
      }
      // glTF uses metres and Y-up. STL and 3MF remain Z-up in millimetres.
      copy.rotation.x = -Math.PI / 2;
      copy.scale.setScalar(0.001);
      copy.updateMatrixWorld();
      try {
        return await new GLTFExporter().parseAsync(copy, { binary: true });
      } finally {
        copy.material.dispose();
        if (copy.geometry !== topology) copy.geometry.dispose();
      }
    },
  };
}
