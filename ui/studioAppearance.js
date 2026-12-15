import { distance, lab } from './palette.js';

// The rig needs the original triangle order, including currently hidden faces.
// Keep preview colours separate from the editable parts returned by Apply.
export function studioAppearance(
  parts,
  { mode, mono, textures, hideMarkers, swatches, palette, paint, direct },
) {
  const styles = new Map(),
    nearest = new Map();
  const centers = mode === 'filament' ? swatches.map(lab) : [];
  function fallback(rgb) {
    if (!centers.length) return rgb;
    if (!nearest.has(rgb)) {
      const point = lab(rgb);
      let best = 0;
      for (let i = 1; i < centers.length; i++)
        if (distance(point, centers[i]) < distance(point, centers[best])) best = i;
      nearest.set(rgb, palette[best]);
    }
    return nearest.get(rgb);
  }
  let cursor = 0;
  const key = (p) => p.group + '/' + p.index;
  for (const p of parts) {
    if (!p.visible) continue;
    const skip = new Set(hideMarkers ? p.markers : []);
    const colors = Uint32Array.from(p.colors, (c, i) => {
      if (mode === 'mono') return mono;
      // Use exact assignments (including paint) on unmodified source topology.
      // Print booleans can create or remove faces, so map back to the original
      // swatches there, then apply the user's swatch edits.
      if (direct && paint && !skip.has(i)) return paint[cursor++];
      return fallback(p.override ?? c);
    });
    styles.set(key(p), { colors, override: null, layers: textures && p.override == null ? p.layers : [] });
  }
  return { key: {}, textures, hideMarkers, part: (p) => ({ ...p, ...styles.get(key(p)) }) };
}
