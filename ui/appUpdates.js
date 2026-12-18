// Never reload a working scene in response to a background update.
export function appUpdates($) {
  // A tab can still have the pre-update HTML during the first migration.
  if (!$('appBuild')) return;
  const running = document.querySelector('meta[name="runeform-build"]').content;
  $('appBuild').textContent = 'Runeform ' + running;
  const sw = navigator.serviceWorker;
  const button = $('checkUpdate');
  const status = $('updateStatus');
  if (!sw) {
    status.textContent = 'Reload online to check for updates.';
    return;
  }
  function ask() {
    const worker = sw.controller;
    if (worker?.state === 'activating') worker.addEventListener('statechange', ask, { once: true });
    else if (worker?.state === 'activated') worker.postMessage('runeform-version');
  }
  let ready = false;
  sw.addEventListener('controllerchange', ask);
  sw.addEventListener('message', ({ data, source }) => {
    if (source !== sw.controller || data?.type !== 'runeform-version' || !data.build) return;
    ready = data.build !== running;
    $('settingsButton').classList.toggle('updateReady', ready);
    const label = ready ? 'Settings · Update ready' : 'Settings';
    $('settingsButton').title = label;
    $('settingsButton').setAttribute('aria-label', label);
    button.textContent = ready ? 'Reload to update' : 'Check for updates';
    status.textContent = ready ? 'Update ready. Save your project before reloading.' : 'Up to date.';
  });
  sw.register('./offline.js', { updateViaCache: 'none' }).then(async (reg) => {
    button.hidden = false;
    let last = Date.now();
    async function check() {
      if (button.disabled || ready) return;
      last = Date.now();
      status.textContent = 'Checking for updates…';
      button.disabled = true;
      try {
        await reg.update();
        const worker = reg.installing ?? reg.waiting ?? reg.active;
        if (worker && worker.state !== 'activated') {
          status.textContent = 'Downloading update…';
          await new Promise((resolve, reject) => {
            worker.addEventListener('statechange', () => {
              if (worker.state === 'activated') resolve();
              if (worker.state === 'redundant') reject();
            });
          });
        }
        ask();
      } catch {
        if (!ready) status.textContent = 'Could not check for updates. Try again when online.';
      } finally {
        button.disabled = false;
      }
    }
    button.onclick = () => {
      if (!ready) return check();
      if (confirm('Reload Runeform now? Unsaved scene changes will be lost.')) location.reload();
    };
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && Date.now() - last >= 60000) check();
    });
    window.addEventListener('online', check);
    await sw.ready;
    ask();
    $('offlineStatus').textContent = 'App ready offline. Open a model and its poses online first to cache their data.';
  }).catch(() => {
    status.textContent = 'Offline access unavailable. Reload online for updates.';
  });
}
