// Playwright-only. Record operation names and durations, never model or project payloads.
(() => {
  const events = (window.runeTimings = []);
  const now = () => performance.now();
  function record(name, start, duration = now() - start) {
    events.push({ name, start: Math.round(start), ms: Math.round(duration * 10) / 10 });
  }
  if (PerformanceObserver.supportedEntryTypes.includes('longtask'))
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) record('longtask', e.startTime, e.duration);
    }).observe({ type: 'longtask', buffered: true });

  function task(d) {
    if (d.endpoint) return 'cache/' + d.endpoint;
    if (d.format) return 'export/' + d.format;
    if (d.scan) return 'inspect/' + d.scan;
    if (d.visibility) return 'visibility';
    if (d.reuseBase) return 'base';
    if (d.preset) return 'mesh/' + d.preset + '/' + d.levels;
    for (const key of [
      'editTerrain',
      'plan',
      'excluded',
      'compare',
      'review',
      'recolor',
      'poseScan',
      'distances',
    ])
      if (d[key] != null) return key;
    return 'other';
  }

  window.Worker = class extends Worker {
    constructor(...args) {
      super(...args);
      this.pending = new Map();
      this.addEventListener('message', ({ data }) => {
        const job = this.pending.get(data.id);
        if (!job) return;
        this.pending.delete(data.id);
        record(job.name, job.start);
      });
    }
    postMessage(data, ...args) {
      const start = now();
      const name = task(data);
      // Private MessagePort replies bypass the worker message handler.
      if (!data.reply) this.pending.set(data.id, { name, start });
      super.postMessage(data, ...args);
      if (now() - start > 1) record('send/' + name, start);
    }
  };

  document.addEventListener(
    'click',
    ({ target }) => {
      const button = target.closest('button,input,summary');
      if (!button) return;
      const label = button.id || button.classList[0] || button.parentElement.id || button.tagName;
      const start = now();
      requestAnimationFrame(() => requestAnimationFrame(() => record('frame/' + label, start)));
    },
    true,
  );
})();
