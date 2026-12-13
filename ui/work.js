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
    const input = new Uint32Array((xyz.length / 9) * (solid ? 4 : 1));
    let offset = 0;
    for (const part of visible) {
      const samples = solid ? part.samples : part.colors;
      if (part.override != null) input.fill(part.override, offset, offset + samples.length);
      else input.set(samples, offset);
      offset += samples.length;
    }
    const paint = { samples: input, colors: [], protect: data.protect };
    if (solid) xyz = solidify(xyz, resolution, radius, paint, data.precise);
    result = inspect(xyz, preset === 'clean', solid ? paint.colors : input);
    if (solid) {
      relax(result, length, data.precise ? 2 : 6);
      if (data.base) result = await addBase(result, data.base);
    }
    self.postMessage({ ...result, size: bounds(result.verts).size, smooth: solid, ...palette(data) });
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
