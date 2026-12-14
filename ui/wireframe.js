import { Mesh, MeshBasicMaterial, DoubleSide } from 'three';

// Draw a solid depth surface first. The offset keeps the front edges
// legible without showing the far side of the model through every gap.
export function hiddenLines() {
  const fill = new MeshBasicMaterial({
    color: 0x263039,
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  const lines = new MeshBasicMaterial({ color: 0xb6ccd6, side: DoubleSide, wireframe: true });
  const solid = new Mesh(undefined, fill);
  solid.geometry.dispose();
  solid.frustumCulled = false;
  solid.renderOrder = -1;
  return {
    draw(renderer, scene, camera, mesh) {
      const material = mesh.material;
      const clipping = [material].flat()[0]?.clippingPlanes ?? null;
      lines.clippingPlanes = fill.clippingPlanes = clipping;
      solid.geometry = mesh.geometry;
      mesh.material = lines;
      mesh.add(solid);
      try {
        renderer.render(scene, camera);
      } finally {
        mesh.remove(solid);
        mesh.material = material;
        solid.geometry = null;
      }
    },
    dispose() {
      fill.dispose();
      lines.dispose();
    },
  };
}
