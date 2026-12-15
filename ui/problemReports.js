import { bundle, makeIssue, scrubError } from './problemBundle.js';

const $ = (id) => document.getElementById(id);
const clock = () => new Date().toISOString();
const actions = [],
  errors = [];
function recent(list, limit, detail) {
  list.push({ at: clock(), ...detail });
  if (list.length > limit) list.shift();
}
export function activity(action, details = {}) {
  recent(actions, 30, { action, ...details });
}
export function problem(message, location = {}) {
  const values = ['playerName', 'appearance', 'baseName', 'query'].map((id) => $(id)?.value);
  for (const label of document.querySelectorAll('.assemblyTitle span')) values.push(label.textContent);
  recent(errors, 8, { ...location, message: scrubError(message, values) });
}

// Only use identifiers for known controls. Never log text fields, links,
// key presses, dropped files, URL parameters or arbitrary console output.
function observe() {
  const controls = new Map(
    Array.from(document.querySelectorAll('button[id],select[id],input[id]'))
      .filter((e) => !e.closest('#problemDialog'))
      .map((e) => [e, e.id]),
  );
  function log(e) {
    const target = e.target.closest('button,input,select');
    if (!target || target.closest('#problemDialog') || target.id.startsWith('report')) return;
    if ((e.type === 'click') !== (target.tagName === 'BUTTON')) return;
    const id = controls.get(target);
    if (id) {
      const value =
        target.type === 'checkbox'
          ? target.checked
          : target.tagName === 'SELECT'
            ? target.selectedIndex
            : target.type === 'range' || target.type === 'number'
              ? target.valueAsNumber
              : undefined;
      activity(id, { value });
    } else if (
      target.matches('#game button,#presets button,#formats button,#modes button,#dock button,#angles button')
    ) {
      activity(target.parentElement.id, {
        choice: target.value || target.dataset.panel || target.textContent.trim(),
      });
    } else if (target.matches('.ikModes button,.ikControls select,.ikPanel > select')) {
      activity('pose', { choice: target.value || target.getAttribute('aria-label') });
    }
  }
  document.addEventListener('click', log, true);
  document.addEventListener('change', log, true);
  window.addEventListener('error', (e) => {
    if (e.message) problem(e.message, { type: 'runtime', line: e.lineno, column: e.colno });
  });
  window.addEventListener('unhandledrejection', (e) =>
    problem(e.reason?.message ?? 'Unhandled rejection', { type: 'promise' }),
  );
  document.addEventListener('webglcontextlost', () => problem('WebGL context lost'), true);
}

// Keep the report queue independent of project history and cache eviction.
// Keys let the dialog list saved issues without loading large attachments.
function storage() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('runeform-reports', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('issues');
    req.onerror = req.onblocked = () => reject(Error('Report storage unavailable'));
    req.onsuccess = () => resolve(req.result);
  });
}
function request(db, method, ...args) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('issues', method.startsWith('get') ? 'readonly' : 'readwrite');
    const req = tx.objectStore('issues')[method](...args);
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error);
  });
}

