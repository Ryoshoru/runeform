import { checkDyes } from './gearStyle.js';
import { osrsSlots, hiddenSlot } from './equipmentSlots.js';
import { osrsMesh } from './osrsMesh.js';
import { texturePart } from './osrsTexture.js';

const slots = [
  'Head',
  'Cape',
  'Neck',
  'Hand',
  'Torso',
  'Offhand',
  'Arms',
  'Legs',
  'Hair',
  'Gloves',
  'Boots',
  'Jaw',
];
// Default body kits, indexed by equipment slot. The female head already
// includes the jaw. Read model IDs from the selected snapshot, not an item icon.
export const defaultHair = (body) => bodies[body][8];
const bodies = {
  male: { 4: 18, 6: 26, 7: 36, 8: 0, 9: 33, 10: 42, 11: 14 },
  female: { 4: 56, 6: 61, 7: 70, 8: 45, 9: 67, 10: 79 },
};

export function kitModels(bytes) {
  let i = 0;
  while (i < bytes?.length) {
    const op = bytes[i++];
    if (op === 2 || op === 5) {
      const size = op === 2 ? 2 : 4,
        n = bytes[i++];
      if (n > 0 && i + n * size <= bytes.length)
        return Array.from({ length: n }, (_, j) => bytes.readUIntBE(i + j * size, size));
      break;
    }
    if (op === 1) i++;
    else if (op === 3) continue;
    else if (op >= 60 && op < 80) i += op < 70 ? 2 : 4;
    else if (op === 40 || op === 41) i += 1 + bytes[i] * 4;
    else break;
  }
  throw Error('Missing Old School body kit in this snapshot.');
}

function wornModels(item, body) {
  // Activity icons can pair the empty jaw placeholder (#596) with the
  // actual badge as their second mesh. Never send the empty mesh to the decoder.
  return ['', '1', '2']
    .map((suffix) => item[body + 'Model' + suffix])
    .filter((id) => Number.isInteger(id) && id >= 0 && id !== 65535 && !(item.wearpos1 === 11 && id === 596));
}

export function oldWearable(item, body) {
  const slot = item.wearpos1;
  if (!osrsSlots.includes(slot)) return null;
  const visible = wornModels(item, body).length > 0;
  if (!visible && !hiddenSlot(slot)) return null;
  const uses = [
    ...new Set([slot, item.wearpos2, item.wearpos3].filter((x) => Number.isInteger(x) && x >= 0 && x <= 13)),
  ];
  return { slot, uses, visible, name: item.name || 'Item ' + item.id, id: item.id };
}
export function oldStyles(kits, body) {
  const styles = [];
  for (const [id, bytes] of kits) {
    if (bytes[0] !== 1 || bytes[1] !== (body === 'male' ? 0 : 7) || bytes[2] === 3) continue;
    try {
      if (kitModels(bytes).length) styles.push(id);
    } catch {
      /* Incomplete kit. */
    }
  }
  return styles;
}
export function outfitParts(body, items, kits, hairstyle) {
  if (!Object.hasOwn(bodies, body)) throw Error('Choose a body type.');
  const used = new Map(),
    parts = [];
  for (const item of items) {
    const slot = item.wearpos1,
      name = item.name || 'Item ' + item.id;
    const ids = wornModels(item, body);
    if (!slots[slot] || !ids.length) throw Error(name + ' has no wearable model for this body.');
    for (const s of new Set([slot, item.wearpos2, item.wearpos3])) {
      if (!slots[s]) continue;
      if (used.has(s))
        throw Error(used.get(s) + ' and ' + name + ' both use the ' + slots[s].toLowerCase() + ' slot.');
      used.set(s, name);
    }
    for (const id of ids)
      parts.push({
        id,
        slot: slot === 11 ? 'Icon' : slots[slot],
        title: name,
        def: item,
        offset: item[body + 'Offset'] || 0,
      });
  }
  for (const [slot, kit] of Object.entries({ ...bodies[body], 8: hairstyle ?? bodies[body][8] })) {
    if (used.has(+slot)) continue;
    for (const id of kitModels(kits.get(kit)))
      parts.push({ id, slot: slots[slot], title: 'Body kit ' + kit, offset: 0 });
  }
  return parts;
}

export async function outfit(cache, appearance, portrait = false) {
  if (!appearance?.startsWith('osrs:') || appearance.length > 2048)
    throw Error('Name lookup is available in RS3 only. Choose an Old School outfit.');
  const { body, items, colors, hairstyle, dyes: custom } = JSON.parse(appearance.slice(5));
  if (
    !Array.isArray(items) ||
    items.length > osrsSlots.length ||
    items.some((n) => !Number.isInteger(n) || n < 0 || n > 999999) ||
    !Array.isArray(colors) ||
    colors.length !== 5 ||
    colors.some((v) => !/^#[0-9a-f]{6}$/i.test(v))
  )
    throw Error('Check the outfit item IDs and colours.');
  const [files, version, kits] = await Promise.all([
    cache.configs('item'),
    cache.version(),
    cache.files(2, 3),
  ]);
  const equipment = items.map((id) => cache.definition('item', id, files, version));
  const gear = equipment.map((item) => oldWearable(item, body));
  if (gear.some((it) => !it) || new Set(gear.map((it) => it.slot)).size !== gear.length)
    throw Error('Choose one wearable item per slot.');
  if (hairstyle !== undefined && !oldStyles(kits, body).includes(hairstyle))
    throw Error('Invalid hairstyle.');
  const overrides = checkDyes(custom, gear);
  const used = new Map(equipment.map((item) => [item.id, new Set()]));
  const models = outfitParts(
    body,
    equipment.filter((_, i) => gear[i].visible),
    kits,
    hairstyle,
  );
  const dyes = new Map([4550, 6798, 8741, 25238, 4626].map((h, i) => [h, parseInt(colors[i].slice(1), 16)]));
  const parts = await Promise.all(
    models
      .filter((p) => !portrait || p.slot === 'Hair' || p.slot === 'Jaw')
      .map(async ({ id, slot, title, def, offset }) => {
        const extra = {};
        if (def) {
          extra.used = used.get(def.id);
          const change = new Map(overrides[def.id]);
          if (change.size && def.recolorFrom)
            def = {
              ...def,
              recolorTo: def.recolorFrom.map((from, i) => change.get(from) ?? def.recolorTo[i]),
            };
        }
        if (!def) {
          extra.dyes = new Map(dyes);
          if (slot === 'Hair' || slot === 'Jaw') extra.dyes.set(0, dyes.get(6798));
        }
        const p = osrsMesh(await cache.source.getFile(7, id), id, def, undefined, extra);
        for (let i = 2; i < p.xyz.length; i += 3) p.xyz[i] -= offset;
        return texturePart({ ...p, slot, title, offsetZ: offset }, extra.textures, (id) => cache.texture(id));
      }),
  );
  equipment.forEach((item, i) => {
    gear[i].channels = Array.from(item.recolorFrom ?? [], (from, k) => [from, item.recolorTo[k]]).filter(
      ([from]) => used.get(item.id).has(from),
    );
  });
  return {
    id: 'avatar',
    kind: 'player',
    name: 'Old School adventurer',
    oldschool: true,
    choices: ['Body'],
    variant: 0,
    appearance,
    outfit: { body, gear, colors, hairstyle, dyes: overrides },
    parts,
  };
}
