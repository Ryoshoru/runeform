import { hasColourName } from '../src/gearStyle.js';
import { colourControls, outfitRecipe, weaponChoices } from './gearStyle.js';
import { rs3Slots, osrsSlots, hiddenSlot } from '../src/equipmentSlots.js';
import { figureView } from './figureView.js';
import { inflateSync } from 'fflate';
import { action, create, dialog } from './studio.js';
import {
  createElement,
  Focus,
  Sword,
  Shirt,
  Shield,
  Hand,
  Scissors,
  Check,
  Award,
  Sun,
  Palette,
} from 'lucide';

const outline = (d) => [['path', { d }]];
const slotDetails = [
  [0, 'Head', outline('M4 13V9a8 8 0 0 1 16 0v4l-2 7-4 1v-6l4-3v-2H6v2l4 3v6l-4-1zM12 2v5')],
  [
    2,
    'Neck',
    outline('M2.5 3c1 6 4 10 9.5 11 5.5-1 8.5-5 9.5-11M12 14l3.5 3.5L12 22l-3.5-4.5zM5 3q7 4 14 0'),
  ],
  [1, 'Cape', outline('M8 3q4 4 8 0l2 4 3 13q-4 2-9 0-5 2-9 0L6 7zM6 7q6 3 12 0M9 10l-2 8m8-8 2 8')],
  [4, 'Body', Shirt],
  [3, 'Main hand', Sword],
  [5, 'Off hand', Shield],
  [9, 'Gloves', Hand],
  [7, 'Legs', null],
  [11, 'Icon', Award],
  [14, 'Aura', Sun],
  [17, 'Pocket', outline('M4 4h16v13l-8 4-8-4zM4 8h16M8 13l4 2 4-2')],
  [18, 'Wings', outline('M12 19C9 9 6 8 2 5l1 7 3 1-2 2 5 4zm0 0c3-10 6-11 10-14l-1 7-3 1 2 2-5 4z')],
  [12, 'Ring', outline('M9 8a7 7 0 1 0 6 0M7 5l2-3h6l2 3-5 5zM7 5h10')],
  [10, 'Boots', outline('M5 3h10l-1 10 6 3q2 1 1 5H4l1-8zM5 7h9M4 18h16M14 13l-2 2')],
  [13, 'Ammo', outline('M5 19 20 4M13 5l8-2-2 8-2-4zM9 15l-5 1-2 5 5-1zM9 15l-1 6 4-2v-7')],
];
const icon = (symbol) =>
  createElement(symbol ?? [['path', { d: 'M6 3h12l2 18h-6l-2-11-2 11H4L6 3Zm0 4h12' }]], {
    class: 'lucide',
    'aria-hidden': 'true',
  });

