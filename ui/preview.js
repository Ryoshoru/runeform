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
    grid() {
      ground.visible = grid.visible = !grid.visible;
      render();
      return grid.visible;
    },
    wire(flag) {
      mat.wireframe = flag;
      render();
    },
    show(data, reset) {
      mesh.geometry.dispose();
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(data.verts, 3));
      g.setIndex(new T.BufferAttribute(data.faces, 1));
      if (data.smooth) g.computeVertexNormals();
      mat.flatShading = !data.smooth;
      mat.needsUpdate = true;
      mesh.geometry = g;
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
      copy.material = new T.MeshStandardMaterial({ color: 0xdddddd, side: T.DoubleSide });
      // glTF uses metres and Y-up. STL and 3MF remain Z-up in millimetres.
      copy.rotation.x = -Math.PI / 2;
      copy.scale.setScalar(0.001);
      copy.updateMatrixWorld();
      try {
        return await new GLTFExporter().parseAsync(copy, { binary: true });
      } finally {
        copy.material.dispose();
      }
    },
  };
}
