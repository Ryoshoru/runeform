import { PaintLayer, paintSurface, meshKey } from './strokes.js';

export function painter(view, refresh, beforePaint) {
  const $ = (id) => document.getElementById(id);
  const canvas = $('view').querySelector('canvas');
  let saved,
    surface,
    key,
    layer,
    colors,
    automatic,
    palette,
    ink = 0,
    active = false,
    drawing = false;
  const layers = new Map();
  const hex = (c) => '#' + c.toString(16).padStart(6, '0');
  function info() {
    const other = [...layers.values()].some((l) => l !== layer && l.count);
    $('layerNote').hidden = !layer?.count && !other;
    $('layerNote').textContent = layer?.count
      ? 'Custom paint on this surface. Export before changing model.'
      : 'Other paint layers are hidden in this setup.';
    $('undo').disabled = !layer?.undo.length;
    $('redo').disabled = !layer?.redo.length;
    $('clearPaint').disabled = !layer?.count;
    $('brushHint').textContent =
      (layer?.count || 0).toLocaleString('en-US') + ' faces painted · Alt + drag to orbit · Esc to finish';
  }
  function toggle(on) {
    if (on && ($('brush').disabled || !layer)) return;
    if (active === on) return;
    if (on) beforePaint();
    if (drawing) finish();
    active = on;
    $('cursor').hidden = true;
    $('brush').classList.toggle('on', active);
    $('paintTools').hidden = !active;
    $('view').classList.toggle('painting', active);
    if ($('textures').checked && !$('textureControls').hidden) refresh();
    info();
  }
  function tools() {
    $('brushSize').hidden = $('tool').value === 'fill';
    $('inks').hidden = !palette || $('tool').value === 'erase';
    $('ink').hidden = !!palette || $('tool').value === 'erase';
    $('inks').replaceChildren(
      ...(palette || []).map((c, i) => {
        const b = document.createElement('button');
        b.title = 'Paint with colour ' + (i + 1) + ' · ' + hex(c);
        b.setAttribute('aria-label', 'Paint with colour ' + (i + 1));
        b.style.backgroundColor = hex(c);
        b.classList.toggle('selected', ink === i);
        b.onclick = () => {
          ink = i;
          tools();
        };
        return b;
      }),
    );
    info();
  }
  function history(from, to) {
    if (!drawing && layer) {
      layer.swap(from, to);
      refresh();
    }
  }
  $('undo').onclick = () => history('undo', 'redo');
  $('redo').onclick = () => history('redo', 'undo');
  $('clearPaint').onclick = () => {
    layer.clear();
    refresh();
  };
  $('brush').onclick = () => toggle(!active);
  $('closeBrush').onclick = () => toggle(false);
  $('tool').onchange = tools;
  document.addEventListener('keydown', (e) => {
    if (
      document.querySelector('dialog[open]') ||
      document.body.classList.contains('poseEditing') ||
      document.body.classList.contains('animating')
    )
      return;
    if (active && e.key === 'Escape') {
      toggle(false);
      return;
    }
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === 'b' && !e.ctrlKey && !e.metaKey && !e.repeat) toggle(!active);
    if (!active) return;

    if ((e.ctrlKey || e.metaKey) && ['y', 'z'].includes(k)) {
      e.preventDefault();
      if (k === 'y' || e.shiftKey) $('redo').click();
      else $('undo').click();
    }
  });
  let last;
  const diameter = () => Math.min(250, Math.max(0.2, Number($('diameter').value)));
  $('diameter').onchange = () => {
    $('diameter').value = diameter();
  };
  function dab(e) {
    const hit = view.pick(e.clientX, e.clientY);
    if (!hit) return;
    const tool = $('tool').value;
    const radius = diameter() / 2;
    const value = tool === 'erase' ? -1 : palette ? ink : parseInt($('ink').value.slice(1), 16);
    const face = view.sourceFace(hit.faceIndex);
    const target = colors[face];
    const changed = [];
    surface(face, hit.point, radius, tool === 'fill' ? (i) => colors[i] === target : null, (i) => {
      if (layer.set(i, value)) {
        colors[i] = value < 0 ? automatic[i] : palette ? palette[value] : value;
        changed.push(i);
      }
    });
    if (changed.length) view.retouch(changed, colors);
  }
  function finish() {
    if (!drawing) return;
    drawing = false;
    layer.finish();
    refresh();
  }
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (!active || e.button !== 0 || e.altKey || !e.isPrimary) return;
      e.stopImmediatePropagation();
      canvas.setPointerCapture(e.pointerId);
      drawing = true;
      last = e;
      layer.begin();
      dab(e);
    },
    true,
  );
  canvas.addEventListener('pointerleave', () => {
    $('cursor').hidden = true;
  });
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (active) {
        const cursor = $('cursor'),
          box = canvas.getBoundingClientRect();
        cursor.hidden = e.altKey || $('tool').value === 'fill';
        cursor.style.left = e.clientX - box.left + 'px';
        cursor.style.top = e.clientY - box.top + 'px';
        cursor.style.width = cursor.style.height = Math.max(4, diameter() * view.pixelsPerMm()) + 'px';
      }
      if (!drawing || !e.isPrimary) return;
      e.stopImmediatePropagation();
      if ($('tool').value === 'fill') return;
      const dx = e.clientX - last.clientX,
        dy = e.clientY - last.clientY;
      const n = Math.min(
        20,
        Math.max(1, Math.ceil(Math.hypot(dx, dy) / Math.max(1, diameter() * view.pixelsPerMm() * 0.4))),
      );
      for (let i = 1; i <= n; i++)
        dab({ clientX: last.clientX + (dx * i) / n, clientY: last.clientY + (dy * i) / n });
      last = e;
    },
    true,
  );
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    canvas.addEventListener(type, finish, true);
  return {
    stop: () => toggle(false),
    clear: () => {
      saved = surface = key = layer = colors = automatic = palette = null;
      layers.clear();
    },
    get key() {
      return key;
    },
    save() {
      if (!layer?.count) return null;
      const values = [];
      layer.values.forEach((v, i) => {
        if (v >= 0) values.push(i, v);
      });
      return values;
    },
    restore(values) {
      saved = values;
    },
    mesh(data) {
      key = meshKey(data);
      surface = paintSurface(data);
    },
    apply(input, swatches) {
      if (!input) {
        toggle(false);
        layer = null;
        info();
        return null;
      }
      automatic = input;
      palette = swatches;
      ink = Math.min(ink, (palette?.length || 1) - 1);
      const id = key + '/' + (swatches?.length || 'full');
      layer = layers.get(id) ?? new PaintLayer(input.length);
      if (saved) {
        for (let i = 0; i < saved.length; i += 2) {
          const index = saved[i],
            value = saved[i + 1];
          if (
            Number.isInteger(index) &&
            index >= 0 &&
            index < input.length &&
            Number.isInteger(value) &&
            value >= 0 &&
            value < (palette?.length ?? 16777216)
          )
            layer.write(index, value);
        }
        saved = null;
      }
      layers.delete(id);
      layers.set(id, layer);
      if (layers.size > 6) layers.delete(layers.keys().next().value);
      colors = layer.apply(input, palette);
      tools();
      return colors;
    },
    get painted() {
      return layer?.count ? colors : undefined;
    },
  };
}
