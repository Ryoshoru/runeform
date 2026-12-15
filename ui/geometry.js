import { textureResources } from './texture3mf.js';
import { paintCode, projectMetadata } from './project3mf.js';
import { zipSync, strToU8 } from 'fflate';

export function bounds(data) {
  const min = [Infinity, Infinity, Infinity],
    max = min.map((x) => -x);
  for (let i = 0; i < data.length; i++) {
    const k = i % 3;
    if (data[i] < min[k]) min[k] = data[i];
    if (data[i] > max[k]) max[k] = data[i];
  }
  return { min, max, size: max.map((v, i) => v - min[i]) };
}

// Scale all visible parts together. This keeps the cache's shared origin intact.
export function arrange(parts, length) {
  const data = new Float64Array(parts.reduce((n, p) => (p.visible ? n + p.xyz.length : n), 0));
  let at = 0;
  for (const part of parts.filter((p) => p.visible)) {
    const { xyz, offset, angle, factor } = part;
    const c = Math.cos((angle * Math.PI) / 180) * factor,
      s = Math.sin((angle * Math.PI) / 180) * factor;
    for (let i = 0; i < xyz.length; i += 3) {
      data[at++] = c * xyz[i] - s * xyz[i + 1] + offset[0];
      data[at++] = s * xyz[i] + c * xyz[i + 1] + offset[1];
      data[at++] = factor * xyz[i + 2] + offset[2];
    }
  }
  if (!data.length) throw Error('Enable at least one part.');
  return fit(data, length);
}
export function fit(data, length, onFit) {
  const { min, size } = bounds(data);
  const k = length / Math.max(...size);
  if (!Number.isFinite(k) || k <= 0) throw Error('Model has no measurable dimensions.');
  const origin = [min[0] + size[0] / 2, min[1] + size[1] / 2, min[2]];
  const transform = (x, i) => (x - origin[i % 3]) * k;
  onFit?.(transform);
  const fitted = new Float32Array(data.length);
  for (let i = 0; i < data.length; i++) fitted[i] = transform(data[i], i);
  return fitted;
}

export function connectedVertices(count, faces, flatten = true) {
  const roots = new Int32Array(count).fill(-1);
  function root(i) {
    if (roots[i] === -1) roots[i] = i;
    while (roots[i] !== i) {
      roots[i] = roots[roots[i]];
      i = roots[i];
    }
    return i;
  }
  for (let i = 0; i < faces.length; i += 3) {
    const a = root(faces[i]);
    roots[root(faces[i + 1])] = a;
    roots[root(faces[i + 2])] = a;
  }
  if (flatten) for (let i = 0; i < roots.length; i++) if (roots[i] !== -1) roots[i] = root(i);
  return roots;
}

export function expandFaces(verts, faces) {
  const xyz = new Float32Array(faces.length * 3);
  for (let i = 0; i < faces.length; i++) {
    const j = faces[i] * 3;
    xyz[3 * i] = verts[j];
    xyz[3 * i + 1] = verts[j + 1];
    xyz[3 * i + 2] = verts[j + 2];
  }
  return xyz;
}

