import { arrange, inspect, bounds, threeMF, stl } from './geometry.js';
import { solidify, relax } from './solid.js';
let result;
self.onmessage = ({ data }) => {
  try {
    if (data.format) {
      const bytes = data.format === '3mf' ? threeMF(result) : stl(result);
      self.postMessage({ bytes }, [bytes.buffer || bytes]);
      return;
    }
    const { parts, length, preset, resolution, radius } = data;
    let xyz = arrange(parts, length);
    if (preset === 'solid') xyz = solidify(xyz, resolution, radius);
    result = inspect(xyz, preset === 'clean');
    if (preset === 'solid') relax(result, length);
    self.postMessage({ ...result, size: bounds(result.verts).size, smooth: preset === 'solid' });
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
