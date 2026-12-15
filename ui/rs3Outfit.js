import { figureView } from './figureView.js';
import { inflateSync } from 'fflate';
import { action, create, dialog } from './studio.js';
import { createElement, Gem, Sword, Shirt, Shield, Hand, CircleDot, Check } from 'lucide';

const outline = (d) => [['path', { d }]];
const slots = [
  [0, 'Head', outline('M4 13V9a8 8 0 0 1 16 0v4l-2 7-4 1v-6l4-3v-2H6v2l4 3v6l-4-1zM12 2v5')],
  [2, 'Neck', Gem],
  [1, 'Cape', outline('M8 3q4 4 8 0l2 4 3 13q-4 2-9 0-5 2-9 0L6 7zM6 7q6 3 12 0M9 10l-2 8m8-8 2 8')],
  [4, 'Body', Shirt],
  [3, 'Main hand', Sword],
  [5, 'Off hand', Shield],
  [9, 'Gloves', Hand],
  [7, 'Legs', null],
  [12, 'Ring', CircleDot],
  [10, 'Boots', outline('M5 3h10l-1 10 6 3q2 1 1 5H4l1-8zM5 7h9M4 18h16M14 13l-2 2')],
  [13, 'Ammo', outline('M5 19 20 4M13 5l8-2-2 8-2-4zM9 15l-5 1-2 5 5-1zM9 15l-1 6 4-2v-7')],
];
const icon = (symbol) =>
  createElement(symbol ?? [['path', { d: 'M6 3h12l2 18h-6l-2-11-2 11H4L6 3Zm0 4h12' }]], {
    class: 'lucide',
    'aria-hidden': 'true',
  });