export function equipmentBuilder(current, query, apply, canAdd, old = false, displayName) {
  const { content, box, notice, active } = dialog(
    displayName ? 'Edit outfit · ' + displayName : (old ? 'Old School' : 'RS3') + ' equipment',
  );
  let body = current?.body ?? 'male',
    gear = current?.gear.map((it) => ({ ...it })) ?? [],
    weapon = current?.weapon ?? 'original',
    colouring = false,
    selected = 0,
    token = 0,
    timer;
  const dyes = { ...current?.dyes };
  const top = create('div', null, 'toolRow gearTop');
  const bodies = ['male', 'female'].map((value) =>
    action(value === 'male' ? 'Male' : 'Female', () => {
      if (body === value) return;
      body = value;
      colouring = false;
      hairstyle = undefined;
      galleryBody = null;
      render();
      search();
    }),
  );
  const reset = action('Clear all', () => {
    gear = [];
    for (const id of Object.keys(dyes)) delete dyes[id];
    render();
    search();
  });
  let hairstyle = current?.hairstyle,
    galleryBody,
    defaultStyle;
  const hair = action(
    'Hair',
    () => {
      colouring = false;
      selected = 'hair';
      render();
      search();
    },
    'tool hairChoice',
  );
  hair.prepend(icon(Scissors));
  hair.title = 'Choose a hairstyle';
  const weaponLabel = create('label', 'Weapon', 'weaponMode'),
    stance = create('select');
  weaponLabel.append(stance);
  stance.onchange = () => {
    weapon = stance.value;
    render();
  };
  top.append(...bodies, hair, weaponLabel, reset);
  const hairPane = create('section', null, 'gearPane hairPane'),
    gallery = create('div', null, 'hairGallery'),
    description = create('span', null, 'helper'),
    caption = create('div', null, 'row');
  caption.append(create('strong', 'Hairstyles'), description);
  hairPane.append(caption, gallery);
  function markHair() {
    const style = hairstyle ?? defaultStyle;
    const prev = gallery.querySelector('[aria-pressed="true"]');
    prev?.setAttribute('aria-pressed', 'false');
    const chosen = gallery.querySelector('[data-style="' + style + '"]');
    chosen?.setAttribute('aria-pressed', 'true');
    description.textContent = style === defaultStyle ? 'Default' : 'Style ' + style;
    return chosen;
  }
  async function loadHair(stamp) {
    if (galleryBody === body) return;
    portraits.disconnect();
    gallery.replaceChildren();
    description.textContent = 'Loading…';
    try {
      const data = await query('search', { kind: 'player', body, slot: 'hair' });
      if (!active() || stamp !== token) return;
      defaultStyle = data.defaultStyle;
      galleryBody = body;
      for (const id of new Set([defaultStyle, ...data.styles])) {
        const tile = action(
          '',
          () => {
            hairstyle = id === defaultStyle && !current?.imported ? undefined : id;
            markHair();
            render();
          },
          'hairTile',
        );
        tile.dataset.style = id;
        const label = id === defaultStyle ? 'Default' : 'Style ' + id;
        tile.title = label;
        tile.setAttribute('aria-label', label);
        tile.setAttribute('aria-pressed', 'false');
        const image = create('canvas');
        image.width = image.height = 112;
        image.setAttribute('aria-hidden', 'true');
        tile.append(image, create('small', id === defaultStyle ? 'Default' : String(id)), icon(Check));
        gallery.append(tile);
        portraits.observe(image);
      }
      const chosen = markHair();
      gallery.scrollTop = chosen ? chosen.offsetTop - gallery.clientHeight / 2 + chosen.offsetHeight / 2 : 0;
    } catch (e) {
      if (!active() || stamp !== token) return;
      description.textContent = 'Unavailable';
      gallery.replaceChildren(action('Retry', () => search()));
      notice.textContent = e.message;
    }
  }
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
  const recolour = action('Recolour', () => openColours(selected));
  heading.append(title, recolour, remove);
  const deep = action('Search all display names', () => search(0, true));
  deep.title = 'Read item definitions from this cache. The first search downloads additional groups.';
  deep.hidden = true;
  pane.append(heading, chosen, input, status, list, more, deep);
  const slots = (old ? osrsSlots : rs3Slots).map((id) => slotDetails.find(([slot]) => slot === id));
  grid.style.setProperty('--gear-rows', String(Math.ceil(slots.length / 2)));
  const paintButtons = [];
  const styles = create('section', null, 'gearPane itemColours');
  const variants = new Map();
  const buttons = slots.map(([slot, label, symbol], i) => {
    const b = action(
      '',
      () => {
        colouring = false;
        selected = slot;
        input.value = '';
        render();
        search();
      },
      'gearSlot',
    );
    b.dataset.slot = slot;
    b.disabled = hiddenSlot(slot);
    b.style.gridColumn = i % 2 ? '3' : '1';
    b.style.gridRow = String(1 + Math.floor(i / 2));
    b.append(icon(symbol), create('span', label), create('small'));
    const paint = action('', () => openColours(slot), 'slotPalette');
    paint.hidden = true;
    paint.style.gridColumn = b.style.gridColumn;
    paint.style.gridRow = b.style.gridRow;
    paint.append(icon(Palette));
    paintButtons.push(paint);
    grid.append(b, paint);
    return b;
  });
  main.append(grid, pane, hairPane, styles);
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
  const fit = action('', () => preview.frame(), 'tool icon fitOutfit');
  fit.title = 'Fit outfit to view';
  fit.setAttribute('aria-label', fit.title);
  fit.append(icon(Focus));
  center.append(fit);
  let known = new Map();
  let previewTimer,
    previewToken = 0,
    previous;
  function recipe(ids = gear.map((g) => g.id)) {
    return outfitRecipe(
      {
        ...current,
        body,
        gear: ids.map((id) => ({ id })),
        hairstyle,
        colors,
        dyes,
        weapon,
      },
      old,
    );
  }
  let lastWeapon = weapon;
  function showPreview(ids) {
    const params = recipe(ids);
    const key = params.equipment ?? params.appearance;
    if (key === previous && !ids) return;
    previous = key;
    const stamp = ++previewToken;
    clearTimeout(previewTimer);
    load.disabled = add.disabled = true;
    previewStatus.textContent = 'Updating…';
    previewTimer = setTimeout(async () => {
      try {
        const data = await query('model', {
          kind: 'player',
          id: 'avatar',
          ...params,
          extra: 1,
          preview: 1,
          known: [...known.keys()].join(','),
        });
        if (!active() || stamp !== previewToken) return;
        const parts = data.parts.map((p) => (p.reuse ? known.get(p.reuse) : p));
        known = new Map(parts.filter((p) => p.token).map((p) => [p.token, p]));
        preview.set([parts]);
        if (lastWeapon !== weapon) preview.frame();
        lastWeapon = weapon;
        for (const entry of data.outfit.gear) {
          const g = gear.find((x) => x.id === entry.id);
          if (g) Object.assign(g, { channels: entry.channels, drawn: entry.drawn, combat: entry.combat });
        }
        weapon = weaponChoices(stance, gear, weapon);
        updatePalettes();
        if (colouring) drawColours();
        previewStatus.textContent = gear.some((g) => g.uses.includes(8)) ? 'Hair covered' : '';
        load.disabled = false;
        add.disabled = !canAdd;
        if (ids) {
          gear = data.outfit.gear.filter((g) => !hiddenSlot(g.slot));
          render();
          if (gear.length !== data.outfit.gear.length)
            notice.textContent = 'Ring and ammo have no visible model and were skipped.';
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
      if (values.length > slots.length || values.some((i) => !/^\d{1,6}$/.test(i))) {
        notice.textContent = 'Use up to ' + slots.length + ' numeric IDs.';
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
  // Share two requests across both panes. Remove queued tiles when
  // they scroll away, so skipping to the end doesn't load every style.
  const queue = new Set(),
    pending = new WeakSet(),
    icons = new Map();
  let running = 0;
  async function draw(canvas) {
    const { style, id } = canvas.parentNode.dataset;
    if (id && icons.has(id)) {
      canvas.getContext('2d').drawImage(icons.get(id), 0, 0);
      canvas.dataset.ready = 'true';
      return;
    }
    const data =
      style !== undefined
        ? await query('search', { kind: 'player', slot: 'hair', body, style })
        : await query('model', { kind: 'item', id, extra: 1, variant: 0, icon: 1 });
    if (!active() || !canvas.isConnected) return;
    canvas.width = canvas.height = data.size;
    const rgba = inflateSync(Uint8Array.from(atob(data.rgba), (c) => c.charCodeAt(0)));
    canvas
      .getContext('2d')
      .putImageData(new ImageData(new Uint8ClampedArray(rgba), data.size, data.size), 0, 0);
    canvas.dataset.ready = 'true';
    if (id) {
      icons.set(id, canvas);
      if (icons.size > 60) icons.delete(icons.keys().next().value);
    }
  }
  function pump() {
    while (active() && running < 2 && queue.size) {
      const canvas = queue.values().next().value;
      queue.delete(canvas);
      if (
        !canvas.isConnected ||
        pending.has(canvas) ||
        canvas.dataset.ready ||
        !canvas.getClientRects().length
      )
        continue;
      running++;
      pending.add(canvas);
      draw(canvas)
        .catch(() => {
          if (!active() || !canvas.isConnected) return;
          if (canvas.closest('.hairTile')) {
            canvas.replaceWith(create('small', 'No preview', 'missingHair'));
          } else canvas.hidden = true;
        })
        .finally(() => {
          running--;
          pending.delete(canvas);
          visible.unobserve(canvas);
          portraits.unobserve(canvas);
          pump();
        });
    }
  }
  function observe(root) {
    return new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) queue.add(e.target);
          else queue.delete(e.target);
        pump();
      },
      { root, rootMargin: '48px 0px' },
    );
  }
  const visible = observe(list),
    portraits = observe(gallery);
  const variantObserver = observe(styles);
  function openColours(slot) {
    selected = slot;
    colouring = true;
    render();
    drawColours();
    // Reveal the first controls above the sticky actions on narrow phones.
    if (styles.offsetTop > grid.offsetTop + 40) {
      const room = bottom.getBoundingClientRect().top - styles.getBoundingClientRect().top;
      box.scrollTop += Math.max(0, Math.min(234, styles.offsetHeight) - room);
    }
  }
  function updatePalettes() {
    slots.forEach(([slot], i) => {
      const g = gear.find((it) => it.slot === slot);
      const b = paintButtons[i];
      const key = body + '/' + g?.id;
      if (g && (g.variants || hasColourName(g.name)) && !variants.has(key)) {
        variants.set(key, []);
        query('search', { kind: 'player', slot, body, variants: g.id })
          .then(({ entries }) => {
            if (!active()) return;
            variants.set(key, entries);
            updatePalettes();
            if (colouring && slot === selected) drawColours();
          })
          .catch(() => variants.delete(key));
      }
      b.hidden = !g?.channels?.length && !(variants.get(key)?.length > 1);
      if (slot === selected) recolour.hidden = b.hidden;
      if (b.hidden) return;
      b.title = 'Recolour ' + g.name;
      b.setAttribute('aria-label', b.title);
      b.classList.toggle('customDye', !!dyes[g.id]?.length);
    });
  }
  function drawColours() {
    const it = gear.find((g) => g.slot === selected);
    if (!it || !colouring) return;
    const entries = variants.get(body + '/' + it.id) ?? [];
    const key = JSON.stringify([body, it.id, it.channels, entries.length]);
    if (styles.dataset.key === key) return;
    styles.dataset.key = key;
    variantObserver.disconnect();
    const row = create('div', null, 'row');
    row.append(
      create('strong', 'Recolour'),
      action('Back to items', () => {
        colouring = false;
        render();
        search();
      }),
    );
    const scroll = create('div', null, 'gearMatches');
    styles.replaceChildren(row, create('div', it.name + ' · #' + it.id, 'gearChosen'), scroll);
    if (it.channels?.length) {
      colourControls(scroll, it.channels, dyes[it.id], old, (pairs) => {
        dyes[it.id] = pairs;
        updatePalettes();
        showPreview();
      });
    }
    if (entries.length > 1) {
      scroll.append(create('strong', 'Item variants', 'variantCaption'));
      for (const other of entries) {
        const b = action(
          '',
          () => {
            if (it.id === other.id) return;
            gear = [...gear.filter((g) => !g.uses.some((s) => other.uses.includes(s))), { ...other }];
            variants.set(body + '/' + other.id, entries);
            render();
            drawColours();
          },
          'gearItem',
        );
        b.dataset.id = other.id;
        b.setAttribute('aria-pressed', String(other.id === it.id));
        const img = create('canvas');
        img.width = img.height = 80;
        b.append(img, create('span', other.name), create('small', '#' + other.id), icon(Check));
        scroll.append(b);
        variantObserver.observe(img);
      }
    }
  }
  function render() {
    weapon = weaponChoices(stance, gear, weapon);
    if (!gear.some((it) => it.slot === selected)) colouring = false;
    const styling = selected === 'hair';
    pane.hidden = styling || colouring;
    styles.hidden = !colouring;
    if (!colouring) styles.dataset.key = '';
    updatePalettes();
    hairPane.hidden = !styling;
    hair.classList.toggle('chosen', styling);
    hair.setAttribute('aria-pressed', String(styling));
    notice.textContent = styling
      ? 'Select a style to preview it. Some headgear covers the hair. Choose a slot to return to equipment.'
      : selected === 14
        ? 'Only static aura meshes appear in the preview and print. Glow and particles stay in the game.'
        : selected === 17
          ? 'Some pocket items have a wearable model in the cache. Items without one are saved with the outfit only.'
          : selected === 11
            ? 'Activity icons occupy the jaw slot. Equipping one can replace a beard or a full helmet.'
            : helper;
    if (colouring)
      notice.textContent =
        'Variants use game items. Custom colours use the nearest game palette values and are saved in this project.';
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
      if (b.disabled) b.title = label + ' · No visible model';
      b.setAttribute('aria-label', b.title);
      b.setAttribute('aria-pressed', String(selected === slot));
      b.classList.toggle('equipped', !!it);
      b.lastChild.textContent = b.disabled ? 'Hidden' : text;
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
      queue.clear();
      list.replaceChildren();
    }
    if (selected === 'hair') return loadHair(stamp);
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
      portraits.disconnect();
      queue.clear();
      variantObserver.disconnect();
      preview.dispose();
      token++;
    },
    { once: true },
  );
  async function submit(append) {
    load.disabled = add.disabled = true;
    const error = await apply(recipe(), append);
    if (!active()) return;
    if (error) {
      notice.textContent = error.message;
      load.disabled = false;
      add.disabled = !canAdd;
    } else box.close();
  }
  render();
  search();
}
