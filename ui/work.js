import { reinforce, fixCrossings } from './analysis.js';
import { hollow } from './resin.js';
import { diagnose } from './diagnostics.js';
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
    if (data.scan) {
      self.postMessage({ diagnostic: diagnose(result, data.scan, data.target) });
      return;
    }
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
    const solid = preset === 'solid' || preset === 'sla';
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
    const changes = [];
    if (solid) {
      result = await repair(result, length, data.wall);
      if (data.fix) {
        const { mesh, check, before } = fixCrossings(result);
        result = mesh;
        changes.push(
          check.complete
            ? 'Crossing pairs · ' + before + ' → ' + check.pairs.length
            : 'Repair skipped · incomplete crossing check',
        );
      }
      if (data.reinforce) {
        const { mesh, moved } = reinforce(result, data.target);
        result = mesh;
        changes.push(moved ? 'Reinforced ' + moved + ' vertices' : 'No suitable local reinforcement found');
      }
      if (data.fix || data.reinforce) {
        const xyz = Float32Array.from(
          { length: result.faces.length * 3 },
          (_, i) => result.verts[3 * result.faces[Math.floor(i / 3)] + (i % 3)],
        );
        const verified = inspect(xyz, false, result.colors);
        if (verified.bad || verified.open || verified.shells !== result.shells)
          throw Error('Local edits changed connectivity. Disable reinforcement or repair.');
      }
      if (data.base) result = await addBase(result, data.base);
      if (preset === 'sla' && data.hollow) result = await hollow(result, data.hollow);
      result.crossing = crosses(result);
    }
    self.postMessage({ ...result, changes, size: bounds(result.verts).size, ...palette(data) });
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
