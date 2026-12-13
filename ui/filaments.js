import { readTemplate, hex } from './project3mf.js';
import { action, create, dialog, stored, persist } from './studio.js';
import { lab, distance } from './palette.js';

export function closestSpools(colors, spools) {
  if (!spools.length) throw Error('Add a spool first.');
  const points = spools.map((c) => lab(c));
  return colors.map((c) => {
    const point = lab(c);
    const d = points.map((p) => distance(point, p));
    return spools[d.indexOf(Math.min(...d))];
  });
}
export function spoolEditor(swatches, apply, selectTemplate) {
  const { box, content, notice } = dialog('My filaments');
  const spools = stored('spools', []);
  const list = create('div', null, 'spoolList'),
    tools = create('div', null, 'toolRow');
  function draw() {
    list.replaceChildren();
    spools.forEach((s, i) => {
      const row = create('div', null, 'row');
      const name = create('input');
      name.value = s.name;
      name.maxLength = 48;
      name.placeholder = 'Spool name';
      const color = create('input');
      color.type = 'color';
      color.value = hex(s.color);
      color.setAttribute('aria-label', 'Spool ' + (i + 1) + ' colour');
      name.oninput = () => {
        s.name = name.value;
        save();
      };
      color.onchange = () => {
        s.color = parseInt(color.value.slice(1), 16);
        save();
      };
      row.append(
        color,
        name,
        action('Remove', () => {
          spools.splice(i, 1);
          draw();
          save();
        }),
      );
      const meta = create('div', null, 'row spoolMeta');
      for (const key of ['manufacturer', 'material']) {
        const field = create('input');
        field.value = s[key] ?? '';
        field.maxLength = 40;
        field.placeholder = key === 'material' ? 'Material' : 'Manufacturer';
        field.setAttribute('aria-label', field.placeholder + ' ' + (i + 1));
        field.oninput = () => {
          s[key] = field.value;
          save();
        };
        meta.append(field);
      }
      list.append(row, meta);
    });
  }
  function save() {
    notice.textContent = persist('spools', spools) ? 'Saved on this device.' : 'Could not save your library.';
  }
  function add(colors) {
    for (const c of new Set(colors))
      if (!spools.some((s) => s.color === c)) spools.push({ name: 'Spool ' + (spools.length + 1), color: c });
    draw();
    save();
  }
  tools.append(
    action('Add spool', () => {
      spools.push({ name: '', color: 0xffffff });
      draw();
      save();
    }),
    action('Save current colours', () => add(swatches)),
    action(
      'Match model',
      () => {
        if (!spools.length) {
          notice.textContent = 'Add a spool first.';
          return;
        }
        apply(
          closestSpools(
            swatches,
            spools.map((s) => s.color),
          ),
        );
        box.close();
      },
      'tool primary',
    ),
  );
  content.append(
    create(
      'p',
      'Map each colour to the closest spool in OKLab. Similar regions can share a filament. Reset in Colour returns to the automatic palette.',
      'helper',
    ),
    list,
    tools,
  );
  const picker = create('input');
  picker.type = 'file';
  picker.accept = '.3mf';
  picker.hidden = true;
  const choose = action('Use a slicer project…', () => picker.click());
  content.append(
    create('h3', 'Painted 3MF · Beta'),
    create(
      'p',
      'Choose your own trusted Bambu Studio or OrcaSlicer project. Runeform keeps its settings, including any custom machine code, and matches colours to its first nine filaments. Check the settings before slicing.',
      'helper',
    ),
    picker,
    choose,
  );
  picker.onchange = async () => {
    try {
      const file = picker.files[0];
      if (!file) return;
      if (file.size > 100 * 1024 * 1024) throw Error('Use a smaller project file.');
      const template = readTemplate(new Uint8Array(await file.arrayBuffer()));
      selectTemplate(template);
      apply(closestSpools(swatches, template.colors));
      box.close();
    } catch (e) {
      notice.textContent = e.message;
    }
    picker.value = '';
  };
  draw();
}
