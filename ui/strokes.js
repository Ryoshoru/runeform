// Neighbours share an edge. A brush cannot jump an air gap or reach a
// disconnected shell behind the clicked triangle.
function neighbours(faces) {
  const edges = new Map(),
    links = new Int32Array(faces.length).fill(-1);
  for (let i = 0; i < faces.length; i++) {
    const a = faces[i],
      b = faces[i % 3 === 2 ? i - 2 : i + 1];
    const key = Math.min(a, b) * 16777216 + Math.max(a, b);
    const prev = edges.get(key);
    if (prev == null) edges.set(key, i);
    else {
      links[i] = Math.floor(prev / 3);
      links[prev] = Math.floor(i / 3);
      edges.delete(key);
    }
  }
  return links;
}

export function paintSurface({ faces, verts }) {
  let links;
  const visited = new Uint32Array(faces.length / 3);
  let generation = 0;
  return (seed, point, radius, fill, visit, allowed) => {
    links ??= neighbours(faces);
    generation++;
    const stack = [seed];
    while (stack.length) {
      const i = stack.pop();
      if (visited[i] === generation) continue;
      visited[i] = generation;
      if (allowed && !allowed(i)) continue;
      const start = i * 3;
      if (fill) {
        if (!fill(i)) continue;
      } else if (i !== seed) {
        const a = faces[start] * 3,
          b = faces[start + 1] * 3,
          c = faces[start + 2] * 3;
        const x = (verts[a] + verts[b] + verts[c]) / 3 - point.x;
        const y = (verts[a + 1] + verts[b + 1] + verts[c + 1]) / 3 - point.y;
        const z = (verts[a + 2] + verts[b + 2] + verts[c + 2]) / 3 - point.z;
        if (x * x + y * y + z * z > radius * radius) continue;
      }
      visit(i);
      for (let j = start; j < start + 3; j++)
        if (links[j] >= 0 && visited[links[j]] !== generation) stack.push(links[j]);
    }
  };
}

// A layer stores either filament indices or sRGB values. -1 always means
// "use automatic colour", leaving black and filament zero available.
export class PaintLayer {
  constructor(count) {
    this.values = new Int32Array(count).fill(-1);
    this.count = 0;
    this.undo = [];
    this.redo = [];
  }
  begin() {
    this.pending = new Map();
  }
  set(i, value) {
    if (value === this.values[i]) return false;
    if (!this.pending.has(i)) this.pending.set(i, this.values[i]);
    this.write(i, value);
    return true;
  }
  write(i, value) {
    this.count += Number(value >= 0) - Number(this.values[i] >= 0);
    this.values[i] = value;
  }
  finish() {
    if (this.pending?.size) {
      const patch = new Int32Array(this.pending.size * 2);
      let i = 0;
      for (const [index, old] of this.pending) {
        patch[i++] = index;
        patch[i++] = old;
      }
      this.undo.push(patch);
      if (this.undo.length > 32) this.undo.shift();
      this.redo.length = 0;
    }
    this.pending = null;
  }
  swap(from, to) {
    const patch = this[from].pop();
    if (!patch) return;
    for (let i = 0; i < patch.length; i += 2) {
      const index = patch[i],
        value = this.values[index];
      this.write(index, patch[i + 1]);
      patch[i + 1] = value;
    }
    this[to].push(patch);
  }
  clear() {
    this.begin();
    this.values.forEach((v, i) => {
      if (v >= 0) this.set(i, -1);
    });
    this.finish();
  }
  apply(colors, palette) {
    const painted = colors.slice();
    this.values.forEach((v, i) => {
      if (v >= 0) painted[i] = palette ? palette[v] : v;
    });
    return painted;
  }
}

// Reuse strokes only on the exact same triangle layout. Geometry settings
// can change the number or ordering of faces without changing the model ID.
export function meshKey({ faces, verts }) {
  let h = 2166136261,
    g = 5381;
  for (const stream of [faces, new Uint32Array(verts.buffer, verts.byteOffset, verts.length)]) {
    for (const n of stream) {
      h = Math.imul(h ^ n, 16777619);
      g = (Math.imul(g, 33) ^ n) >>> 0;
    }
  }
  return faces.length + '/' + h + '/' + g;
}

// Compare every triangle with the seed, never just the previous face.
// This keeps a flat fill from creeping around a rounded ankle.
export function contactSelection(mesh) {
  const { faces, verts } = mesh,
    paint = paintSurface(mesh);
  const normals = new Float32Array(faces.length);
  for (let k = 0; k < faces.length; k += 3) {
    const a = 3 * faces[k],
      b = 3 * faces[k + 1],
      c = 3 * faces[k + 2];
    const x = verts[b] - verts[a],
      y = verts[b + 1] - verts[a + 1],
      z = verts[b + 2] - verts[a + 2];
    const u = verts[c] - verts[a],
      v = verts[c + 1] - verts[a + 1],
      w = verts[c + 2] - verts[a + 2];
    const nx = y * w - z * v,
      ny = z * u - x * w,
      nz = x * v - y * u;
    const length = Math.hypot(nx, ny, nz) || 1;
    normals.set([nx / length, ny / length, nz / length], k);
  }
  return (seed, point, radius, { down, fill }, visit) => {
    const cos = (d) => Math.cos((d * Math.PI) / 180) - 1e-6;
    const angle = cos(down),
      limit = cos(fill),
      s = seed * 3;
    const allowed = (i) => {
      const k = i * 3;
      return (
        (down == null || (-normals[k + 2] >= angle && normals[k + 2] < 0)) &&
        (fill == null ||
          normals[s] * normals[k] + normals[s + 1] * normals[k + 1] + normals[s + 2] * normals[k + 2] >=
            limit)
      );
    };
    paint(seed, point, radius, fill == null ? null : allowed, visit, fill == null ? allowed : null);
  };
}
