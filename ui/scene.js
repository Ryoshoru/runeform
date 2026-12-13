import { create, action, dialog } from './studio.js';
import { bounds } from './geometry.js';

export function arrangeScene(parts, commit) {
  const { box, content, notice } = dialog('Arrange scene');
  const draft = parts.map((p) => ({ ...p, offset: p.offset.slice() }));
  const groups = [...new Set(draft.filter((p) => p.visible).map((p) => p.group))].map((id) =>
    draft.filter((p) => p.group === id),
  );
  const selector = create('select');
  selector.setAttribute('aria-label', 'Scene object');
  selector.append(...groups.map((g, i) => new Option(i + 1 + ' · ' + g[0].owner, i)));
  const canvas = create('canvas');
  canvas.width = 660;
  canvas.height = 420;
  const ctx = canvas.getContext('2d');
  const tools = create('div', null, 'toolRow');
  function extent(group) {
    const poses = [];
    for (const p of group.filter((p) => p.visible)) {
      const c = Math.cos((p.angle * Math.PI) / 180) * p.factor,
        s = Math.sin((p.angle * Math.PI) / 180) * p.factor;
      const v = p.xyz;
      for (let i = 0; i < v.length; i += 3)
        poses.push(
          v[i] * c - v[i + 1] * s + p.offset[0],
          v[i] * s + v[i + 1] * c + p.offset[1],
          v[i + 2] * p.factor + p.offset[2],
        );
    }
    return bounds(poses);
  }
  function shift(g, x, y, z = 0) {
    for (const p of g) {
      p.offset[0] += x;
      p.offset[1] += y;
      p.offset[2] += z;
    }
  }
  let scale, cx, cy, handles, drag;
  function draw(fit = true) {
    const boxes = groups.map(extent);
    if (fit) {
      const { min, size } = bounds(boxes.flatMap((b) => [...b.min, ...b.max]));
      scale = Math.min(525 / Math.max(1, size[0]), 320 / Math.max(1, size[1]));
      cx = 330 - (min[0] + size[0] / 2) * scale;
      cy = 210 + (min[1] + size[1] / 2) * scale;
    }
    ctx.clearRect(0, 0, 660, 420);
    handles = boxes.map(({ min, max, size }, i) => {
      const x = cx + min[0] * scale,
        y = cy - max[1] * scale,
        w = size[0] * scale,
        h = size[1] * scale;
      const active = i === Number(selector.value);
      ctx.strokeStyle = active ? '#69e0c3' : '#889eb8';
      ctx.lineWidth = active ? 3 : 2;
      ctx.fillStyle = active ? '#69e0c322' : '#889eb81a';
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
      const center = [x + w / 2, y + h / 2];
      ctx.beginPath();
      ctx.arc(...center, 21, 0, Math.PI * 2);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fill();
      ctx.fillStyle = '#13262f';
      ctx.font = 'bold 22px Inter';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), ...center);
      return center;
    });
  }
  function at(e) {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) * 660) / r.width, ((e.clientY - r.top) * 420) / r.height];
  }
  canvas.onpointerdown = (e) => {
    const xy = at(e);
    const distances = handles.map(([x, y]) => Math.hypot(x - xy[0], y - xy[1]));
    if (Math.min(...distances) < 52) selector.value = distances.indexOf(Math.min(...distances));
    drag = xy;
    canvas.setPointerCapture(e.pointerId);
    draw(false);
  };
  canvas.onpointermove = (e) => {
    if (!drag) return;
    const xy = at(e);
    shift(groups[+selector.value], (xy[0] - drag[0]) / scale, (drag[1] - xy[1]) / scale);
    drag = xy;
    draw(false);
  };
  canvas.onpointerup = canvas.onpointercancel = () => {
    drag = null;
    draw();
  };
  selector.onchange = () => draw();
  function transform(factor, degrees) {
    const group = groups[+selector.value];
    const { min, size } = extent(group);
    const x = min[0] + size[0] / 2,
      y = min[1] + size[1] / 2;
    const c = factor * Math.cos((degrees * Math.PI) / 180),
      s = factor * Math.sin((degrees * Math.PI) / 180);
    if (group.some((p) => p.factor * factor > 100 || p.factor * factor < 0.001)) return;
    for (const p of group) {
      const [a, b, z] = p.offset;
      p.offset = [
        x + (a - x) * c - (b - y) * s,
        y + (a - x) * s + (b - y) * c,
        min[2] + (z - min[2]) * factor,
      ];
      p.angle = (p.angle + degrees) % 360;
      p.factor *= factor;
    }
    draw();
  }
  tools.append(
    action('Line up', () => {
      let x = 0;
      for (const group of groups) {
        const { min, size } = extent(group);
        shift(group, x - min[0], -min[1] - size[1] / 2, -min[2]);
        x += size[0] * 1.12;
      }
      draw();
    }),
    action('Ground all', () => {
      for (const g of groups) shift(g, 0, 0, -extent(g).min[2]);
      draw();
    }),
    action('↶ 15°', () => transform(1, -15)),
    action('↷ 15°', () => transform(1, 15)),
    action('Smaller', () => transform(0.9, 0)),
    action('Larger', () => transform(1 / 0.9, 0)),
  );
  canvas.className = 'sceneMap';
  const option = create('label', null, 'toggle');
  const connect = create('input');
  connect.type = 'checkbox';
  connect.checked = true;
  option.append(connect, 'Connect on a display base for FDM and SLA');
  content.append(
    selector,
    canvas,
    tools,
    option,
    action(
      'Apply layout',
      () => {
        box.close();
        commit(draft, connect.checked);
      },
      'tool primary',
    ),
  );
  notice.textContent =
    'Drag a numbered group from above. Line up separates figures and puts their feet on the ground.';
  draw();
}
