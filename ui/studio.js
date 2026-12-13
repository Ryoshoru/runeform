import { timeline } from './timeline.js';
import { createElement, ArrowLeft, Check } from 'lucide';
import { poseView } from './poseView.js';
export const field = (id) => document.getElementById(id);
export function create(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
export function action(label, fn, cls = 'tool') {
  const b = create('button', label, cls);
  b.onclick = fn;
  return b;
}
export function stored(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem('runeform.' + key)) ?? fallback;
  } catch {
    return fallback;
  }
}
export function persist(key, value) {
  try {
    localStorage.setItem('runeform.' + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
export function dialog(title) {
  const box = field('studio');
  const bar = create('div', null, 'row studioBar');
  const close = action('Close', () => box.close());
  bar.append(create('h2', title), close);
  const content = create('div', null, 'studioBody');
  const notice = create('p', null, 'helper studioNotice');
  notice.setAttribute('role', 'status');
  box.replaceChildren(bar, content, notice);
  box.showModal();
  return { box, content, notice, active: () => content.isConnected && box.open };
}

// A small orthographic thumbnail renderer. Input is cache triangles in Z-up
// coordinates. Draw back to front and expose projection for joint picking.
export function miniature(canvas, parts, source = parts, side = 0) {
  const w = canvas.width,
    h = canvas.height,
    ctx = canvas.getContext('2d');
  const angle = [0, Math.PI / 2, 0.55][side],
    cs = Math.cos(angle),
    sn = Math.sin(angle);
  const project = (x, y, z) => [
    x * cs - y * sn,
    -z - (side === 2 ? (x * sn + y * cs) * 0.28 : 0),
    x * sn + y * cs,
  ];
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  const triangles = [];
  for (const [k, p] of parts.entries()) {
    if (p.visible === false) continue;
    const v = p.xyz;
    const colors = source[k]?.colors;
    for (let i = 0; i < v.length; i += 9) {
      const t = [];
      for (let j = i; j < i + 9; j += 3) {
        const q = project(v[j], v[j + 1], v[j + 2]);
        left = Math.min(left, q[0]);
        right = Math.max(right, q[0]);
        top = Math.min(top, q[1]);
        bottom = Math.max(bottom, q[1]);
        t.push(q);
      }
      triangles.push([t[0][2] + t[1][2] + t[2][2], t, p.override ?? colors?.[i / 9] ?? 0x91acbc]);
    }
  }
  const scale = 0.88 * Math.min(w / Math.max(1, right - left), h / Math.max(1, bottom - top));
  const x = w / 2 - ((right + left) * scale) / 2,
    y = h / 2 - ((bottom + top) * scale) / 2;
  ctx.clearRect(0, 0, w, h);
  ctx.lineWidth = 0.7;
  for (const [, t, c] of triangles.sort((a, b) => b[0] - a[0])) {
    ctx.beginPath();
    for (const p of t) ctx.lineTo(x + p[0] * scale, y + p[1] * scale);
    ctx.closePath();
    ctx.strokeStyle = ctx.fillStyle = '#' + c.toString(16).padStart(6, '0');
    ctx.fill();
    ctx.stroke();
  }
  return {
    scale,
    point: (xyz) => {
      const [a, b] = project(...xyz);
      return [x + a * scale, y + b * scale];
    },
  };
}
export function thumbnail(parts, source, width = 140, height = 120) {
  const canvas = create('canvas');
  canvas.width = width;
  canvas.height = height;
  miniature(canvas, parts, source, 2);
  return canvas;
}

function poseWorkspace(model) {
  const box = document.querySelector('main');
  const content = create('div', null, 'ikStudio');
  const notice = create('p', null, 'helper studioNotice');
  notice.setAttribute('role', 'status');
  const bar = create('div', null, 'row ikBar');
  const back = action('Cancel', () => close());
  back.prepend(createElement(ArrowLeft));
  const heading = create('div', null, 'ikHeading');
  heading.append(create('div', 'Pose studio', 'caption'), create('h2', model.name));
  bar.append(heading, back);
  content.append(bar);
  const stage = create('div', null, 'ikStage');
  stage.tabIndex = -1;
  field('right').append(content);
  field('stage').append(stage);
  document.body.classList.add('poseEditing');
  const active = () => content.isConnected;
  const escape = (e) => {
    if (e.key === 'Escape' && !document.querySelector('dialog[open]')) close();
  };
  document.addEventListener('keydown', escape);
  stage.focus();
  function close() {
    if (!active()) return;
    document.removeEventListener('keydown', escape);
    content.dispatchEvent(new Event('leave'));
    stage.remove();
    content.remove();
    document.body.classList.remove('poseEditing');
    field('poseStudio').focus({ preventScroll: true });
  }
  return { box, content, notice, active, stage, close };
}

export function posing(model, state, apply, options, getClip) {
  const desktop = !document.body.classList.contains('compact');
  const workspace = desktop ? poseWorkspace(model) : dialog('Pose studio');
  const { content, box, notice, active } = workspace;
  const close = desktop ? workspace.close : () => box.close();
  const key =
    'poses.' +
    field('source').value +
    '.' +
    model.kind +
    '.' +
    (model.kind === 'player' ? 'player' : model.id);
  const fav = stored(key, []);
  const selector = create('select');
  selector.setAttribute('aria-label', 'Animation');
  const strip = create('div', null, 'poseStrip');
  const editor = create('div', null, 'rigEditor');
  const library = create('div', null, 'toolRow');
  const tools = create('div', null, 'toolRow');
  let view, again, player;
  const panel = create('div', null, 'ikPanel');
  const stage = workspace.stage ?? create('div');
  if (desktop) {
    const row = create('div', null, 'poseTimeline');
    const play = create('button', null, 'icon');
    const input = create('input');
    input.type = 'range';
    input.min = 0;
    input.max = 100;
    input.step = 0.1;
    input.setAttribute('aria-label', 'Animation position');
    const output = create('output', '35%');
    row.append(play, input, output);
    player = timeline({
      play,
      input,
      output,
      preview(clip, time) {
        previewing(true);
        view.showFrame(clip.sample(time, edits));
      },
      finish(percent) {
        frame = percent;
        draw();
      },
      error(e) {
        previewing(false);
        notice.textContent = e.message;
        draw();
      },
    });
    content.append(panel, notice, tools);
    tools.classList.add('ikActions');
    panel.append(create('h3', 'Animation'), selector, row, strip);
    row.inert = true;
  } else content.append(selector, strip, editor, tools, library);
  function previewing(on) {
    if (!desktop) return;
    for (const element of [tools, selector, strip, library, panel.querySelector('.ikControls')])
      element.inert = on;
    stage.classList.toggle('ikPlaying', on);
  }
  let frame = state.percent,
    edits = structuredClone(state.edit ?? {}),
    selection,
    side = 0,
    version = 0,
    sequence;
  const frames = new Map();
  let series = 0;
  if (desktop) {
    try {
      view = poseView(stage, panel, box, create, action, (studio) => {
        edits.studio = studio;
      });
      content.addEventListener(
        'leave',
        () => {
          player.cancel();
          view.dispose();
        },
        { once: true },
      );
      panel.append(library);
    } catch (error) {
      notice.textContent = 'Cannot start the 3D editor. ' + error.message;
      return;
    }
  }
  async function sample(percent, edit = {}, live = false, includeJoints = false) {
    const clip = await getClip(model, sequence);
    // Detached thumbnails and the editor retain positions across subsequent
    // samples, while playback reuses one scratch buffer per part.
    const data = clip.sample(percent, edit, live, includeJoints);
    return { ...data, parts: data.parts.map((p) => ({ ...p, xyz: p.xyz.slice() })) };
  }
  async function draw() {
    const seq = ++version;
    if (desktop) {
      player.cancel();
      previewing(false);
      panel.querySelector('.poseTimeline').inert = true;
    }
    tools.inert = true;
    stage.inert = true;
    panel.querySelector('.ikControls')?.setAttribute('inert', '');
    notice.textContent = 'Sampling pose…';
    try {
      const data = await sample(frame, edits, desktop, !desktop);
      if (!active() || seq !== version) return;
      if (desktop) {
        const track = await getClip(model, sequence);
        if (!active() || seq !== version) return;
        view.load({ ...data, frame }, model.parts, edits.studio);
        player.set(track, frame);
        panel.querySelector('.poseTimeline').inert = false;
        again.hidden = !edits.rotations && !edits.goal;
        stage.inert = false;
        panel.querySelector('.ikControls').inert = false;
        const roots = data.controlRig.nodes.filter((n) => n.parent == null).length;
        notice.textContent =
          data.controlRig.type +
          ' · ' +
          data.controlRig.nodes.length +
          ' joints · ' +
          roots +
          (roots === 1 ? ' root' : ' roots');
        tools.inert = false;
        for (const b of strip.children) b.classList.toggle('chosen', Number(b.value) === frame);
        return;
      }
      const joints = data.joints;
      if (!joints.length) throw Error('No editable joints in this pose.');
      if (!joints.some((j) => j.id === selection)) selection = joints.find((j) => j.ik)?.id ?? joints[0].id;
      const canvas = create('canvas');
      canvas.width = 560;
      canvas.height = 360;
      const controls = create('div', null, 'jointControls');
      editor.replaceChildren(canvas, controls);
      const project = miniature(canvas, data.parts, model.parts, side);
      const ctx = canvas.getContext('2d');
      const coords = new Map(joints.map((j) => [j.id, project.point(j.xyz)]));
      const joint = joints.find((j) => j.id === selection);
      ctx.strokeStyle = '#8cddd377';
      ctx.lineWidth = 2;
      for (const j of joints)
        if (coords.has(j.parent)) {
          ctx.beginPath();
          ctx.moveTo(...coords.get(j.parent));
          ctx.lineTo(...coords.get(j.id));
          ctx.stroke();
        }
      for (const j of [...joints, joint]) {
        const chosen = j.id === selection;
        ctx.beginPath();
        ctx.arc(...coords.get(j.id), chosen ? 8 : 4, 0, Math.PI * 2);
        ctx.fillStyle = chosen ? '#ffae46' : '#63ebc6bb';
        ctx.fill();
      }
      const choose = create('select');
      choose.setAttribute('aria-label', 'Joint');
      choose.append(
        ...joints.map(
          (j) => new Option('Joint ' + j.id + (edits.rotations?.[j.id] ? ' · edited' : ''), j.id),
        ),
      );
      choose.value = selection;
      choose.onchange = () => {
        selection = Number(choose.value);
        draw();
      };
      controls.append(
        choose,
        action(side ? 'Show front' : 'Show side', () => {
          side = 1 - side;
          draw();
        }),
      );
      const angles = edits.rotations?.[selection] ?? [0, 0, 0];
      for (const [i, label] of ['X', 'Y', 'Z'].entries()) {
        const row = create('label', label, 'row');
        const range = create('input');
        range.type = 'range';
        range.min = -180;
        range.max = 180;
        range.value = angles[i];
        const value = create('output', angles[i] + '°');
        range.oninput = () => (value.textContent = range.value + '°');
        range.onchange = () => {
          edits.rotations ??= {};
          angles[i] = Number(range.value);
          edits.rotations[selection] = angles;
          draw();
        };
        row.append(range, value);
        controls.append(row);
      }
      const hint = edits.studio
        ? 'Desktop pose applied. Reset edits to start over here.'
        : joint.ik
          ? 'Drag the orange joint to bend its chain.'
          : 'Select a dot to rotate a joint.';
      controls.append(
        action('Reset edits', () => {
          edits = {};
          draw();
        }),
        create('p', hint, 'helper'),
      );
      const point = (e) => {
        const r = canvas.getBoundingClientRect();
        return [
          ((e.clientX - r.left) * canvas.width) / r.width,
          ((e.clientY - r.top) * canvas.height) / r.height,
        ];
      };
      let down;
      if (edits.studio) {
        choose.disabled = true;
        controls.querySelectorAll('input').forEach((el) => (el.disabled = true));
      }
      canvas.onpointerdown = (e) => {
        if (edits.studio) return;
        down = point(e);
        canvas.setPointerCapture(e.pointerId);
      };
      canvas.onpointercancel = () => (down = null);
      canvas.onpointerup = (e) => {
        if (!down) return;
        const [x, y] = point(e);
        const dist = (id) => Math.hypot(coords.get(id)[0] - down[0], coords.get(id)[1] - down[1]);
        const nearest =
          dist(selection) < 11 ? joint : joints.reduce((a, b) => (dist(a.id) < dist(b.id) ? a : b));
        if (dist(nearest.id) > 28) return;
        selection = nearest.id;
        if (nearest.ik && Math.hypot(x - down[0], y - down[1]) > 5) {
          const xyz = nearest.xyz.slice();
          xyz[side] += ((side ? -1 : 1) * (x - down[0])) / project.scale;
          xyz[2] -= (y - down[1]) / project.scale;
          edits.goal = { id: selection, xyz };
        }
        down = null;
        draw();
      };
      notice.textContent =
        'Frame ' +
        frame +
        '% · ' +
        (data.rig === 'skin' ? 'Skeletal rig' : 'Legacy pivots') +
        ' · ' +
        joints.length +
        ' joints';
      tools.inert = false;
      for (const b of strip.children) b.classList.toggle('chosen', Number(b.value) === frame);
    } catch (e) {
      if (version === seq) {
        notice.textContent = e.message;
        if (desktop && edits.studio)
          notice.append(
            ' ',
            action('Load unedited frame', () => {
              edits = {};
              draw();
            }),
          );
      }
    }
  }
  async function load(next, percent = 35, edit = {}) {
    sequence = selector.value = String(next);
    frame = percent;
    edits = structuredClone(edit);
    selection = null;
    const token = ++series;
    strip.replaceChildren();
    editor.replaceChildren();
    await draw();
    for (const f of [0, 20, 40, 60, 80, 100]) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      if (!active() || token !== series) return;
      try {
        const id = sequence + '/' + f;
        if (!frames.has(id)) {
          const d = await sample(f);
          frames.set(id, thumbnail(d.parts, model.parts));
        }
        if (!active() || token !== series) return;
        const b = action(f + '%', () => {
          frame = f;
          draw();
        });
        b.value = f;
        b.prepend(frames.get(id));
        b.classList.toggle('chosen', frame === f);
        strip.append(b);
      } catch {
        return;
      }
    }
  }
  function favorites() {
    library.replaceChildren();
    for (const [i, p] of fav.entries()) {
      if (![...selector.options].some((o) => o.value === p.sequence)) continue;
      const group = create('div', null, 'toolRow');
      group.append(
        action(p.label, () => load(p.sequence, p.percent, p.edit)),
        action('×', () => {
          fav.splice(i, 1);
          persist(key, fav);
          favorites();
        }),
      );
      library.append(group);
    }
  }
  tools.append(
    action(
      'Use pose',
      () => {
        close();
        apply({ sequence, percent: frame, edit: edits }, [...selector.options]);
      },
      'tool primary',
    ),
    action('Save favourite', () => {
      const label = selector.selectedOptions[0].text.split(' · ')[0] + ' ' + frame + '%';
      fav.unshift({ sequence, percent: frame, edit: structuredClone(edits), label });
      fav.length = Math.min(16, fav.length);
      if (!persist(key, fav)) notice.textContent = 'Could not save this pose locally.';
      favorites();
    }),
  );
  if (desktop) {
    tools.firstElementChild.prepend(createElement(Check));
    again = action('Clear mobile rotations', () => {
      edits = { studio: edits.studio };
      draw();
    });
    again.hidden = !state.edit?.rotations && !state.edit?.goal;
    panel.querySelector('.ikControls').append(again);
  }
  selector.onchange = () => load(selector.value);
  tools.inert = true;
  notice.textContent = 'Reading pose list…';
  selector.append(...options.map((p) => new Option(p.label + ' · ' + p.id, p.id)));
  favorites();
  load(state.sequence || options[0].id, state.percent, state.edit);
}

export function wardrobe(model, wear, query) {
  const { content, box, notice } = dialog('Try on equipment');
  const input = create('input');
  input.type = 'search';
  input.placeholder = 'Item name or ID';
  input.maxLength = 100;
  const list = create('div', null, 'toolRow');
  const items = model.wornItems ?? [];
  const use = (ids) => {
    box.close();
    wear(ids);
  };
  const controls = create('div', null, 'toolRow');
  for (const item of items)
    controls.append(action(item.name + ' ×', () => use(items.filter((i) => i !== item).map((i) => i.id))));
  content.append(
    create(
      'p',
      'Preview a different item in its worn slot. Changing equipment reloads the body and resets the pose, assembly and paint.',
      'helper',
    ),
    controls,
    input,
    list,
  );
  let seq = 0,
    timer;
  input.oninput = () => {
    clearTimeout(timer);
    const token = ++seq,
      q = input.value.trim();
    list.replaceChildren();
    if (!q) return;
    timer = setTimeout(async () => {
      notice.textContent = 'Looking for items…';
      try {
        const results = await query('search', { kind: 'item', q });
        if (token !== seq) return;
        for (const item of results.slice(0, 40))
          list.append(
            action(item.name + ' · ' + item.id, () =>
              use([...items.filter((i) => i.id !== item.id).map((i) => i.id), item.id]),
            ),
          );
        notice.textContent = results.length ? 'Choose a wearable item to preview.' : 'No items found.';
      } catch (e) {
        notice.textContent = e.message;
      }
    }, 250);
  };
}

export function browseGallery(entries, query, open) {
  const { content, notice, active } = dialog('Model gallery');
  const grid = create('div', null, 'gallery');
  content.append(grid);
  let page = 0,
    token = 0;
  const tools = create('div', null, 'toolRow');
  const prev = action('Previous', () => {
    page--;
    draw();
  });
  const next = action('Next', () => {
    page++;
    draw();
  });
  tools.append(prev, next);
  content.append(tools);
  async function draw() {
    const seq = ++token;
    prev.disabled = !page;
    next.disabled = (page + 1) * 6 >= entries.length;
    tools.hidden = entries.length <= 6;
    grid.replaceChildren();
    const tiles = entries.slice(page * 6, page * 6 + 6).map((entry) => {
      const tile = create('div');
      const b = action(entry.name, () => open(entry.id, 0));
      tile.append(b);
      grid.append(tile);
      return { entry, tile, b };
    });
    for (const { entry, tile, b } of tiles) {
      if (!active() || token !== seq) return;
      notice.textContent = 'Loading ' + entry.name + '…';
      try {
        const model = await query(entry.id, 0);
        if (!active() || token !== seq) return;
        b.prepend(thumbnail(model.parts, model.parts, 240, 170));
        if (model.choices.length > 1) {
          const select = create('select');
          select.setAttribute('aria-label', entry.name + ' variant');
          select.append(...model.choices.map((name, i) => new Option(name, i)));
          select.onchange = async () => {
            const variant = Number(select.value);
            try {
              b.disabled = select.disabled = true;
              const alt = await query(entry.id, variant);
              b.firstChild.replaceWith(thumbnail(alt.parts, alt.parts, 240, 170));
              b.onclick = () => open(entry.id, variant);
            } catch (e) {
              notice.textContent = e.message;
              select.value = select.dataset.last || '0';
            } finally {
              b.disabled = select.disabled = false;
              select.dataset.last = select.value;
            }
          };
          tile.append(select);
        }
      } catch {
        b.prepend(create('span', 'Preview unavailable · '));
      }
    }
    if (token === seq) notice.textContent = 'Choose a model to open it. Previews use sampled face colours.';
  }
  draw();
}
