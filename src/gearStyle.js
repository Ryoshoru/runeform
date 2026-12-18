// RS3 item params link the base item to each Treasure Trails dye and
// the weapon to a separate worn mesh and animation-set struct.
const dyeParams = [4688, 4689, 4690, 5439, 6894, 8739, 8840];
const param = (d, key) => d?.extra?.find((x) => x.prop === key)?.intvalue;
const valid = (id) => Number.isInteger(id) && id > 0 && id !== 65535;
const named = /\s*\((?:barrows|shadow|third age|blood|ice|aurora|soul)\)/i;
const colour =
  /\b(?:red|orange|yellow|green|blue|purple|violet|pink|black|white|grey|gray|cyan|teal|turquoise|brown|cream|gold|golden|rainbow|lime|magenta)\b/i;
const family = (name) => name.replaceAll('_', ' ').replace(colour, '#').toLowerCase();
const hasDyes = (item) => dyeParams.some((key) => valid(param(item, key)));

export function styleFlags(item) {
  const hand = [3, 5].includes(item.equipSlotId);
  return {
    ...(hand && valid(param(item, 2820)) ? { sheath: true } : {}),
    ...(hand && valid(param(item, 686)) ? { stance: true } : {}),
    ...(hasDyes(item) || (named.test(item.name) && valid(param(item, 4338))) ? { variants: true } : {}),
  };
}

// A snapshot-local shortlist for colour families such as partyhats. Internal
// aliases alone are insufficient, so verify display names and slots as well.
export function colourFamily(index, gear) {
  if (!colour.test(gear.name)) return [];
  const key = family(gear.name);
  return index.filter((it) => it.slot === gear.slot && family(it.name) === key);
}

export async function variations(source, id, body, wearable) {
  const item = await source.getObject('items', id);
  const current = wearable(item, id, body);
  if (!current) return [];
  let base = item,
    baseId = id;
  if (!hasDyes(item) && current.variants) {
    baseId = param(item, 4338);
    base = await source.getObject('items', baseId);
    // Keep an augmented weapon augmented when switching dyes.
    if (/^Augmented /i.test(item.name) && valid(param(base, 5551))) {
      baseId = param(base, 5551);
      base = await source.getObject('items', baseId);
    }
    const used = param(base, 3382);
    if (valid(used) && !dyeParams.some((key) => param(base, key) === id)) {
      const other = await source.getObject('items', used);
      if (dyeParams.some((key) => param(other, key) === id)) {
        base = other;
        baseId = used;
      }
    }
  }
  const ids = new Set([baseId, ...dyeParams.map((key) => param(base, key)).filter(valid)]);
  if (colour.test(current.name)) {
    const key = family(current.name);
    for (const [other, alias] of await source.catalog('item')) {
      if (family(alias) === key) ids.add(other);
      if (ids.size >= 24) break;
    }
  }
  const choices = await Promise.all(
    [...ids].map(async (other) => {
      try {
        const d = await source.getObject('items', other);
        const it = wearable(d, other, body);
        if (it?.slot !== current.slot) return;
        if (
          family(it.name) === family(current.name) ||
          it.name.replace(named, '') === current.name.replace(named, '')
        )
          return it;
      } catch {
        /* Missing variant in this snapshot. */
      }
    }),
  );
  return choices.filter(Boolean);
}

export const hasColourName = (name) => colour.test(name);

export function checkDyes(dyes, gear) {
  if (dyes === undefined) return {};
  const code = (v) => Number.isInteger(v) && v >= 0 && v <= 65535;
  if (
    !dyes ||
    typeof dyes !== 'object' ||
    Array.isArray(dyes) ||
    Object.entries(dyes).some(
      ([id, pairs]) =>
        !gear.some((g) => String(g.id) === id) ||
        !Array.isArray(pairs) ||
        pairs.length > 64 ||
        pairs.some((p) => !Array.isArray(p) || p.length !== 2 || !p.every(code)),
    )
  )
    throw Error('Check the equipment colour settings.');
  return dyes;
}

export function weaponMesh(item) {
  return param(item, 2820);
}

export async function weaponPose(source, gear, definitions, mode = 'original') {
  const hands = gear.filter((g) => g.slot === 3 || g.slot === 5);
  const main = hands.find((g) => g.slot === 3) ?? hands[0];
  // A struct may only contain attack effects (for example a cosmetic
  // shield). Advertise a stance only when the struct has its motion set.
  let struct;
  if (main?.stance) {
    try {
      struct = await source.getObject('structs', param(definitions.get(main.id), 686));
    } catch (error) {
      if (mode !== 'original' && mode !== 'sheathed') throw error;
    }
    main.drawn = valid(param(struct, 2954));
    main.combat = valid(param(struct, 2955));
  }
  if (mode === 'original') return;
  if (!main) throw Error('Equip a weapon first.');
  let group = 2699;
  if (mode === 'sheathed') {
    if (!hands.every((g) => g.sheath)) throw Error('No sheathed model for this equipment.');
  } else {
    if (!['drawn', 'combat'].includes(mode) || !main.stance) throw Error('No stance for this weapon.');
    group = param(struct, mode === 'drawn' ? 2954 : 2955);
    if (!valid(group)) throw Error('No matching stance in this snapshot. Choose Original.');
  }
  const animations = await source.getObject('animgroupconfigs', group);
  const idle = animations.baseAnims?.idle;
  const sequence = valid(idle) && idle !== 32767 ? idle : animations.idleVariations?.[0]?.animid;
  if (!valid(sequence) || sequence === 32767) throw Error('No idle in this snapshot. Choose Original.');
  return { group, sequence };
}
