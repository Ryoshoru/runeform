let worker,
  sequence = 0;
const pending = new Map();
const build = document.querySelector('meta[name="runeform-build"]')?.content;
export function request(endpoint, params) {
  if (!worker) {
    worker = new Worker(new URL('./cache.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const task = pending.get(data.id);
      if (!task) return;
      pending.delete(data.id);
      if (data.error) task.reject(Error(data.error));
      else task.resolve(data.result);
    };
    worker.onerror = (e) => {
      for (const task of pending.values())
        task.reject(Error(e.message || 'Unable to start the model decoder. Reload the page.'));
      pending.clear();
      worker.terminate();
      worker = null;
    };
  }
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, endpoint, params, build });
  });
}
