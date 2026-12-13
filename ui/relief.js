// All distances are in mm. Sample the same field on the crown and on the
// unfolded wall so grooves continue over the shoulder and meet at the seam.
const clamp = (t) => Math.min(1, Math.max(0, t));
const ease = (t) => {
  t = clamp(t);
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;
const fract = (x) => x - Math.floor(x);
const edge = (x) => Math.abs(fract(x + 0.5) - 0.5);

export function relief(surface, seed = 0) {
  function hash(x, y) {
    let h = Math.imul(x, 1597334677) ^ Math.imul(y, 3812015801) ^ Math.imul(seed + 31, 1103515245);
    h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
    h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function noise(x, y) {
    const i = Math.floor(x),
      j = Math.floor(y),
      u = ease(x - i),
      v = ease(y - j);
    return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v);
  }
  // Nearest two jittered sites give a continuous network of mortar lines.
  function cells(x, y, jitter) {
    let first = Infinity,
      second = Infinity,
      tag = 0;
    for (let i = Math.floor(x) - 1; i <= Math.floor(x) + 1; i++)
      for (let j = Math.floor(y) - 1; j <= Math.floor(y) + 1; j++) {
        const dx = x - i - 0.5 - (hash(i, j) - 0.5) * jitter,
          dy = y - j - 0.5 - (hash(i + 33, j) - 0.5) * jitter;
        const d = dx * dx + dy * dy;
        if (d < first) {
          second = first;
          first = d;
          tag = hash(i, j - 26);
        } else if (d < second) second = d;
      }
    return [Math.sqrt(second) - Math.sqrt(first), Math.sqrt(first), tag];
  }
  const angle = (hash(2, 4) - 0.5) * 0.8,
    co = Math.cos(angle),
    si = Math.sin(angle);
  const sx = hash(1, 2) * 18,
    sy = hash(3, 5) * 18;
  return function sample(p, q) {
    const x = p * co - q * si + sx,
      y = p * si + q * co + sy;
    const fine = noise(x * 1.35, y * 1.35),
      roll = noise(x * 0.23, y * 0.23);
    if (surface === 'sand') {
      const ripple = 0.5 + 0.5 * Math.cos(y * 1.57 + 3.8 * noise(x * 0.11, y * 0.15) + 0.15 * x);
      return 0.06 + 0.42 * ripple ** 1.65 + 0.22 * roll + 0.09 * fine;
    }
    if (surface === 'grass') {
      const [gap, r, t] = cells((x + 0.38 * roll) / 1.9, (y + x * 0.34) / 1.36, 0.91);
      const tuft = (1 - ease(r * 1.88)) * (0.5 + 0.45 * t);
      return 0.04 + 0.31 * roll + 0.67 * tuft + 0.18 * fine + 0.09 * gap;
    }
    if (surface === 'dungeon' || surface === 'timber') {
      const wood = surface === 'timber',
        a = wood ? 17 : 8.6,
        b = wood ? 4.1 : 6.5;
      const v = y / b,
        row = Math.floor(v),
        u = x / a + 0.5 * (row % 2) + 0.18 * hash(41, row);
      const d = Math.min(edge(u) * a, edge(v) * b, (edge(u) * a + edge(v) * b) * 0.68);
      const tag = hash(Math.floor(u), row);
      const grain = 0.5 + 0.5 * Math.sin(6 * y + 6 * noise(x * 0.13, y * 0.71));
      const nail = wood && Math.abs(edge(u) * a - 1.04) < 0.43 && Math.abs(edge(v) * b - 1.05) < 0.44;
      const bevel = ease((d - 0.09 - (wood ? 0 : 0.26 * fine)) / (wood ? 0.43 : 0.7));
      return (
        0.045 +
        bevel * (0.49 + 0.18 * tag + (wood ? 0.16 * grain : 0.15 * roll + 0.1 * fine) - (nail ? 0.35 : 0))
      );
    }
    if (surface === 'temple') {
      const r = Math.hypot(p, q),
        ring = Math.floor(r / 5.6);
      const sectors = Math.max(1, ring * 5 + 2);
      const band = edge(r / 5.6) * 5.6;
      const u = (Math.atan2(q, p) * sectors) / (2 * Math.PI) + hash(ring, 12);
      const join = ring === 0 ? 10 : (edge(u) * r * 2 * Math.PI) / sectors;
      const ridge = ring % 2 === 1 ? 0.22 * ease((0.63 - Math.abs(band - 1.24)) / 0.45) : 0;
      const centre = 0.23 * ease((0.75 - Math.abs(r - 3.1)) / 0.52);
      return (
        0.05 +
        ease((Math.min(ring ? band : 5.6 - r, join) - 0.12) / 0.56) * (0.57 + 0.11 * fine + ridge + centre)
      );
    }
    if (surface === 'cobbles') {
      const [gap, r, t] = cells((x + 0.6 * roll) / 4.3, (y + 0.7 * roll) / 3.7, 0.74);
      return 0.045 + ease((gap - 0.045) / 0.33) * (0.54 + 0.24 * t + 0.24 * (1 - r) + 0.06 * fine);
    }
    if (surface === 'lava') {
      const [gap, , t] = cells(
        (x + 1.9 * roll + 0.33 * fine) / 7.6,
        (y + 1.6 * noise(y * 0.21, x * 0.21) + 0.32 * fine) / 6.7,
        0.94,
      );
      return 0.035 + ease((gap - 0.103) / 0.18) * (0.51 + 0.28 * t + 0.16 * roll + 0.11 * fine);
    }
    if (surface === 'rock') {
      const [gap, r, t] = cells((x + roll + 0.23 * fine) / 6.8, (y - 0.35 * x + roll) / 4.6, 0.96);
      const shelf = 0.48 * t + 0.34 * roll + 0.14 * fine + 0.16 * (1 - r);
      return 0.04 + ease((gap - 0.035) / 0.24) * (0.14 + 0.24 * Math.floor(shelf * 3) + 0.19 * shelf);
    }
    return 0;
  };
}
