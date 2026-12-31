import { wallTree } from './wallRay.js';
import { probeWalls } from './wallProbes.js';

const helpers = [];
// Keep the module warm between print edits without holding it for an idle tab.
const idleMs = 60000;
let busy = false,
  disabled = false,
  idleTimer;

function close() {
  clearTimeout(idleTimer);
  for (const helper of helpers) helper.terminate();
  helpers.length = 0;
}

// Keep a logical core free for the UI. Cap copied data on large scenes.
// Start with one helper and add another for each full 20,000 faces.
export function helperCount(faces, cores) {
  if (faces < 16000 || !cores || cores < 3) return 0;
  return Math.min(3, cores - 2, Math.max(1, Math.floor(faces / 20000)), Math.floor(250000 / faces));
}

function disable() {
  disabled = true;
  close();
}

// Overlap startup with repair. For a medium unsmoothed preview warm
// at most one helper if the next 4x edit would need it. Never dispatch
// a scan below the normal threshold.
export function prepareWallWorkers(faces, preview = false) {
  const cores = globalThis.navigator?.hardwareConcurrency;
  const count =
    helperCount(faces, cores) || (preview && faces >= 8000 ? Math.min(1, helperCount(faces * 4, cores)) : 0);
  if (!count || busy || disabled || typeof Worker === 'undefined') return 0;
  clearTimeout(idleTimer);
  try {
    while (helpers.length < count) {
      const helper = new Worker(new URL('./wallWorker.js', import.meta.url), { type: 'module' });
      helper.onerror = (error) => {
        error.preventDefault();
        disable();
      };
      helpers.push(helper);
    }
    idleTimer = setTimeout(close, idleMs);
    return count;
  } catch {
    disable();
    return 0;
  }
}

function dispatch(helper, job, tree, lane, session) {
  return new Promise((resolve, reject) => {
    helper.onmessage = ({ data }) => {
      helper.onmessage = helper.onmessageerror = helper.onerror = null;
      resolve(data);
    };
    helper.onmessageerror = reject;
    helper.onerror = (error) => {
      error.preventDefault();
      reject(error);
    };
    // Reinforcement changes positions only. Reuse indices exclusively
    // within that pair of scans. A different job (even on the same typed
    // array) or a replacement worker always gets fresh topology.
    const reuse = session && helper.session === session;
    helper.session = reuse ? undefined : session;
    helper.postMessage({
      job: { ...job, faces: reuse ? null : job.faces, normals: undefined },
      tree,
      lane,
      retain: !!session && !reuse,
    });
  });
}

export async function wallScans(input, source, session) {
  const tree = wallTree(source, input.faces.length / 3);
  const count = prepareWallWorkers(input.faces.length / 3);
  const serial = () => [probeWalls({ ...input, lanes: 1 }, tree, 0)];
  if (!count) return serial();

  busy = true;
  clearTimeout(idleTimer);
  let timeout;
  try {
    const job = { ...input, lanes: count + 1 };
    const pending = helpers.slice(0, count).map((w, i) => dispatch(w, job, tree, i + 1, session));
    // The existing print worker always performs its share.
    const local = probeWalls(job, tree, 0);
    const remote = await Promise.race([
      Promise.all(pending),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(Error('Wall worker timeout')), 60000);
      }),
    ]);
    idleTimer = setTimeout(close, idleMs);
    return [local, ...remote];
  } catch {
    // A blocked nested worker or a failed download must never leave a
    // partial wall report. Retry the entire scan on the print worker.
    disable();
    return serial();
  } finally {
    clearTimeout(timeout);
    busy = false;
  }
}
