import { action, create, dialog } from './studio.js';
import {
  createElement,
  Crown,
  Gem,
  Feather,
  Sword,
  Shirt,
  Shield,
  Hand,
  Footprints,
  CircleDot,
  ArrowUpRight,
  Check,
} from 'lucide';

// Rows follow the equipment window. Empty cells leave the figure's outline visible.
const slots = [
  [0, 'Head', Crown],
  [1, 'Cape', Feather],
  [2, 'Neck', Gem],
  [13, 'Ammo', ArrowUpRight],
  [3, 'Main hand', Sword],
  [4, 'Body', Shirt],
  [5, 'Off hand', Shield],
  [7, 'Legs', null],
  [9, 'Gloves', Hand],
  [10, 'Boots', Footprints],
  [12, 'Ring', CircleDot],
];
const icon = (symbol) =>
  createElement(symbol ?? [['path', { d: 'M6 3h12l2 18h-6l-2-11-2 11H4L6 3Zm0 4h12' }]], {
    class: 'lucide',
    'aria-hidden': 'true',
  });

export function equipmentBuilder(current, query, apply, canAdd) {
  const { content, box, notice, active } = dialog('RS3 equipment');
  let body = current?.body ?? 'male',
    gear = current?.gear.slice() ?? [],
    selected = 0,
    token = 0,
    timer;
  const top = create('div', null, 'toolRow gearTop');
  const bodies = ['male', 'female'].map((value) =>
    action(value === 'male' ? 'Male' : 'Female', () => {
      body = value;
      render();
      search();
    }),
  );
  const reset = action('Clear all', () => {
    gear = [];
    render();
    search();
  });
  top.append(create('strong', 'Body'), ...bodies, reset);
  const main = create('div', null, 'gearMain'),
    grid = create('div', null, 'gearGrid'),
    pane = create('div', null, 'gearPane');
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
    more = action('Check more matches', () => search(nextPage));
  status.setAttribute('role', 'status');
  let nextPage = 0;
  heading.append(title, remove);
  pane.append(heading, chosen, input, status, list, more);
  const buttons = slots.map(([slot, label, symbol]) => {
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
  const helper = canAdd
    ? 'Loading replaces the assembly, pose and paint. Add to scene keeps them.'
    : 'Choose a slot or load plain clothes. No player name or portrait is needed.';
  function render() {
    notice.textContent = helper;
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
  async function search(page = 0) {
    clearTimeout(timer);
    const stamp = ++token,
      q = input.value.trim();
    more.hidden = true;
    if (!page) list.replaceChildren();
    status.textContent = 'Checking wearable items…';
    try {
      const data = await query('search', { kind: 'player', body, slot: selected, q, page });
      if (!active() || stamp !== token) return;
      for (const it of data.entries) {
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
        b.append(label, create('small', '#' + it.id), icon(Check));
        list.append(b);
      }
      more.hidden = !data.more;
      nextPage = page + 1;
      status.textContent = list.childElementCount
        ? q
          ? 'Matching items'
          : 'Suggested items'
        : data.more
          ? 'No match in this batch.'
          : 'No wearable match for this slot. Try an RS3 item ID.';
    } catch (e) {
      if (stamp === token && active()) status.textContent = e.message;
    }
  }
  input.oninput = () => {
    clearTimeout(timer);
    token++;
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
      token++;
    },
    { once: true },
  );
  async function submit(append) {
    const appearance = 'rs3:' + JSON.stringify({ body, items: gear.map((g) => g.id) });
    box.close();
    const error = await apply(appearance, append);
    if (error && content.isConnected && !box.open) {
      box.showModal();
      notice.textContent = error.message;
    }
  }
  render();
  search();
}