export function inspect(xyz, clean = false, paint, kept) {
  if (paint && paint.length !== xyz.length / 9) throw Error('Missing face colours.');
  const colors = paint && new Uint32Array(paint.length);
  const map = new Map(),
    edges = new Map(),
    seen = new Set(),
    verts = [],
    faces = [];
  let removed = 0;
  // Hash float bits without formatting every corner as decimal text.
  // Compare all three coordinates on collision, including signed zero.
  const bits = xyz instanceof Float32Array ? new Uint32Array(xyz.buffer, xyz.byteOffset, xyz.length) : null;
  const previous = [];
  function hash(x, y, z, i) {
    if (!bits) return x + ',' + y + ',' + z;
    return (
      Math.imul(x === 0 ? 0 : bits[i], 73856093) ^
      Math.imul(y === 0 ? 0 : bits[i + 1], 19349663) ^
      (z === 0 ? 0 : bits[i + 2])
    );
  }
  function vertex(i) {
    const x = xyz[i],
      y = xyz[i + 1],
      z = xyz[i + 2];
    const key = hash(x, y, z, i);
    const first = map.get(key);
    for (let id = first; id !== undefined; id = previous[id]) {
      const j = id * 3;
      if (verts[j] === x && verts[j + 1] === y && verts[j + 2] === z) return id;
    }
    const id = verts.length / 3;
    previous[id] = first;
    map.set(key, id);
    verts.push(x, y, z);
    return id;
  }
  function edge(a, b) {
    const key = Math.min(a, b) * 16777216 + Math.max(a, b);
    // Each edge accumulates its incidence and signed winding.
    const delta = 65536 + (a < b ? 1 : -1);
    edges.set(key, (edges.get(key) || 0) + delta);
  }
  for (let i = 0; i < xyz.length; i += 9) {
    const mark = verts.length;
    const a = vertex(i),
      b = vertex(i + 3),
      c = vertex(i + 6);
    if (clean) {
      const key = [a, b, c].sort((a, b) => a - b).join('/');
      const x = xyz[i + 3] - xyz[i],
        y = xyz[i + 4] - xyz[i + 1],
        z = xyz[i + 5] - xyz[i + 2];
      const u = xyz[i + 6] - xyz[i],
        v = xyz[i + 7] - xyz[i + 1],
        w = xyz[i + 8] - xyz[i + 2];
      if (seen.has(key) || Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u) < 1e-10) {
        // A collapsed face may be the only reference to a faraway point.
        for (let j = 2; j >= 0; j--) {
          const id = j === 0 ? a : j === 1 ? b : c;
          if (id * 3 < mark) continue;
          const q = i + 3 * j;
          const key = hash(xyz[q], xyz[q + 1], xyz[q + 2], q);
          if (map.get(key) === id) {
            if (previous[id] === undefined) map.delete(key);
            else map.set(key, previous[id]);
          }
        }
        verts.length = mark;
        removed++;
        continue;
      }
      seen.add(key);
    }
    if (kept) kept.push(i / 9);
    if (colors) colors[faces.length / 3] = paint[i / 9];
    faces.push(a, b, c);
    edge(a, b);
    edge(b, c);
    edge(c, a);
  }
  if (!faces.length) throw Error('No triangles remain. Select a different model or preset.');
  const roots = connectedVertices(verts.length / 3, faces, false);
  let shells = 0;
  roots.forEach((v, i) => {
    if (v === i) shells++;
  });
  let open = 0,
    bad = 0;
  for (const n of edges.values()) {
    if (Math.round(n / 65536) === 1) open++;
    else if (n !== 131072) bad++;
  }
  return {
    colors: colors?.subarray(0, faces.length / 3),
    verts: new Float32Array(verts),
    faces: new Uint32Array(faces),
    open,
    bad,
    removed,
    shells,
  };
}

export function stl({ verts: v, faces: f }) {
  const buf = new ArrayBuffer(84 + (50 * f.length) / 3),
    view = new DataView(buf);
  view.setUint32(80, f.length / 3, true);
  let p = 84;
  function write(x) {
    view.setFloat32(p, x, true);
    p += 4;
  }
  for (let i = 0; i < f.length; i += 3) {
    const a = f[i] * 3,
      b = f[i + 1] * 3,
      c = f[i + 2] * 3;
    const x = v[b] - v[a],
      y = v[b + 1] - v[a + 1],
      z = v[b + 2] - v[a + 2];
    const u = v[c] - v[a],
      w = v[c + 1] - v[a + 1],
      h = v[c + 2] - v[a + 2];
    const nx = y * h - z * w,
      ny = z * u - x * h,
      nz = x * w - y * u;
    const length = Math.hypot(nx, ny, nz) || 1;
    write(nx / length);
    write(ny / length);
    write(nz / length);
    for (const j of [a, b, c]) {
      write(v[j]);
      write(v[j + 1]);
      write(v[j + 2]);
    }
    p += 2;
  }
  return buf;
}

