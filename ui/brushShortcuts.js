// The first click after F confirms a setting. Consume it before the sculpt
// and camera handlers, so resizing cannot accidentally leave a dab.
export function brushShortcuts({ on, canvas, radius, strength, enabled, preview, hint }) {
  let hover, edit;
  function adjust(input, dx) {
    input.value = String(edit.value + (dx * (input.max - input.min)) / 260);
    input.dispatchEvent(new Event('input'));
    const output = input.parentElement.querySelector('output');
    hint.textContent =
      output.textContent +
      (edit.id == null ? ' · Click or Enter to set · Esc to cancel' : ' · Release to set');
    preview(edit.anchor);
  }
  function begin(input, anchor, id) {
    edit = { input, anchor, id, value: input.valueAsNumber, help: hint.textContent };
    adjust(input, 0);
  }
  function finish(cancel = false) {
    if (!edit) return;
    if (cancel) adjust(edit.input, 0);
    hint.textContent = edit.help;
    edit = null;
  }
  function consume(e) {
    e.stopImmediatePropagation();
    e.preventDefault();
  }
  on(window, 'keydown', (e) => {
    if (document.querySelector('dialog[open]')) return;
    if (edit) {
      if (e.key === 'Escape' || e.key === 'Enter') finish(e.key === 'Escape');
      consume(e);
      return;
    }
    if (
      !hover ||
      !enabled() ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.repeat ||
      e.key.toLowerCase() !== 'f' ||
      e.target.matches?.('input:not([type=range],[type=checkbox]), textarea, select, [contenteditable=true]')
    )
      return;
    const input = e.shiftKey ? strength() : radius;
    if (input.parentElement.hidden) return;
    consume(e);
    begin(input, hover);
  });
  on(canvas, 'pointerdown', (e) => {
    if (edit) {
      consume(e);
      finish(e.button !== 0);
    } else if (e.altKey && e.button === 2 && enabled() && !radius.parentElement.hidden) {
      consume(e);
      canvas.setPointerCapture(e.pointerId);
      begin(radius, e, e.pointerId);
    }
  });
  on(canvas, 'pointermove', (e) => {
    if (e.pointerType === 'mouse' || e.pointerType === 'pen') hover = e;
    if (!edit || (edit.id != null && edit.id !== e.pointerId)) return;
    consume(e);
    adjust(edit.input, e.clientX - edit.anchor.clientX);
  });
  on(canvas, 'pointerleave', () => {
    hover = null;
    if (edit?.id == null) finish(true);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    on(canvas, type, (e) => {
      if (edit?.id !== e.pointerId) return;
      consume(e);
      finish(type !== 'pointerup');
    });
  }
  on(window, 'blur', () => {
    hover = null;
    finish(true);
  });
}