function viewport(canvas, limit = 1280) {
  if (!canvas?.width || !canvas.height) return;
  const scale = Math.min(1, limit / canvas.width, limit / canvas.height);
  const target = document.createElement('canvas');
  target.width = Math.max(1, Math.round(canvas.width * scale));
  target.height = Math.max(1, Math.round(canvas.height * scale));
  const ctx = target.getContext('2d');
  ctx.fillStyle = '#19242d';
  ctx.fillRect(0, 0, target.width, target.height);
  ctx.drawImage(canvas, 0, 0, target.width, target.height);
  // The skeleton and handles are separate layers over the WebGL canvas.
  const pose = canvas.closest?.('.ikStage');
  if (pose?.querySelector('.ikLines') && !pose.classList.contains('ikPlaying')) {
    const rect = canvas.getBoundingClientRect();
    ctx.drawImage(pose.querySelector('.ikLines'), 0, 0, target.width, target.height);
    ctx.scale(target.width / rect.width, target.height / rect.height);
    const dots = pose.querySelectorAll('.ikDot:not([hidden])');
    for (const dot of [...dots].sort(
      (a, b) => a.classList.contains('selected') - b.classList.contains('selected'),
    )) {
      const box = dot.getBoundingClientRect();
      ctx.fillStyle = getComputedStyle(dot).backgroundColor;
      ctx.strokeStyle = '#19303b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      const x = box.x - rect.x,
        y = box.y - rect.y,
        r = box.width / 2;
      if (dot.classList.contains('pinned')) ctx.rect(x, y, box.width, box.height);
      else ctx.arc(x + r, y + r, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  return target.toDataURL('image/png');
}

function download(issues) {
  const blob = new Blob([bundle(issues)], { type: 'application/zip' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download =
    'Runeform-' +
    (issues.length === 1 ? 'issue' : 'issues-' + issues.length) +
    '-' +
    issues[0].captured.replace(/[:.]/g, '-') +
    '.zip';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

export function problemReports(capture) {
  observe();
  const box = $('problemDialog'),
    description = $('issueDescription'),
    image = $('issueImage'),
    sensitive = $('issuePrivate'),
    queue = $('issueQueue');
  let db,
    snapshot,
    count = 0,
    working = false;
  const picker = $('issuePicker'),
    attach = $('attachImage'),
    extra = $('issueExtraPreview');
  function clearImage() {
    extra.removeAttribute('src');
    extra.hidden = true;
    $('issuePasteHint').hidden = false;
    attach.textContent = 'Attach a screenshot';
    picker.value = '';
  }
  function loadImage(file) {
    const session = snapshot;
    if (!file || !session || working) return;
    run(async () => {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 15000000) {
        notice('Choose a PNG, JPEG or WebP under 15 MB.');
        return;
      }
      let bitmap;
      try {
        bitmap = await createImageBitmap(file);
        if (session !== snapshot) return;
        // Re-encode just the pixels. Drop EXIF data and the original filename.
        extra.src = viewport(bitmap, 1920);
        extra.hidden = false;
        $('issuePasteHint').hidden = true;
        attach.textContent = 'Remove screenshot';
        notice('');
      } catch {
        notice('Could not read the screenshot. Try a PNG or JPEG.');
      } finally {
        bitmap?.close();
        picker.value = '';
      }
    });
  }
  attach.onclick = () => (extra.hidden ? picker.click() : clearImage());
  picker.onchange = () => loadImage(picker.files[0]);
  box.addEventListener('paste', (e) => {
    const file = e.clipboardData?.files[0];
    if (!file) return;
    e.preventDefault();
    loadImage(file);
  });
  const save = $('queueIssue'),
    single = $('downloadIssue');
  function notice(text) {
    $('issueNotice').textContent = text;
    $('issueNotice').hidden = !text;
  }
  function controls() {
    const empty = !description.value.trim();
    attach.disabled = working;
    box.querySelector('form button').disabled = working;
    single.disabled = working || empty;
    save.disabled = single.disabled || !db || count >= 20;
    $('issueList').inert = working;
    $('downloadIssues').disabled = $('clearIssues').disabled = working;
  }
  async function run(fn) {
    if (working) return;
    working = true;
    controls();
    try {
      await fn();
    } catch {
      notice('Could not complete that action. Try downloading a single ZIP or check browser storage.');
    } finally {
      working = false;
      controls();
    }
  }
  async function refresh() {
    const keys = await request(db, 'getAllKeys');
    count = keys.length;
    $('problemBadge').textContent = count;
    $('problemBadge').hidden = queue.hidden = !count;
    $('issueTotal').textContent = 'Saved reports (' + count + ')';
    $('issueList').replaceChildren();
    for (const key of keys) {
      const row = document.createElement('div'),
        label = document.createElement('span'),
        remove = document.createElement('button'),
        exportOne = document.createElement('button');
      label.textContent = key[1];
      label.title = new Date(key[0]).toLocaleString();
      exportOne.textContent = 'ZIP';
      exportOne.title = 'Download this report';
      exportOne.onclick = () => run(async () => download([await request(db, 'get', key)]));
      remove.textContent = 'Remove';
      remove.onclick = () =>
        run(async () => {
          if (!confirm('Remove this saved report?')) return;
          await request(db, 'delete', key);
          await refresh();
        });
      row.append(label, exportOne, remove);
      $('issueList').append(row);
    }
    controls();
  }
  storage()
    .then(async (connection) => {
      db = connection;
      await refresh();
    })
    .catch(() => {
      db = null;
      save.hidden = true;
      controls();
    });
  function attachments() {
    const project = snapshot.project;
    const withPlayer = project?.models.some((m) => m.kind === 'player');
    const privateText = [
      withPlayer ? 'player appearance' : '',
      project?.fields.baseName ? 'nameplate text' : '',
    ]
      .filter(Boolean)
      .join(' and ');
    sensitive.parentElement.hidden = !privateText;
    $('issuePrivateLabel').textContent = 'Include ' + privateText;
    $('issueSummary').textContent = project
      ? withPlayer && !sensitive.checked
        ? 'Diagnostics only. Enable appearance to include the project.'
        : 'Reopenable project + diagnostics'
      : 'Diagnostics only · no valid project';
    $('issuePreview').hidden = !image.checked;
  }
  function open() {
    if (box.open || working) return;
    const diagnostics = {
      captured: clock(),
      build: document.querySelector('meta[name=runeform-build]')?.content,
      environment: {
        browser: navigator.userAgent,
        width: innerWidth,
        height: innerHeight,
        pixelRatio: devicePixelRatio,
        touch: navigator.maxTouchPoints > 0,
        online: navigator.onLine,
      },
      recentActions: actions.slice(),
      errors: errors.slice(),
    };
    let frame;
    try {
      frame = capture();
    } catch {
      diagnostics.captureFailed = true;
    }
    snapshot = { diagnostics: { ...diagnostics, ...frame?.diagnostics }, project: frame?.project };
    const context = $('issueContext');
    context.textContent = frame?.label || 'Runeform · ' + diagnostics.build;
    let url;
    try {
      url = viewport(frame?.canvas);
    } catch {
      snapshot.diagnostics.imageUnavailable = true;
    }
    const privateScene = frame?.privateScene;
    image.parentElement.hidden = !url;
    image.checked = !!url && !privateScene;
    if (url) $('issuePreview').src = url;
    else $('issuePreview').removeAttribute('src');
    sensitive.checked = false;
    queue.open = false;
    description.value = '';
    notice(
      !db
        ? 'Local saving unavailable. You can still download this report.'
        : count >= 20
          ? '20 reports saved. Download or remove saved reports to make space.'
          : '',
    );
    attachments();
    controls();
    box.showModal();
    box.scrollTop = 0;
    if (!document.body.classList.contains('compact')) description.focus();
    if (db) refresh().catch(() => notice('Could not read saved reports.'));
  }
  function imageBytes(img) {
    return Uint8Array.from(atob(img.src.split(',')[1]), (c) => c.charCodeAt(0));
  }
  function issue() {
    snapshot.image = image.checked ? imageBytes($('issuePreview')) : null;
    snapshot.extra = extra.hidden ? null : imageBytes(extra);
    return makeIssue(snapshot, description.value, sensitive.checked, image.checked);
  }
  description.oninput = controls;
  image.onchange = sensitive.onchange = attachments;
  single.onclick = () =>
    run(() => {
      download([issue()]);
      box.close();
    });
  save.onclick = () =>
    run(async () => {
      const row = issue();
      const size = Object.values(row.files).reduce((n, f) => n + f.byteLength, 0);
      const keys = await request(db, 'getAllKeys');
      if (keys.length >= 20 || keys.reduce((n, k) => n + k[2], size) > 40000000) {
        notice('Saved reports are full. Download this ZIP or remove older reports.');
        return;
      }
      await request(db, 'add', row, [row.captured, row.summary, size]);
      await refresh();
      box.close();
    });
  $('downloadIssues').onclick = () => run(async () => download(await request(db, 'getAll')));
  $('clearIssues').onclick = () =>
    run(async () => {
      if (!confirm('Permanently remove all saved reports from this browser?')) return;
      await request(db, 'clear');
      await refresh();
    });
  box.addEventListener('close', () => {
    if (box.open) return;
    snapshot = null;
    clearImage();
    description.value = '';
    $('issuePreview').removeAttribute('src');
  });
  box.addEventListener('cancel', (e) => {
    if (working) e.preventDefault();
  });
  $('reportProblem').onclick = $('reportHelp').onclick = $('reportError').onclick = open;
  window.addEventListener('keydown', (e) => {
    if (e.key === 'F8' && !e.repeat) {
      e.preventDefault();
      open();
    }
  });
}
