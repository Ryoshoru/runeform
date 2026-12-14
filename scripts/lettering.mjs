import { openSync } from 'fontkit';

// Convert the same Latin Inter subset we serve to the UI. Keep the font
// parser out of the browser and the worker. One unit is 1/2048 em.
export function letterOutlines() {
  const font = openSync('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2');
  const table = {};
  for (const code of font.characterSet) {
    const glyph = font.glyphForCodePoint(code);
    const paths = [];
    let line;
    for (const { command, args } of glyph.path.commands) {
      if (command === 'moveTo') {
        line = [args];
        paths.push(line);
      } else if (command === 'lineTo') line.push(args);
      else if (command === 'quadraticCurveTo') {
        const [x, y] = line.at(-1),
          [cx, cy, u, v] = args;
        // The middle of a quadratic is the furthest point from its
        // linear interpolation. Limit chord error to 3 font units.
        const n = Math.ceil(Math.sqrt(Math.hypot(x - 2 * cx + u, y - 2 * cy + v) / 12));
        for (let i = 1; i < n; i++) {
          const t = i / n,
            s = 1 - t;
          line.push([
            Math.round(s * s * x + 2 * s * t * cx + t * t * u),
            Math.round(s * s * y + 2 * s * t * cy + t * t * v),
          ]);
        }
        line.push([u, v]);
      } else if (command !== 'closePath') throw Error('Unsupported Inter path: ' + command);
    }
    // TrueType outer paths run clockwise. Manifold expects anticlockwise.
    table[String.fromCodePoint(code)] = [glyph.advanceWidth, paths.map((path) => path.reverse())];
  }
  return table;
}
