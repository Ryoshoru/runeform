import { Color, SRGBColorSpace } from 'three';
import { action, create } from './studio.js';

export function weaponChoices(select, gear, value) {
  const hands = gear.filter((g) => g.slot === 3 || g.slot === 5);
  const main = hands.find((g) => g.slot === 3) ?? hands[0];
  const options = [new Option('Original', 'original')];
  if (main?.stance && main.drawn !== false) options.push(new Option('Drawn', 'drawn'));
  if (hands.length && hands.every((g) => g.sheath)) options.push(new Option('Sheathed', 'sheathed'));
  if (main?.stance && main.combat !== false) options.push(new Option('Combat', 'combat'));
  select.replaceChildren(...options);
  select.parentElement.hidden = options.length === 1;
  select.value = options.some((o) => o.value === value) ? value : 'original';
  return select.value;
}

export function outfitRecipe({ body, gear, hairstyle, imported, appearance, colors, dyes, weapon }, old) {
  const items = gear.map((g) => g.id);
  const custom = Object.fromEntries(items.filter((id) => dyes?.[id]?.length).map((id) => [id, dyes[id]]));
  const config = JSON.stringify({
    body,
    items,
    hairstyle,
    ...(old ? { colors } : imported ? { accessories: true } : {}),
    ...(Object.keys(custom).length ? { dyes: custom } : {}),
    ...(weapon && weapon !== 'original' ? { weapon } : {}),
  });
  return imported ? { appearance, equipment: config } : { appearance: (old ? 'osrs:' : 'rs3:') + config };
}

// Match the renderer's packed game colours, including RS3's linear vertex tints.
function unpack(packed, old) {
  const h = packed >> 10,
    s = (packed >> 7) & 7,
    l = packed & 127;
  const c = new Color();
  if (old) c.setHSL((h + 0.5) / 64, (s + 0.5) / 8, l / 128, SRGBColorSpace);
  else c.setHSL(h / 63, s / 7, l / 127);
  return '#' + c.getHexString();
}
function pack(hex, old) {
  const c = new Color(hex);
  const { h, s, l } = old ? c.getHSL({}, SRGBColorSpace) : c.getHSL({});
  return old
    ? (Math.floor(h * 64) << 10) | (Math.min(7, Math.floor(s * 8)) << 7) | Math.min(127, Math.round(l * 128))
    : (Math.round(h * 63) << 10) | (Math.round(s * 7) << 7) | Math.round(l * 127);
}

export function colourControls(container, channels, overrides, old, change) {
  const values = new Map(overrides);
  const prismatic = !old && channels.every(([key]) => [16311, 16323, 16335, 16347].includes(key));
  const ramp = prismatic && channels.length > 1;
  const link = create('input');
  link.type = 'checkbox';
  link.checked = ramp;
  const reset = action('Reset colours', () => {
    values.clear();
    sync();
    change([]);
  });
  const title = create('div', null, 'row');
  title.append(create('strong', prismatic ? 'Prismatic colour' : 'Custom colours'), reset);
  container.append(title);
  if (ramp) {
    const label = create('label', 'Keep shading');
    label.prepend(link);
    container.append(label);
  }
  const grid = create('div', null, 'gearSwatches');
  const controls = channels.map(([key, base], i) => {
    const label = create('label', 'Region ' + (i + 1));
    const input = create('input');
    input.type = 'color';
    input.oninput = () => {
      const packed = pack(input.value, old);
      for (const [k, def] of channels) {
        if (!link.checked && key !== k) continue;
        const light = Math.max(0, Math.min(127, (packed & 127) + (def & 127) - (base & 127)));
        const colour = (packed & ~127) | light;
        if (colour === def) values.delete(k);
        else values.set(k, colour);
      }
      sync(input);
      change([...values]);
    };
    input.onchange = () => sync();
    label.prepend(input);
    grid.append(label);
    return { input, key, base };
  });
  function sync(active) {
    reset.disabled = !values.size;
    for (const { input, key, base } of controls)
      if (active !== input) input.value = unpack(values.get(key) ?? base, old);
  }
  sync();
  container.append(grid);
}
