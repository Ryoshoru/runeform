// One entry per completed edit. Camera changes, preview frames and selecting
// a different actor are navigation. Keep them out of the undo sequence.
export function studioHistory(replay, limit = 60) {
  const entries = [];
  let cursor = 0,
    buttons;
  function sync() {
    if (!buttons) return;
    for (const [button, entry, verb, shortcut] of [
      [buttons.undo, entries[cursor - 1], 'Undo', 'Ctrl+Z'],
      [buttons.redo, entries[cursor], 'Redo', 'Ctrl+Y'],
    ]) {
      button.disabled = !entry;
      const label = entry ? verb + ' ' + entry.label : 'Nothing to ' + verb.toLowerCase();
      button.title = entry ? label + ' (' + shortcut + ')' : label;
      button.setAttribute('aria-label', label);
    }
  }
  function travel(step) {
    const entry = entries[step < 0 ? cursor - 1 : cursor];
    if (!entry || !replay(entry, step < 0 ? entry.before : entry.after)) return;
    cursor += step;
    sync();
  }
  return {
    add(entry) {
      if (JSON.stringify(entry.before) === JSON.stringify(entry.after)) return;
      entries.splice(cursor);
      entries.push(entry);
      if (entries.length > limit) entries.shift();
      cursor = entries.length;
      sync();
    },
    bind(undo, redo) {
      buttons = { undo, redo };
      undo.onclick = () => travel(-1);
      redo.onclick = () => travel(1);
      sync();
    },
    travel,
  };
}
