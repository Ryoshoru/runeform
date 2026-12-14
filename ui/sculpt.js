// Store centres relative to the footprint. Heights and radii are mm.
export function validHills(hills) {
  return (
    Array.isArray(hills) &&
    hills.length <= 32 &&
    hills.every(
      (h) =>
        Array.isArray(h) &&
        h.length === 4 &&
        h.every(Number.isFinite) &&
        Math.abs(h[0]) <= 1 &&
        Math.abs(h[1]) <= 1 &&
        h[2] >= 2 &&
        h[2] <= 20 &&
        h[3] >= 0.25 &&
        h[3] <= 5,
    )
  );
}

export function sculptField(hills, a, b) {
  if (!validHills(hills)) throw Error('Invalid terrain brush settings.');
  const stamps = hills.map(([u, v, r, h]) => [a * u, b * v, r * r, h]);
  return (x, y, edge) => {
    let rise = 0;
    for (const [cx, cy, r2, h] of stamps) {
      const t = 1 - ((x - cx) ** 2 + (y - cy) ** 2) / r2;
      if (t > 0) rise += h * t * t;
    }
    const f = Math.min(1, Math.max(0, edge / 1.5));
    return Math.min(6, rise) * f * f * (3 - 2 * f);
  };
}

export function editHills({ a, b, round, feet }, saved, apply) {
  const $ = (id) => document.getElementById(id);
  const dialog = $('sculptDialog'),
    canvas = $('sculptMap'),
    ctx = canvas.getContext('2d');
  const radius = $('hillRadius'),
    height = $('hillHeight');
  const mid = canvas.width / 2,
    scale = (mid - 8) / Math.max(a, b);
  let draft = saved.slice(),
    pointer;
  const X = (u) => mid + u * a * scale,
    Y = (v) => mid - v * b * scale;
  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.beginPath();
    if (round) ctx.ellipse(mid, mid, a * scale, b * scale, 0, 0, Math.PI * 2);
    else ctx.rect(X(-1), Y(1), 2 * a * scale, 2 * b * scale);
    ctx.fillStyle = '#333f47';
    ctx.fill();
    ctx.strokeStyle = '#91a5b0';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.clip();
    ctx.strokeStyle = '#ffffff18';
    for (let i = -1; i <= 1; i += 0.25) {
      ctx.beginPath();
      ctx.moveTo(X(i), 0);
      ctx.lineTo(X(i), mid * 2);
      ctx.moveTo(0, Y(i));
      ctx.lineTo(mid * 2, Y(i));
      ctx.stroke();
    }
    for (const [u, v, r, h] of draft) {
      const g = ctx.createRadialGradient(X(u), Y(v), 0, X(u), Y(v), r * scale);
      g.addColorStop(0, 'rgba(255,215,132,' + (0.35 + h * 0.13) + ')');
      g.addColorStop(1, '#ffb64000');
      ctx.fillStyle = g;
      ctx.fillRect(X(u) - r * scale, Y(v) - r * scale, 2 * r * scale, 2 * r * scale);
    }
    ctx.fillStyle = '#81ddd8';
    for (const [u, v, r] of feet) {
      ctx.beginPath();
      ctx.arc(X(u), Y(v), Math.max(3, r * scale), 0, Math.PI * 2);
      ctx.fill();
    }
    if (pointer) {
      ctx.strokeStyle = '#fff';
      ctx.beginPath();
      ctx.arc(X(pointer[0]), Y(pointer[1]), +radius.value * scale, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    $('hillRadiusText').textContent = radius.value + ' mm';
    $('hillHeightText').textContent = height.value + ' mm';
    $('hillUndo').disabled = $('hillClear').disabled = !draft.length;
    $('hillCount').textContent = draft.length + ' / 32';
  }
  function locate(e) {
    const rect = canvas.getBoundingClientRect();
    const u = (((e.clientX - rect.left) * canvas.width) / rect.width - mid) / (scale * a);
    const v = (mid - ((e.clientY - rect.top) * canvas.height) / rect.height) / (scale * b);
    return (round ? Math.hypot(u, v) : Math.max(Math.abs(u), Math.abs(v))) < 1 ? [u, v] : null;
  }
  canvas.onpointermove = (e) => {
    pointer = locate(e);
    draw();
  };
  canvas.onpointerleave = () => {
    pointer = null;
    draw();
  };
  function stamp() {
    if (pointer && draft.length < 32) draft.push([...pointer, +radius.value, +height.value]);
    draw();
  }
  canvas.onclick = (e) => {
    pointer = locate(e);
    stamp();
  };
  canvas.onkeydown = (e) => {
    const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowDown: [0, -1], ArrowUp: [0, 1] };
    const delta = directions[e.key];
    if (!delta && e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    pointer ??= [0, 0];
    if (!delta) {
      if (!e.repeat) stamp();
      return;
    }
    const step = e.shiftKey ? 0.15 : 0.04;
    const u = pointer[0] + delta[0] * step,
      v = pointer[1] + delta[1] * step;
    if ((round ? Math.hypot(u, v) : Math.max(Math.abs(u), Math.abs(v))) < 1) pointer = [u, v];
    draw();
  };
  radius.oninput = height.oninput = draw;
  $('hillUndo').onclick = () => {
    draft.pop();
    draw();
  };
  $('hillClear').onclick = () => {
    draft = [];
    draw();
  };
  $('hillApply').onclick = () => {
    dialog.close();
    if (JSON.stringify(saved) !== JSON.stringify(draft)) apply(draft);
  };
  draw();
  dialog.showModal();
}