export function equipmentBuilder(current, query, apply, canAdd, old = false) {
  const { content, box, notice, active } = dialog((old ? 'Old School' : 'RS3') + ' equipment');
  let body = current?.body ?? 'male',
    gear = current?.gear.slice() ?? [],
    selected = 0,
    token = 0,
    timer;
  const top = create('div', null, 'toolRow gearTop');
  const bodies = ['male', 'female'].map((value) =>
    action(value === 'male' ? 'Male' : 'Female', () => {
      if (body === value) return;
      body = value;
      hairstyle = undefined;
      loadHair();
      render();
      search();
    }),
  );
  const reset = action('Clear all', () => {
    gear = [];
    render();
    search();
  });
  const hair = create('select'),
    hairLabel = create('label', 'Hair', 'hairChoice');
  hairLabel.append(hair);
  let hairstyle = current?.hairstyle,
    styleToken = 0;
  async function loadHair() {
    const stamp = ++styleToken;
    hair.replaceChildren(new Option('Default', ''));
    try {
      const data = await query('search', { kind: 'player', body, slot: 'hair' });
      if (stamp !== styleToken || !active()) return;
      for (const id of data.styles) hair.append(new Option('Style ' + id, id));
      hair.value = hairstyle ?? '';
    } catch {
      if (active() && stamp === styleToken) hairLabel.hidden = true;
    }
  }
  hair.onchange = () => {
    hairstyle = hair.value === '' ? undefined : +hair.value;
    render();
  };
  top.append(...bodies, hairLabel, reset);
  const main = create('div', null, 'gearMain'),
    grid = create('div', null, 'gearGrid'),
    pane = create('div', null, 'gearPane');
  const center = create('div', null, 'outfitPreview');
  center.setAttribute('aria-label', 'Drag to rotate the outfit preview');
  const previewStatus = create('span', null, 'previewStatus');
  previewStatus.setAttribute('role', 'status');
  center.append(previewStatus);
  grid.append(center);
  const title = create('strong'),
    heading = create('div', null, 'row'),
    remove = action('Remove', () => {
      gear = gear.filter((it) => it.slot !== selected);
      render();
      search();
    });
  const chosen = create('div', null, 'gearChosen'),
    input = create('input');
  input.type = 'search';
  input.maxLength = 100;
  input.placeholder = 'Item name or ID';
  input.setAttribute('aria-label', 'Find equipment by name or ID');
  const list = create('div', null, 'gearMatches'),
    status = create('div', null, 'helper'),
    more = action('Check more matches', () => search(nextPage, continueDeep));
  status.setAttribute('role', 'status');
  let nextPage = 0,
    continueDeep = false;
  heading.append(title, remove);
  const deep = action('Search all display names', () => search(0, true));
  deep.title = 'Read item definitions from this cache. The first search downloads additional groups.';
  deep.hidden = true;
  pane.append(heading, chosen, input, status, list, more, deep);
  const buttons = slots.map(([slot, label, symbol], i) => {
    const b = action(
      '',
      () => {
        selected = slot;
        input.value = '';
        render();
        search();
      },
      'gearSlot',
    );
    b.dataset.slot = slot;
    b.style.gridColumn = i % 2 ? '3' : '1';
    b.style.gridRow = String(1 + Math.floor(i / 2));
    b.append(icon(symbol), create('span', label), create('small'));
    grid.append(b);
    return b;
  });
  main.append(grid, pane);
  const bottom = create('div', null, 'toolRow gearBottom'),
    count = create('span', null, 'helper');
  const add = action('Add to scene', () => submit(true)),
    load = action(current ? 'Apply outfit' : 'Load outfit', () => submit(false), 'tool primary');
  add.disabled = !canAdd;
  bottom.append(count, add, load);
  content.append(top, main, bottom);
  let colors = current?.colors?.slice() ?? ['#ca9068', '#654338', '#537d5a', '#524637', '#714531'];
  const helper = current
    ? 'Apply changes to this player. Check the pose and paint after changing equipment.'
    : 'Drag the preview to rotate. Load replaces the scene. Add keeps the current models.';
  const preview = figureView(center);
  let known = new Map();
  let previewTimer,
    previewToken = 0,
    previous;
  function recipe(ids = gear.map((g) => g.id)) {
    return (
      (old ? 'osrs:' : 'rs3:') + JSON.stringify({ body, items: ids, hairstyle, ...(old ? { colors } : {}) })
    );
  }
  function showPreview(ids) {
    const appearance = recipe(ids);
    if (appearance === previous && !ids) return;
    previous = appearance;
    const stamp = ++previewToken;
    clearTimeout(previewTimer);
    load.disabled = add.disabled = true;
    previewStatus.textContent = 'Updating…';
    previewTimer = setTimeout(async () => {
      try {
        const data = await query('model', {
          kind: 'player',
          id: 'avatar',
          appearance,
          extra: 1,
          preview: 1,
          known: [...known.keys()].join(','),
        });
        if (!active() || stamp !== previewToken) return;
        const parts = data.parts.map((p) => (p.reuse ? known.get(p.reuse) : p));
        known = new Map(parts.filter((p) => p.token).map((p) => [p.token, p]));
        preview.set([parts]);
        previewStatus.textContent = gear.some((g) => g.uses.includes(8)) ? 'Hair covered' : '';
        load.disabled = false;
        add.disabled = !canAdd;
        if (ids) {
          gear = data.outfit.gear;
          render();
          search();
        }
      } catch (e) {
        if (!active() || stamp !== previewToken) return;
        previous = null;
        previewStatus.textContent = 'Preview unavailable';
        notice.textContent = e.message;
        if (ids) {
          load.disabled = false;
          add.disabled = !canAdd;
        }
      }
    }, 120);
  }
  if (old) {
    const options = create('details', null, 'oldOptions'),
      dyes = create('div', null, 'outfitDyes');
    for (const [i, name] of ['Skin', 'Hair', 'Shirt', 'Legs', 'Boots'].entries()) {
      const label = create('label', name),
        dye = create('input');
      dye.type = 'color';
      dye.value = colors[i];
      dye.onchange = () => {
        colors[i] = dye.value;
        render();
      };
      label.append(dye);
      dyes.append(label);
    }
    const ids = create('input');
    ids.placeholder = 'Wearable IDs, separated by commas';
    ids.maxLength = 160;
    const applyIds = action('Try IDs', () => {
      const values = ids.value
        .trim()
        .split(/[\s,;]+/)
        .filter(Boolean);
      if (values.length > 12 || values.some((i) => !/^\d{1,6}$/.test(i))) {
        notice.textContent = 'Use up to 12 numeric IDs.';
        return;
      }
      showPreview(values.map(Number));
    });
    const row = create('div', null, 'toolRow');
    row.append(
      ids,
      applyIds,
      action('Try rune armour', () => {
        ids.value = '1163, 1127, 1079, 8850, 3105';
        applyIds.click();
      }),
    );
    options.append(create('summary', 'Body colours and item IDs'), dyes, row);
    bottom.before(options);
  }
  // Inventory icons are projections of the cached item model. Limit work to
  // visible results, with at most two model reads in flight for this dialog.
  const images = new Map(),
    queue = [];
  let running = 0;
  async function pump() {
    while (active() && running < 2 && queue.length) {
      const canvas = queue.shift(),
        id = +canvas.parentNode?.dataset.id;
      if (!canvas.isConnected || !id) continue;
      running++;
      try {
        if (!images.has(id)) {
          const data = await query('model', { kind: 'item', id, extra: 1, variant: 0, icon: 1 });
          if (!active() || !canvas.isConnected) continue;
          canvas.width = canvas.height = data.size;
          const rgba = inflateSync(Uint8Array.from(atob(data.rgba), (c) => c.charCodeAt(0)));
          canvas
            .getContext('2d')
            .putImageData(new ImageData(new Uint8ClampedArray(rgba), data.size, data.size), 0, 0);
          images.set(id, canvas);
          if (images.size > 60) images.delete(images.keys().next().value);
        } else canvas.getContext('2d').drawImage(images.get(id), 0, 0);
      } catch {
        canvas.hidden = true;
      } finally {
        running--;
        pump();
      }
    }
  }
  const visible = new IntersectionObserver(
    (entries) => {
      for (const e of entries)
        if (e.isIntersecting) {
          visible.unobserve(e.target);
          queue.push(e.target);
        }
      pump();
    },
    { root: list },
  );
  function render() {
    notice.textContent = helper;
    showPreview();
    bodies.forEach((b, i) => {
      const on = body === ['male', 'female'][i];
      b.classList.toggle('chosen', on);
      b.setAttribute('aria-pressed', String(on));
    });
    count.textContent = gear.length ? gear.length + ' equipped' : 'Plain clothes';
    reset.disabled = !gear.length;
    slots.forEach(([slot, label], i) => {
      const b = buttons[i],
        it = gear.find((x) => x.slot === slot),
        cover = gear.find((x) => x.slot !== slot && x.uses.includes(slot));
      const text = it?.name ?? (cover ? 'In use' : '');
      b.title =
        label + (it ? ' · ' + it.name + ' #' + it.id : cover ? ' · Used by ' + cover.name : ' · Empty');
      b.setAttribute('aria-label', b.title);
      b.setAttribute('aria-pressed', String(selected === slot));
      b.classList.toggle('equipped', !!it);
      b.lastChild.textContent = text;
      if (slot !== selected) return;
      title.textContent = label;
      remove.hidden = !it;
      chosen.textContent = it
        ? it.name + ' · #' + it.id + (!it.visible ? ' · No 3D model' : '')
        : cover
          ? 'Used by ' + cover.name
          : 'Empty slot';
    });
    for (const b of list.children)
      b.setAttribute('aria-pressed', String(gear.some((x) => x.id === Number(b.dataset.id))));
  }
  async function search(page = 0, all = false) {
    clearTimeout(timer);
    const stamp = ++token,
      q = input.value.trim();
    more.hidden = true;
    deep.hidden = true;
    if (!page && !all) {
      visible.disconnect();
      queue.length = 0;
      list.replaceChildren();
    }
    const shown = new Set(Array.from(list.children, (b) => Number(b.dataset.id)));
    const limit = shown.size + 48;
    status.textContent = 'Checking wearable items…';
    try {
      let data;
      do {
        data = await query('search', { kind: 'player', body, slot: selected, q, page, deep: all ? 1 : 0 });
        if (!active() || stamp !== token) return;
        for (const it of data.entries) {
          if (shown.has(it.id)) continue;
          shown.add(it.id);
          const conflicts = () => gear.filter((g) => g.uses.some((s) => it.uses.includes(s)));
          const b = action(
            '',
            () => {
              const replaced = conflicts();
              gear = [...gear.filter((g) => !replaced.includes(g)), it];
              render();
              if (replaced.some((x) => x.slot !== it.slot))
                notice.textContent =
                  it.name +
                  ' also replaces ' +
                  replaced
                    .filter((x) => x.slot !== it.slot)
                    .map((x) => x.name)
                    .join(', ') +
                  '.';
            },
            'gearItem',
          );
          b.dataset.id = it.id;
          b.setAttribute('aria-pressed', String(gear.some((g) => g.id === it.id)));
          const label = create('span', it.name);
          if (!it.visible) label.append(create('small', 'Saved without geometry'));
          if (it.uses.includes(5) && it.slot === 3) label.append(create('small', 'Uses both hands'));
          const img = create('canvas');
          img.width = img.height = 80;
          img.setAttribute('aria-hidden', 'true');
          b.append(img, label, create('small', '#' + it.id), icon(Check));
          visible.observe(img);
          list.append(b);
        }
        if (!all) break;
        page = data.next;
        status.textContent = 'Checking display names · ' + page + ' / ' + data.total;
      } while (page < data.total && shown.size < limit);
      deep.hidden = old || all || data.indexed || !q || /^#?\d+$/.test(q);
      continueDeep = all && page < data.total;
      more.hidden = !continueDeep && !data.more;
      nextPage = continueDeep ? page : page + 1;
      status.textContent = list.childElementCount
        ? q
          ? 'Matching items'
          : 'Suggested items'
        : data.more
          ? 'No match in this batch.'
          : 'No wearable match for this slot. Try an item ID.';
    } catch (e) {
      if (stamp === token && active()) {
        status.textContent = e.message;
        if (all) deep.hidden = false;
      }
    }
  }
  input.oninput = () => {
    clearTimeout(timer);
    token++;
    visible.disconnect();
    deep.hidden = true;
    list.replaceChildren();
    more.hidden = true;
    status.textContent = '';
    timer = setTimeout(search, 300);
  };
  input.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      search();
    }
  };
  box.addEventListener(
    'close',
    () => {
      clearTimeout(timer);
      clearTimeout(previewTimer);
      previewToken++;
      visible.disconnect();
      preview.dispose();
      token++;
    },
    { once: true },
  );
  async function submit(append) {
    const appearance = recipe();
    load.disabled = add.disabled = true;
    const error = await apply(appearance, append);
    if (!active()) return;
    if (error) {
      notice.textContent = error.message;
      load.disabled = false;
      add.disabled = !canAdd;
    } else box.close();
  }
  loadHair();
  render();
  search();
}
