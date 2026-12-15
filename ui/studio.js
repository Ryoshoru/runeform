import { timeline } from './timeline.js';
import { createElement, ArrowLeft, ArrowLeftRight, Check, ChevronDown } from 'lucide';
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
    if (p.visible === false || source[k]?.visible === false) continue;
    const v = p.xyz;
    const colors = source[k]?.colors;
    const hidden = new Set(p.markers ?? source[k]?.markers);
    for (let i = 0; i < v.length; i += 9) {
      if (hidden.has(i / 9)) continue;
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

export function poseWorkspace(model) {
  const box = document.querySelector('main');
  const content = create('div', null, 'ikStudio');
  const notice = create('p', null, 'helper studioNotice');
  notice.setAttribute('role', 'status');
  const bar = create('div', null, 'row ikBar');
  const back = action('Cancel', () => close());
  back.prepend(createElement(ArrowLeft));
  back.setAttribute('aria-label', 'Cancel');
  const heading = create('div', null, 'ikHeading');
  heading.append(create('div', 'Pose studio', 'caption'), create('h2', model.name));
  const tabs = create('div', null, 'ikTabs');
  const expand = action('', () => {
    document.body.classList.toggle('poseCollapsed');
    sync();
  });
  expand.append(createElement(ChevronDown));
  function sync() {
    const open = !document.body.classList.contains('poseCollapsed');
    expand.setAttribute('aria-label', open ? 'Expand viewport' : 'Show pose controls');
    expand.setAttribute('aria-expanded', String(open));
    for (const b of tabs.children) {
      const on = open && content.dataset.tab === b.value;
      b.classList.toggle('chosen', on);
      b.setAttribute('aria-pressed', String(on));
    }
  }
  for (const name of ['Objects', 'Motion', 'Joints']) {
    const b = action(name, () => {
      if (!workspace.switchTab(name)) return;
      content.dataset.tab = name;
      document.body.classList.remove('poseCollapsed');
      const panel = content.querySelector('.ikPanel');
      if (panel) panel.scrollTop = 0;
      sync();
    });
    if (name === 'Motion') {
      const mobile = create('span', name, 'compactTab'),
        desktop = create('span', 'Pose', 'desktopTab');
      b.replaceChildren(mobile, desktop);
    }
    b.value = name;
    tabs.append(b);
  }
  content.dataset.tab = 'Motion';
  expand.classList.add('ikCollapse');
  sync();
  bar.append(heading, expand, tabs, back);
  content.append(bar);
  const stage = create('div', null, 'ikStage');
  stage.tabIndex = -1;
  field('right').append(content);
  field('stage').append(stage);
  const resume = field('stage').viewport.pauseForPose();
  const inactive = [field('left'), field('projects'), field('cacheSource'), field('view')];
  for (const node of inactive) node.inert = true;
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
    workspace.cleanup?.();
    workspace.restoreCamera?.();
    for (const node of inactive) node.inert = false;
    stage.remove();
    content.remove();
    document.body.classList.remove('poseEditing', 'poseCollapsed');
    resume();
    field('poseStudio').focus({ preventScroll: true });
  }
  const workspace = { box, content, notice, active, stage, close, sync, tabs, bar, heading };
  return workspace;
}

