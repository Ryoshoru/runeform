// Use individual translate so the default CSS position and any centering
// transform survive zoom, wrapping and a change of viewport size.
const resets = new Set();
export function resetTools() {
  for (const reset of resets) reset();
}
export function movable(bar, container, label) {
  const grip = document.createElement('button');
  grip.type = 'button';
  grip.className = 'grip';
  grip.title = 'Move ' + label.toLowerCase() + ' toolbar · Drag or use arrow keys · Double-click to reset';
  grip.setAttribute('aria-label', 'Move ' + label.toLowerCase() + ' toolbar');
  bar.prepend(grip);
  let move,
    x = 0,
    y = 0;
  function set(dx, dy) {
    const area = container.getBoundingClientRect(),
      box = bar.getBoundingClientRect();
    if (!box.width || !area.width) return;
    const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
    const zoom = box.width / bar.offsetWidth;
    x += clamp(dx, area.left + 4 - box.left, area.right - 4 - box.right) / zoom;
    y += clamp(dy, area.top + 4 - box.top, area.bottom - 4 - box.bottom) / zoom;
    bar.style.translate = x + 'px ' + y + 'px';
  }
  function reset() {
    x = y = 0;
    bar.style.removeProperty('translate');
  }
  grip.onpointerdown = (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    e.stopPropagation();
    grip.setPointerCapture(e.pointerId);
    move = [e.clientX, e.clientY];
  };
  grip.onpointermove = (e) => {
    if (!move || !grip.hasPointerCapture(e.pointerId)) return;
    set(e.clientX - move[0], e.clientY - move[1]);
    move = [e.clientX, e.clientY];
  };
  grip.onlostpointercapture = () => (move = null);
  grip.ondblclick = reset;
  grip.onkeydown = (e) => {
    if (e.key === 'Home') reset();
    else {
      const dir = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
      if (!dir) return;
      set(...dir.map((n) => n * (e.shiftKey ? 32 : 8)));
    }
    e.stopPropagation();
    e.preventDefault();
  };
  const observer = new ResizeObserver(() => {
    if (x || y) set(0, 0);
  });
  observer.observe(container);
  observer.observe(bar);
  resets.add(reset);
  return () => {
    observer.disconnect();
    resets.delete(reset);
  };
}
