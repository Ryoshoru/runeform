import { crosses } from './intersections.js';
import { repair } from './repair.js';
import { subdivide } from './smooth.js';
import { addBase } from './base.js';
import { withoutMarkers, arrange, inspect, bounds, threeMF, stl } from './geometry.js';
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
    const { length, preset } = data;
    const xyz = arrange(parts, length);
    const visible = parts.filter((p) => p.visible);
    const solid = preset === 'solid';
    const input = new Uint32Array(xyz.length / 9);
    let offset = 0;
    for (const part of visible) {
      const { colors, override } = part;
      if (override != null) input.fill(override, offset, offset + colors.length);
      else input.set(colors, offset);
      offset += colors.length;
    }
    result = inspect(xyz, preset === 'clean' || solid, input);
    if (data.levels) result = subdivide(result, data.levels, length);
    if (solid) {
      result = await repair(result, length, data.wall);
      if (data.base) result = await addBase(result, data.base);
      result.crossing = crosses(result);
    }
    self.postMessage({ ...result, size: bounds(result.verts).size, ...palette(data) });
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