// Cache only the six thumbnails for the last sequence on a loaded body.
// They are unedited reference frames, independent of the current IK pose.
const poseStrips = new WeakMap();
export function posing(model, state, apply, options, getClip, sourceParts, workspace) {
  const { content, box, notice, active } = workspace;
  const key =
    'poses.' +
    field('source').value +
    '.' +
    model.kind +
    '.' +
    (model.kind === 'player' ? 'player' : model.id);
  const fav = stored(key, []);
  const original = 'rest-' + options[0].id;
  const selector = create('select');
  selector.setAttribute('aria-label', 'Animation');
  const strip = create('div', null, 'poseStrip');
  const library = create('div', null, 'toolRow');
  const tools = create('div', null, 'toolRow');
  let view, again, player;
  const panel = create('div', null, 'ikPanel');
  const stage = workspace.stage;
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
      draw('change frame');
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
  function previewing(on) {
    for (const element of [tools, selector, strip, library, panel.querySelector('.ikControls')])
      element.inert = on;
    stage.classList.toggle('ikPlaying', on);
    content.querySelector('.ikTabs').inert = on;
    const actor = content.querySelector('.ikBar select');
    if (actor) actor.inert = on;
  }
  let frame = state.percent,
    edits = structuredClone(state.edit ?? {}),
    version = 0,
    sequence;
  let frames;
  let series = 0,
    previous;
  const owner = workspace.context.group[0].owner;
  // Store only the recipe and joint adjustments. Sampled meshes and clips
  // stay in the renderer and its existing bounded cache.
  function remember(label, joint) {
    const next = { sequence, percent: frame, edit: structuredClone(edits) };
    if (previous && label) workspace.context.recordPose(previous, next, label, joint);
    previous = next;
  }
  try {
    view = poseView(
      stage,
      panel,
      box,
      create,
      action,
      (studio, label, joint) => {
        edits.studio = studio;
        if (label) remember(label, joint);
      },
      workspace.context,
    );
    content.addEventListener(
      'leave',
      () => {
        player.cancel();
        for (const canvas of frames?.values() ?? []) canvas.remove();
        view.dispose();
      },
      { once: true },
    );
    stage.reportState = () => ({
      ...view.reportFrame(),
      pose: { sequence, percent: player.active ? Number(input.value) : frame, edit: edits },
      playing: player.active,
      tab: content.dataset.tab,
    });
    panel.append(library);
  } catch (error) {
    content.classList.add('ikError');
    notice.textContent = 'Cannot start the 3D editor. ' + error.message;
    return;
  }
  async function sample(percent, edit = {}, live = false) {
    const clip = await getClip(model, sequence);
    // Detached thumbnails and the editor retain positions across subsequent
    // samples, while playback reuses one scratch buffer per part.
    const data = clip.sample(percent, edit, live);
    return { ...data, parts: data.parts.map((p) => ({ ...p, xyz: p.xyz.slice() })) };
  }
  async function draw(label, joint) {
    const seq = ++version;
    player.cancel();
    previewing(false);
    panel.querySelector('.poseTimeline').inert = true;
    tools.inert = true;
    workspace.snapshot = null;
    stage.inert = true;
    workspace.tabs.inert = true;
    panel.querySelector('.ikControls')?.setAttribute('inert', '');
    content.classList.remove('ikError');
    notice.textContent = 'Sampling pose…';
    try {
      const data = await sample(frame, edits, true);
      if (!active() || seq !== version) return;
      const track = await getClip(model, sequence);
      if (!active() || seq !== version) return;
      view.load({ ...data, frame }, sourceParts, edits.studio, joint);
      remember(label, joint);
      player.set(sequence === original ? null : track, frame);
      panel.querySelector('.poseTimeline').inert = false;
      again.hidden = !edits.rotations && !edits.goal;
      stage.inert = false;
      workspace.tabs.inert = false;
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
      workspace.snapshot = () =>
        sequence === original && !edits.studio
          ? { state: { sequence: '', percent: 35 } }
          : { state: { sequence, percent: frame, edit: edits }, clip: track };
      for (const b of strip.children) b.classList.toggle('chosen', Number(b.value) === frame);
    } catch (e) {
      if (active() && version === seq) {
        workspace.tabs.inert = false;
        content.classList.add('ikError');
        notice.textContent = owner + ' · ' + e.message;
        if (edits.studio)
          notice.append(
            ' ',
            action('Load unedited frame', () => {
              edits = {};
              draw('clear pose edits');
            }),
          );
      }
    }
  }
  async function load(next, percent = 35, edit = {}, label, joint) {
    sequence = selector.value = String(next);
    row.hidden = strip.hidden = sequence === original;
    frame = percent;
    edits = structuredClone(edit);
    const token = ++series;
    const cached = poseStrips.get(model);
    const visible = sourceParts.map((p) => (p.visible === false ? 0 : 1)).join('');
    frames =
      cached?.appearance === workspace.context.appearance.key &&
      cached.sequence === sequence &&
      visible === cached.visible
        ? cached.frames
        : new Map();
    poseStrips.set(model, { sequence, visible, frames, appearance: workspace.context.appearance.key });
    strip.replaceChildren();
    await draw(label, joint);
    if (token !== series || sequence === original) return;
    for (const f of [0, 20, 40, 60, 80, 100]) {
      if (!active() || token !== series) return;
      try {
        if (!frames.has(f)) {
          // Give handles and input priority over painting the pose strip.
          await new Promise((resolve) => {
            if (window.requestIdleCallback) window.requestIdleCallback(resolve, { timeout: 350 });
            else requestAnimationFrame(resolve);
          });
          if (!active() || token !== series) return;
          const d = await sample(f);
          if (!active() || token !== series) return;
          frames.set(f, thumbnail(d.parts, sourceParts));
        }
        const b = action(f + '%', () => {
          frame = f;
          draw('change frame');
        });
        b.value = f;
        b.prepend(frames.get(f));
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
        action(p.label, () => load(p.sequence, p.percent, p.edit, 'apply favourite')),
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
    action(workspace.context.multi ? 'Apply scene' : 'Use pose', apply, 'tool primary'),
    action('Save favourite', () => {
      const label =
        sequence === original
          ? 'Custom pose'
          : selector.selectedOptions[0].text.split(' · ')[0] + ' ' + frame + '%';
      fav.unshift({ sequence, percent: frame, edit: structuredClone(edits), label });
      fav.length = Math.min(16, fav.length);
      if (!persist(key, fav)) notice.textContent = 'Could not save this pose locally.';
      favorites();
    }),
  );
  tools.firstElementChild.prepend(createElement(Check));
  again = action('Clear legacy rotations', () => {
    edits = { studio: edits.studio };
    draw('clear legacy rotations');
  });
  again.hidden = !state.edit?.rotations && !state.edit?.goal;
  panel.querySelector('.ikControls').append(again);
  selector.onchange = () =>
    load(selector.value, 35, {}, 'change animation to ' + selector.selectedOptions[0].text.split(' · ')[0]);
  tools.inert = true;
  notice.textContent = 'Reading pose list…';
  selector.append(
    new Option('Original', original),
    ...options.map((p) => new Option(p.label + ' · ' + p.id, p.id)),
  );
  favorites();
  workspace.dragging = () => view.dragging();
  workspace.recall = (saved, joint) => {
    const { studio, ...legacy } = edits;
    const { studio: pose, ...other } = saved.edit;
    if (
      sequence === saved.sequence &&
      frame === saved.percent &&
      JSON.stringify(legacy) === JSON.stringify(other)
    ) {
      view.restore(pose, joint);
      remember();
    } else load(saved.sequence, saved.percent, saved.edit, undefined, joint);
  };
  load(state.sequence || original, state.percent, state.edit, undefined, workspace.context.joint);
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
      'Preview a different item in its worn slot. Other figures keep their positions. Check the pose and paint after changing the body.',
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

export function browseGallery(kind, initial, query, open) {
  const { content, notice, active } = dialog('Model gallery');
  const grid = create('div', null, 'gallery');
  const tools = create('div', null, 'galleryTools');
  const category = create('select');
  category.setAttribute('aria-label', 'Gallery category');
  category.append(...Array.from(field('kinds').children, (b) => new Option(b.textContent, b.value)));
  category.value = kind;
  const input = create('input');
  input.type = 'search';
  input.placeholder = 'Name or ID';
  input.setAttribute('aria-label', 'Search by name or ID');
  input.maxLength = 100;
  input.value = initial;
  let page = 0,
    token = 0,
    timer;
  const count = create('span');
  count.setAttribute('role', 'status');
  const prev = action('Previous', () => draw(page - 1));
  const next = action('Next', () => draw(page + 1));
  tools.append(category, input, prev, count, next);
  content.append(tools, grid, notice);
  input.oninput = () => {
    clearTimeout(timer);
    token++;
    prev.disabled = next.disabled = true;
    timer = setTimeout(() => draw(0), 280);
  };
  category.onchange = () => {
    input.value = '';
    draw(0);
  };
  input.onkeydown = (e) => {
    if (e.key === 'Enter') draw(0);
    if (e.key === 'Escape') {
      e.preventDefault();
      field('studio').close();
    }
  };
  async function draw(n) {
    clearTimeout(timer);
    if (!active()) return;
    const seq = ++token;
    const stale = () => seq !== token || !active();
    const kind = category.value,
      q = input.value.trim();
    page = n;
    prev.disabled = next.disabled = true;
    count.textContent = 'Looking up…';
    notice.textContent = '';
    delete notice.dataset.failed;
    grid.replaceChildren();
    content.scrollTop = 0;
    let data;
    try {
      data = await query('search', { kind, q, page });
    } catch (e) {
      if (stale()) return;
      if (q || n) {
        count.textContent = 'Unavailable';
        notice.textContent = e.message;
        return;
      }
      const entries = await query('search', { kind, q: '' }).catch(() => []);
      data = { entries, total: entries.length };
      notice.textContent = 'Name index unavailable. Showing quick picks only. You can also enter a model ID.';
    }
    if (stale()) return;
    const { entries, total } = data;
    prev.disabled = !page;
    next.disabled = (page + 1) * 12 >= total;
    count.textContent = total
      ? page * 12 + 1 + '–' + (page * 12 + entries.length) + ' of ' + total.toLocaleString()
      : 'No matches';
    if (!notice.textContent)
      notice.textContent = total
        ? document.body.classList.contains('oldschool')
          ? 'OSRS · Open a model to see available textures and poses.'
          : 'Previews use sampled colours. Open a model to see its textures.'
        : 'Try fewer words or enter an ID.';
    const hint = notice.textContent;
    const queue = entries.map((entry) => {
      let variant = 0;
      const tile = create('div', null, 'galleryCard');
      const preview = create('div', null, 'galleryPreview');
      const image = create('span', 'Loading…', 'galleryImage');
      const b = action('', () => open(kind, entry.id, variant, q), 'galleryOpen');
      b.append(create('strong', entry.name), create('small', '#' + entry.id));
      preview.append(image);
      tile.append(preview, b);
      grid.append(tile);
      return async () => {
        // Keep only the two rendered NPC thumbnails, not the decoded meshes.
        const thumbs = [];
        async function load(index) {
          const model = await query('model', { kind, id: entry.id, variant: index, extra: 1 });
          if (stale()) return;
          const canvas = thumbnail(model.parts, model.parts, 360, 232);
          if (kind === 'npc') thumbs[index] = canvas;
          image.replaceChildren(canvas);
          return model.choices;
        }
        try {
          const choices = await load(0);
          if (!choices || choices.length < 2) return;
          const toggle = kind === 'npc' && choices.length === 2;
          const control = create(toggle ? 'button' : 'select', null, 'galleryVariant');
          if (toggle) {
            control.append(
              createElement(ArrowLeftRight, { class: 'lucide', 'aria-hidden': 'true' }),
              create('span'),
            );
            control.onclick = () => change(1 - variant);
          } else {
            control.setAttribute('aria-label', entry.name + ' variant');
            control.append(...choices.map((name, i) => new Option(name, i)));
            control.onchange = () => change(Number(control.value));
          }
          function sync() {
            b.setAttribute('aria-label', 'Open ' + entry.name + ' · ' + choices[variant] + ' #' + entry.id);
            if (toggle) {
              control.lastElementChild.textContent = choices[variant];
              control.title = 'Show ' + choices[1 - variant].toLowerCase() + ' of ' + entry.name;
              control.setAttribute('aria-label', control.title);
            } else control.value = String(variant);
          }
          async function change(index) {
            if (stale() || control.getAttribute('aria-busy') === 'true') return;
            b.disabled = true;
            // Keep keyboard focus on the toggle while its preview loads.
            if (!toggle) control.disabled = true;
            control.setAttribute('aria-busy', 'true');
            try {
              if (thumbs[index]) image.replaceChildren(thumbs[index]);
              else if (!(await load(index))) return;
              variant = index;
              if (notice.dataset.failed === String(entry.id)) {
                notice.textContent = hint;
                delete notice.dataset.failed;
              }
            } catch (e) {
              if (!stale()) {
                notice.dataset.failed = String(entry.id);
                notice.textContent = e.message;
              }
            } finally {
              sync();
              b.disabled = control.disabled = false;
              control.removeAttribute('aria-busy');
            }
          }
          sync();
          preview.append(control);
        } catch {
          image.textContent = 'Preview unavailable';
        }
      };
    });
    async function worker() {
      while (queue.length && !stale()) await queue.shift()();
    }
    await Promise.all([worker(), worker(), worker()]);
  }
  input.focus();
  draw(0);
}
