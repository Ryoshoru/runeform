import { validFreeform } from './freeform.js';
import { validBridges } from './bridge.js';
import { validDisplayName } from './groupNames.js';
import { validHills } from './sculpt.js';
import { action, create, dialog, field, persist, stored } from './studio.js';

export const fields =
  'length base baseHeight embed rim terrain seed wrap connectFeet inlay terrainColor smoothMethod letterStyle baseName accent border baseColor levels nozzle wall target fix cutouts reinforce shellWall drain vent axis hollow hideMarkers textures embedTextures texturePitch monoColor threshold limit'.split(
    ' ',
  );
export function settings() {
  return Object.fromEntries(
    fields.map((id) => [id, field(id).type === 'checkbox' ? field(id).checked : field(id).value]),
  );
}
export function checkProject(p, history = false) {
  if (
    p?.baseOffset !== undefined &&
    (!Array.isArray(p.baseOffset) ||
      p.baseOffset.length !== 2 ||
      !p.baseOffset.every((n) => Number.isFinite(n) && Math.abs(n) <= 3000))
  )
    throw Error('Invalid position on base.');
  if (p?.freeform !== undefined && !validFreeform(p.freeform)) throw Error('Invalid freeform strokes.');
  if (p?.hills !== undefined && !validHills(p.hills)) throw Error('Invalid terrain brush settings.');
  if (p?.contactPaint != null) {
    const { key, marks } = p.contactPaint;
    if (
      typeof key !== 'string' ||
      key.length > 100 ||
      !Array.isArray(marks) ||
      marks.length > 100000 ||
      !marks.every(
        (m) =>
          Array.isArray(m) &&
          m.length === 2 &&
          Number.isInteger(m[0]) &&
          m[0] >= 0 &&
          m[0] < 10000000 &&
          [1, -1].includes(m[1]),
      )
    )
      throw Error('Invalid painted contacts.');
  }
  const valid = Array.isArray;
  const within = (v, n) => Number.isFinite(v) && Math.abs(v) <= n;
  const rgb = (v) => Number.isInteger(v) && v >= 0 && v <= 0xffffff;
  if (
    p?.version !== 1 ||
    !['solid', 'sla', 'raw', 'clean'].includes(p.preset) ||
    !['3mf', 'glb', 'stl', 'obj'].includes(p.format) ||
    !['filament', 'full', 'mono'].includes(p.mode) ||
    !valid(p.models) ||
    !p.models.length ||
    p.models.length > 32 ||
    !valid(p.parts) ||
    !p.parts.length ||
    p.parts.length > 1024 ||
    (!history && !p.parts.some((part) => part.visible)) ||
    !valid(p.edits) ||
    p.edits.length > 128 ||
    p.edits.some((pair) => !valid(pair) || pair.length !== 2 || !pair.every(rgb))
  )
    throw Error('Invalid Runeform project.');
  if (
    p.companionPoses != null &&
    (!valid(p.companionPoses) ||
      p.companionPoses.length !== p.models.length - 1 ||
      p.companionPoses.some(
        (s) =>
          !s || !within(s.percent, 100) || s.percent < 0 || !/^(?:(?:rest-)?[0-9]{1,10})?$/.test(s.sequence),
      ))
  )
    throw Error('Invalid character pose.');
  for (const m of p.models) {
    if (!m || !validDisplayName(m.displayName)) throw Error('Invalid assembly group name.');
    if (
      !['player', 'npc', 'loc', 'model', 'item'].includes(m.kind) ||
      !Number.isInteger(m.variant) ||
      m.variant < 0 ||
      m.variant > 999 ||
      (m.kind === 'player'
        ? typeof m.appearance !== 'string' || !m.appearance || m.appearance.length > 2048
        : !/^\d{1,7}$/.test(m.id))
    )
      throw Error('Invalid project model.');
  }
  for (const part of p.parts) {
    if (
      !Number.isInteger(part.group) ||
      !p.models[part.group] ||
      !Number.isInteger(part.index) ||
      typeof part.visible !== 'boolean' ||
      !valid(part.offset) ||
      part.offset.length !== 3 ||
      !part.offset.every((v) => within(v, 1e6)) ||
      !within(part.angle, 360) ||
      !within(part.pitch ?? 0, 360) ||
      !within(part.roll ?? 0, 360) ||
      !within(part.factor, 100) ||
      part.factor < 0.001 ||
      (part.override != null && !rgb(part.override))
    )
      throw Error('Invalid assembly transform.');
  }
  if (p.selection?.bridges != null && !validBridges(p.selection.bridges, p.selection.attached ?? []))
    throw Error('Invalid bridge settings.');
  if (p.selection)
    for (const ids of [p.selection.excluded, p.selection.attached]) {
      if (
        !valid(ids) ||
        ids.length > 4096 ||
        new Set(ids).size !== ids.length ||
        ids.some((i) => !Number.isInteger(i) || i < 0 || i > 4095)
      )
        throw Error('Invalid selection.');
    }
  if (
    p.protectedColors &&
    (!valid(p.protectedColors) || p.protectedColors.length > 9 || p.protectedColors.some((c) => !rgb(c)))
  )
    throw Error('Invalid protected colours.');
  if (p.paint && (!valid(p.paint) || p.paint.length % 2 || p.paint.length > 2000000))
    throw Error('Invalid paint layer.');
  // Older version-one recipes predate wrapped relief and smoothing choices.
  p.fields = {
    embedTextures: false,
    texturePitch: '0',
    monoColor: '#e6e1d8',
    seed: '0',
    letterStyle: 'modern',
    wrap: false,
    connectFeet: false,
    inlay: false,
    terrainColor: '#df6730',
    smoothMethod: 'pn',
    ...p.fields,
  };
  if (!/^\d{1,5}$/.test(p.fields.seed)) throw Error('Invalid surface variation.');
  for (const id of fields) {
    const e = field(id),
      v = p.fields[id];
    if (
      e.type === 'checkbox'
        ? typeof v !== 'boolean'
        : typeof v !== 'string' ||
          v.length > 48 ||
          (e.tagName === 'SELECT' && ![...e.options].some((o) => o.value === v)) ||
          (e.type === 'number' &&
            (!v || !Number.isFinite(+v) || +v < +e.min || (id !== 'embed' && e.max && +v > +e.max))) ||
          (e.type === 'color' && !/^#[a-f0-9]{6}$/i.test(v)) ||
          (id === 'baseName' && v.length > 24)
    )
      throw Error('Invalid saved setting for ' + id + '.');
  }
  return p;
}

export function projectHistory() {
  const history = [];
  let index = -1,
    last,
    failed = false;
  function record(data) {
    const json = JSON.stringify(data);
    if (json === last) return;
    const initial = !last;
    last = json;
    history.splice(++index);
    // Empty scenes are undoable in this session. Keep the last usable
    // autosave and never write an empty project file.
    history.push({ json, name: data?.name ?? 'Empty scene' });
    if (history.length > 18) {
      history.shift();
      index--;
    }
    if (data?.parts.some((p) => p.visible) && (!initial || !stored('last', null)))
      failed = !persist('last', data);
  }
  function open(snapshot, restore, thumb, reopen) {
    const { box, content, notice } = dialog('Projects');
    const tools = create('div', null, 'toolRow');
    const picker = create('input');
    picker.type = 'file';
    picker.accept = '.runeform,.json';
    picker.hidden = true;
    const file = action(
      'Save file',
      () => {
        const a = create('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(snapshot)], { type: 'application/json' }));
        a.download = snapshot.name.replace(/[^a-z0-9]+/gi, '-') + '.runeform';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      },
      'tool primary',
    );
    const read = (data, i) => {
      try {
        if (i == null || data !== null) checkProject(data, i != null);
        if (i != null) {
          index = i;
          last = history[index].json;
          if (data?.parts.some((p) => p.visible)) persist('last', data);
        }
        box.close();
        restore(data, i != null);
      } catch (e) {
        notice.textContent = e.message;
      }
    };
    picker.onchange = async () => {
      try {
        const f = picker.files[0];
        if (!f) return;
        if (f.size > 16000000) throw Error('Project file is too large.');
        read(JSON.parse(await f.text()));
      } catch (e) {
        notice.textContent = e.message;
      }
      picker.value = '';
    };
    const undo = action('Undo', () => read(JSON.parse(history[index - 1].json), index - 1));
    const redo = action('Redo', () => read(JSON.parse(history[index + 1].json), index + 1));
    undo.disabled = index <= 0;
    redo.disabled = index >= history.length - 1;
    undo.title = undo.disabled
      ? 'Nothing to undo'
      : 'Undo project change · Restore ' + history[index - 1].name;
    redo.title = redo.disabled
      ? 'Nothing to redo'
      : 'Redo project change · Restore ' + history[index + 1].name;
    file.hidden = !snapshot;
    tools.append(
      file,
      action('Open file', () => picker.click()),
      picker,
      undo,
      redo,
    );
    const previous = stored('last', null);
    if (previous) tools.append(action('Autosave · ' + previous.name, () => read(previous)));
    const share = action('Copy link', async () => {
      const next = new URL(
        ['localhost', '127.0.0.1'].includes(location.hostname)
          ? 'https://ryoshoru.github.io/runeform/'
          : location.href,
      );
      next.hash = 'runeform=' + encodeURIComponent(JSON.stringify(snapshot));
      if (next.href.length > 16000) {
        notice.textContent = 'This project has too much detail for a link. Use Save file.';
        return;
      }
      try {
        await navigator.clipboard.writeText(next.href);
        notice.textContent = 'Project link copied.';
      } catch {
        const input = create('input');
        input.readOnly = true;
        input.value = next.href;
        content.prepend(input);
        input.select();
      }
    });
    if (snapshot && !snapshot.models.some((m) => m.kind === 'player') && snapshot.source !== 'local')
      tools.append(share);
    const collection = create('input');
    collection.placeholder = 'Collection · Favourites';
    collection.maxLength = 36;
    const gallery = create('div', null, 'gallery');
    const favorites = stored('favorites', []);
    function render() {
      gallery.replaceChildren();
      for (const folder of new Set(favorites.map((f) => f.folder))) {
        gallery.append(create('h3', folder));
        for (const f of favorites.filter((f) => f.folder === folder)) {
          const tile = create('div');
          const show = action(f.data.name, () => read(f.data));
          const img = create('img');
          img.src = f.image;
          img.alt = '';
          show.prepend(img);
          const remove = action('Remove', () => {
            favorites.splice(favorites.indexOf(f), 1);
            persist('favorites', favorites);
            render();
          });
          tile.append(show, remove);
          gallery.append(tile);
        }
      }
    }
    const add = action('Save favourite', () => {
      const folder = collection.value.trim() || 'Favourites';
      favorites.unshift({ folder, image: thumb(), data: snapshot });
      if (!persist('favorites', favorites)) {
        favorites.shift();
        notice.textContent = 'Storage full. Save a file instead.';
        return;
      }
      render();
    });
    collection.hidden = add.hidden = !snapshot;
    content.append(
      tools,
      create(
        'p',
        'Projects use the original cache snapshot. Files and local saves include player appearance codes. Links omit player projects. Slicer templates stay separate.',
        'helper',
      ),
      create('h3', 'Model gallery'),
      collection,
      add,
      gallery,
    );
    const recent = stored('recent', []);
    if (recent.length) {
      const row = create('div', null, 'toolRow');
      for (const saved of recent) {
        const b = action(saved.name, () => {
          box.close();
          reopen(saved);
        });
        b.title = saved.kind + ' ' + saved.id + ' · ' + saved.source;
        row.append(b);
      }
      content.insertBefore(row, collection.previousElementSibling);
      row.before(create('h3', 'Recent models'));
    }
    if (failed) notice.textContent = 'Autosave unavailable. Save a file before leaving.';
    render();
  }
  return { record, open };
}
