// Cached values belong to a single snapshot. Share pending decodes as well
// as completed results. Never pin a failed request or an oversized surface.
export function bounded(limit, budget, weight) {
  const values = new Map(),
    pending = new Map();
  let bytes = 0;
  return function read(key, load) {
    const hit = values.get(key);
    if (hit) {
      values.delete(key);
      values.set(key, hit);
      return Promise.resolve(hit.value);
    }
    if (pending.has(key)) return pending.get(key);
    const task = Promise.resolve()
      .then(load)
      .then((value) => {
        const size = weight(value);
        if (size > 0 && size <= budget) {
          while (values.size >= limit || bytes + size > budget) {
            const oldest = values.keys().next().value;
            bytes -= values.get(oldest).size;
            values.delete(oldest);
          }
          bytes += size;
          values.set(key, { value, size });
        }
        return value;
      })
      .finally(() => pending.delete(key));
    pending.set(key, task);
    return task;
  };
}
export function partBytes(p) {
  if (!p?.colors || !p.markers || p.fallback) return 0;
  return (
    512 +
    8 * (p.xyz.length + p.colors.length + p.markers.length) +
    (p.layers ?? []).reduce((n, l) => n + l.corners.length * 8, 0) +
    Object.values(p.maps ?? {}).reduce((n, img) => n + img.pixels.length * 2, 0)
  );
}