function plateCenter(settings) {
  const corners = (settings.printable_area ?? []).map((p) => p.split('x').map(Number));
  if (!corners.length || corners.some((v) => v.length !== 2 || !v.every(Number.isFinite))) return [0, 0];
  return [0, 1].map(
    (i) => (Math.min(...corners.map((p) => p[i])) + Math.max(...corners.map((p) => p[i]))) / 2,
  );
}
export function threeMF({ verts: v, faces: f, colors }, project = false, texture = null) {
  if (texture && project) throw Error('Choose either a filament project or embedded textures.');
  const maps = texture && textureResources(texture, f.length);
  // Standard Materials and Properties extension. Keep a single welded mesh
  // and give all three corners of each face the same sRGB property.
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"',
  ];
  const ids = new Map();
  if (project) {
    if (!colors || colors.length !== f.length / 3)
      throw Error('Choose Filaments to create a painted project.');
    for (const c of colors) {
      const index = project.colors.indexOf(c);
      if (index === -1) throw Error('Match the model to your slicer project again after recolouring.');
      ids.set(c, index);
    }
    xml.push(
      ' xmlns:BambuStudio="http://schemas.bambulab.com/package/2021"><metadata name="Application">' +
        project.app +
        '</metadata><metadata name="BambuStudio:3mfVersion">1</metadata><metadata name="Designer">Runeform</metadata><metadata name="Description">Filament project generated by Runeform</metadata><resources><object id="1" type="model">',
    );
  } else if (maps) {
    xml.push(
      ' xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02"><resources>',
      maps.xml,
      '<object id="1" type="model" pid="2" pindex="0">',
    );
  } else if (colors) {
    if (colors.length !== f.length / 3) throw Error('Missing face colours.');
    xml.push(
      ' xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02"><resources><m:colorgroup id="2">',
    );
    for (const c of colors)
      if (!ids.has(c)) {
        ids.set(c, ids.size);
        xml.push('<m:color color="#' + c.toString(16).padStart(6, '0').toUpperCase() + '"/>');
      }
    xml.push('</m:colorgroup><object id="1" type="model" pid="2" pindex="0">');
  } else xml.push('><resources><object id="1" type="model">');
  xml.push('<mesh><vertices>');
  for (let i = 0; i < v.length; i += 3)
    xml.push('<vertex x="' + v[i] + '" y="' + v[i + 1] + '" z="' + v[i + 2] + '"/>');
  xml.push('</vertices><triangles>');
  for (let i = 0; i < f.length; i += 3) {
    const id = colors && ids.get(colors[i / 3]);
    const paint = maps
      ? maps.face(i)
      : project
        ? ` paint_color="${paintCode(id + 1)}"`
        : colors
          ? ` pid="2" p1="${id}" p2="${id}" p3="${id}"`
          : '';
    xml.push(`<triangle v1="${f[i]}" v2="${f[i + 1]}" v3="${f[i + 2]}"${paint}/>`);
  }
  const move = project
    ? ' transform="1 0 0 0 1 0 0 0 1 ' + plateCenter(project.settings).join(' ') + ' 0"'
    : '';
  xml.push('</triangles></mesh></object></resources><build><item objectid="1"' + move + '/></build></model>');
  return zipSync(
    {
      ...(project ? projectMetadata(project, f.length / 3) : maps?.files),
      '[Content_Types].xml': strToU8(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>' +
          (maps ? '<Default Extension="png" ContentType="image/png"/>' : '') +
          '</Types>',
      ),
      '_rels/.rels': strToU8(
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
      ),
      '3D/3dmodel.model': strToU8(xml.join('')),
    },
    { level: 4 },
  );
}

// Some cache meshes contain fully transparent marker triangles. Keep indices
// aligned across geometry and colours when hiding them.
export function withoutMarkers(part) {
  if (!part.visible || !part.markers?.length) return part;
  const skip = new Set(part.markers);
  function filter(input, stride) {
    const output = new input.constructor(input.length - stride * skip.size);
    for (let i = 0, k = 0; i < input.length; i += stride) {
      if (skip.has(i / stride)) continue;
      output.set(input.subarray(i, i + stride), k);
      k += stride;
    }
    return output;
  }
  return {
    ...part,
    xyz: filter(part.xyz, 9),
    colors: filter(part.colors, 1),
  };
}
