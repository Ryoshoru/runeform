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

export function outfitParts(body, items, kits) {
  if (!Object.hasOwn(bodies, body)) throw Error('Choose a body type.');
  const used = new Map(),
    parts = [];
  for (const item of items) {
    const slot = item.wearpos1,
      name = item.name || 'Item ' + item.id;
    const ids = ['', '1', '2']
      .map((n) => item[body + 'Model' + n])
      .filter((v) => Number.isInteger(v) && v >= 0 && v !== 65535);
    if (!slots[slot] || !ids.length) throw Error(name + ' has no wearable model for this body.');
    for (const s of new Set([slot, item.wearpos2, item.wearpos3])) {
      if (!slots[s]) continue;
      if (used.has(s))
        throw Error(used.get(s) + ' and ' + name + ' both use the ' + slots[s].toLowerCase() + ' slot.');
      used.set(s, name);
    }
    for (const id of ids)
      parts.push({ id, slot: slots[slot], title: name, def: item, offset: item[body + 'Offset'] || 0 });
  }
  for (const [slot, kit] of Object.entries(bodies[body])) {
    if (used.has(+slot)) continue;
    for (const id of kitModels(kits.get(kit)))
      parts.push({ id, slot: slots[slot], title: 'Body kit ' + kit, offset: 0 });
  }
  return parts;
}

export async function outfit(cache, appearance) {
  if (!appearance?.startsWith('osrs:') || appearance.length > 2048)
    throw Error('Name lookup is available in RS3 only. Choose an Old School outfit.');
  const { body, items, colors } = JSON.parse(appearance.slice(5));
  if (
    !Array.isArray(items) ||
    items.length > 12 ||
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
  const models = outfitParts(body, equipment, kits);
  const dyes = new Map([4550, 6798, 8741, 25238, 4626].map((h, i) => [h, parseInt(colors[i].slice(1), 16)]));
  const parts = await Promise.all(
    models.map(async ({ id, slot, title, def, offset }) => {
      const extra = {};
      if (!def) {
        extra.dyes = new Map(dyes);
        if (slot === 'Hair' || slot === 'Jaw') extra.dyes.set(0, dyes.get(6798));
      }
      const p = osrsMesh(await cache.source.getFile(7, id), id, def, undefined, extra);
      for (let i = 2; i < p.xyz.length; i += 3) p.xyz[i] -= offset;
      return texturePart({ ...p, slot, title, offsetZ: offset }, extra.textures, (id) => cache.texture(id));
    }),
  );
  return {
    id: 'avatar',
    kind: 'player',
    name: 'Old School adventurer',
    oldschool: true,
    choices: ['Body'],
    variant: 0,
    appearance,
    parts,
  };
}
