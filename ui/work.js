import { crosses } from './intersections.js';
import { repair } from './repair.js';
import { subdivide } from './smooth.js';
import { addBase } from './base.js';
import { withoutMarkers, arrange, inspect, bounds, threeMF, stl } from './geometry.js';
import { solidify, relax } from './solid.js';
import { printPalette, paintSlots } from './palette.js';

let result, separation;
function palette({ limit, threshold }) {
  separation = limit ? printPalette(result, limit, threshold) : null;
  return separation;
}
self.onmessage = async ({ data }) => {
  try {
    if (data.format) {
      const colors =
        data.painted ??
        (data.mode === 'mono'
          ? undefined
          : data.mode === 'full'
            ? result.colors
            : paintSlots(separation.slots, data.palette));
      const bytes = data.format === '3mf' ? threeMF({ ...result, colors }) : stl(result);
      self.postMessage({ bytes }, [bytes.buffer || bytes]);
      return;
    }
    if (data.recolor) {
      self.postMessage({ recolor: true, ...palette(data) });
      return;
    }
    const parts = data.hideMarkers ? data.parts.map(withoutMarkers) : data.parts;
    const { length, preset, resolution, radius } = data;
    let xyz = arrange(parts, length);
    const visible = parts.filter((p) => p.visible);
    const solid = preset === 'solid';
    const direct = solid && data.direct,
      voxel = solid && !direct;
    const input = new Uint32Array((xyz.length / 9) * (voxel ? 4 : 1));
    let offset = 0;
    for (const part of visible) {
      const samples = voxel ? part.samples : part.colors;
      if (part.override != null) input.fill(part.override, offset, offset + samples.length);
      else input.set(samples, offset);
      offset += samples.length;
    }
    const paint = { samples: input, colors: [], protect: data.protect };
    if (voxel) {
      xyz = solidify(xyz, resolution, radius, paint, data.precise);
      result = inspect(xyz, false, paint.colors);
      relax(result, length, data.precise ? 2 : 6);
    } else {
      result = inspect(xyz, preset === 'clean' || direct, input);
      if (data.levels) result = subdivide(result, data.levels, length);
      if (direct) {
        try {
          result = await repair(result, length, data.wall);
        } catch (error) {
          throw Error('Could not seal this mesh. Try Voxel · fine. ' + (error.message || ''));
        }
      }
    }
    if (solid && data.base) result = await addBase(result, data.base);
    if (direct) result.crossing = crosses(result);
    self.postMessage({ ...result, size: bounds(result.verts).size, smooth: voxel, ...palette(data) });
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
