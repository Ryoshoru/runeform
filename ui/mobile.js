// The same controls and worker state survive rotations, folds and window resizing.
export function mobileLayout($, stopPainting, leavePose, leavePrint) {
  const compact = matchMedia('(max-width: 1023px), (max-height: 540px)');
  const root = document.body;
  const buttons = Array.from($('dock').querySelectorAll('button'));
  const chip = $('topview').querySelector('.chip');
  const source = $('cacheSource');
  const title = {
    browse: 'Browse models',
    parts: 'Parts & pose',
    colour: 'Colour',
    print: 'Print setup',
    save: 'Export',
  };
  const offsets = {};
  const scrollTargets = { save: 'right', colour: 'paint', browse: 'results' };
  const scroller = (id) => $(scrollTargets[id] ?? 'scroll');
  function expand(value) {
    root.classList.toggle('expanded', value);
    $('resizeSheet').setAttribute('aria-label', value ? 'Shrink panel' : 'Expand panel');
  }
  function change(id) {
    const old = root.dataset.panel;
    if (old === 'parts' && id !== 'parts') leavePose();
    if (old === 'print' && id !== 'print') leavePrint();
    if (old) offsets[old] = scroller(old).scrollTop;
    if (id) {
      stopPainting();
      root.dataset.panel = id;
      $('sheetTitle').textContent = title[id];
    } else delete root.dataset.panel;
    expand(false);
    for (const b of buttons) {
      const current = b.dataset.panel === id;
      b.classList.toggle('on', current);
      b.setAttribute('aria-expanded', String(current));
    }

    // Keep the actual mesh verdict available at the point of export.
    if (!compact.matches) $('outputSummary').append($('check'));
    else if (id === 'save') $('save').prepend($('check'));
    else if ($('check').parentElement !== $('printSetup')) $('printSetup').append($('check'));
    $('panels').scrollTop = 0;
    if (id) scroller(id).scrollTop = offsets[id] ?? 0;
  }
  function open(id) {
    if (compact.matches && root.dataset.panel !== id) {
      root.classList.remove('focusView');
      change(id);
    }
  }
  function close() {
    if (root.dataset.panel) change(null);
  }
  function focus(on) {
    close();
    if (on) stopPainting();
    root.classList.toggle('focusView', on);
    $(on ? 'restoreView' : 'focusView').focus({ preventScroll: true });
  }
  $('focusView').onclick = () => focus(true);
  $('restoreView').onclick = () => focus(false);
  $('closeSheet').onclick = () => {
    const active = buttons.find((b) => b.classList.contains('on'));
    close();
    active?.focus({ preventScroll: true });
  };
  for (const b of buttons) {
    b.setAttribute('aria-controls', 'panels');
    b.onclick = () => change(root.dataset.panel === b.dataset.panel ? null : b.dataset.panel);
  }
  $('resizeSheet').onclick = () => expand(!root.classList.contains('expanded'));
  let start;
  $('sheetBar').onpointerdown = (e) => {
    if (e.target.closest('button') || !$('resizeSheet').offsetWidth) return;
    start = e.clientY;
    $('sheetBar').setPointerCapture(e.pointerId);
  };
  $('sheetBar').onpointercancel = () => {
    start = null;
  };
  $('sheetBar').onpointerup = (e) => {
    if (start == null) return;
    const dy = e.clientY - start;
    start = null;
    if (dy < -28) expand(true);
    else if (dy > 28) {
      if (root.classList.contains('expanded')) expand(false);
      else close();
    }
  };
  document.addEventListener('keydown', (e) => {
    if (!compact.matches || root.classList.contains('poseEditing') || document.querySelector('dialog[open]'))
      return;
    if (e.key.toLowerCase() === 'b' && !e.ctrlKey && !e.metaKey) root.classList.remove('focusView');
    if (e.key === 'Escape') {
      if (root.classList.contains('focusView')) focus(false);
      else close();
    }
  });
  // Some browsers leave the layout viewport behind the on-screen keyboard.
  const viewport = window.visualViewport;
  function fitKeyboard() {
    if (compact.matches && viewport?.scale === 1 && innerHeight - viewport.height > 110) {
      root.style.setProperty('--visible-height', viewport.height + 'px');
    } else root.style.removeProperty('--visible-height');
  }
  viewport?.addEventListener('resize', fitKeyboard);
  $('panels').addEventListener('focusin', (e) => {
    if (
      compact.matches &&
      e.target.matches('input[type=search],input[type=number]') &&
      $('resizeSheet').offsetWidth
    ) {
      expand(true);
      e.target.scrollIntoView({ block: 'nearest' });
    }
  });
  function sync() {
    fitKeyboard();
    root.classList.toggle('compact', compact.matches);
    root.classList.remove('focusView');
    change(null);
    if (compact.matches) {
      $('mobileTitle').append(chip);
      $('cacheChoice').append(source);
    } else {
      $('topview').prepend(chip);
      $('focusView').before(source);
      // The desktop column transition belongs to opening or closing Pose
      // studio. Interpolating from the compact rail puts the viewport in
      // the zero-width middle column while unfolding or resizing.
      for (const effect of root.querySelector('main').getAnimations())
        if (effect.transitionProperty === 'grid-template-columns') effect.finish();
    }
  }
  compact.addEventListener('change', sync);
  sync();
  return {
    open,
    close,
    closeBrowser: () => {
      if (root.dataset.panel === 'browse') close();
    },
    get active() {
      return compact.matches;
    },
  };
}
