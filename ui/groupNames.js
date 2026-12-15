// Display names belong to scene instances, never to the cache or the player profile.
export const nameLimit = 48;
export const cleanName = (value) =>
  value
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
export function validDisplayName(value) {
  return (
    value === undefined ||
    (typeof value === 'string' && value.length > 0 && value.length <= nameLimit && cleanName(value) === value)
  );
}
export function groupNames(actors, sources, groups) {
  const labels = new Map(),
    used = new Set();
  // Reserve explicit names first, then disambiguate equal cache names.
  const key = (text) => text.normalize().toLowerCase();
  const reserve = (id, name, number = false) => {
    let n = 1,
      label = name;
    while (number || used.has(key(label))) {
      label = name + ' ' + n++;
      number = false;
    }
    used.add(key(label));
    labels.set(id, label);
  };
  const counts = new Map();
  for (const id of groups) {
    const custom = sources[id].displayName;
    if (custom) reserve(id, custom);
    else {
      const k = key(actors[id].name);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  }
  for (const id of groups)
    if (!labels.has(id)) {
      const name = actors[id].name;
      reserve(id, name, counts.get(key(name)) > 1);
    }
  return groups.map((id) => labels.get(id));
}
export function sceneTitle(names) {
  if (names.length <= 2) return names.join(' + ');
  return names.slice(0, 2).join(' + ') + ' + ' + (names.length - 2) + ' more';
}
