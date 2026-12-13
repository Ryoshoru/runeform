import { crossings } from './intersections.js';
import { walls } from './analysis.js';
import { cupCheck, resinChecks } from './resin.js';

export function diagnose(mesh, mode, target) {
  const colors = new Uint32Array(mesh.faces.length / 3);
  if (mode === 'walls') {
    const { values, thin, unknown, thinArea } = walls(mesh, target);
    for (let i = 0; i < values.length; i++) {
      const v = values[i];
      colors[i] =
        v < 0 ? 0x858698 : v < target * 0.7 ? 0xf24752 : v + 0.0001 < target ? 0xffac41 : 0x47c5ad;
    }
    return { colors, mode, thin, unknown, thinArea, target, values };
  }
  if (mode === 'crossings') {
    const { pairs, complete } = crossings(mesh);
    colors.fill(0x677589);
    for (const [a, b] of pairs) colors[a] = colors[b] = 0xff485c;
    return { colors, mode, count: pairs.length, complete };
  }
  if (mode === 'resin') {
    const { minima, overhangs, risk } = resinChecks(mesh);
    for (let i = 0; i < risk.length; i++) colors[i] = [0x5c8294, 0xffac41, 0xff485c][risk[i]];
    return { colors, mode, minima, overhangs, ...cupCheck(mesh) };
  }
  return null;
}
