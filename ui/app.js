import { appUpdates } from './appUpdates.js';
import { outfitRecipe, weaponChoices } from './gearStyle.js';
import { equipmentBuilder } from './rs3Outfit.js';
import { problemReports, problem, activity } from './problemReports.js';
import { movable, resetTools } from './movable.js';
import { isEmblem } from './emblems.js';
import { clips, timeline } from './timeline.js';
import { projectHistory, fields, settings, checkProject } from './projects.js';
import { cleanName, groupNames, nameLimit, sceneTitle } from './groupNames.js';
import { editScene } from './scene.js';
import { placeBeside, poseParts } from './layout.js';
import { spoolEditor, closestSpools } from './filaments.js';
import { comparePalette, compareModel } from './compare.js';
import { stored, persist, browseGallery } from './studio.js';
import { lettering } from './terrain.js';
import { pieceControls } from './pieceControls.js';
import { profiles, recommended, defaults, changeNozzle, summary } from './profiles.js';
import { request as browserRequest } from '../browser/client.js';
import { mobileLayout } from './mobile.js';
import { painter } from './painter.js';
import {
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Bug,
  Columns2,
  Settings,
  Pencil,
  Check,
  FolderOpen,
  Maximize2,
  Minimize2,
  Palette,
  SlidersHorizontal,
  Move,
  Paintbrush,
  Undo2,
  Redo2,
  createIcons,
  createElement,
  Database,
  CircleHelp,
  Search,
  Box,
  Pentagon,
  Grid3x3,
  Sun,
  Scan,
  X,
  Activity,
  Download,
  Plus,
  ChevronDown,
  ChevronUp,
  Trash2,
  Skull,
  Dog,
  Flame,
  Trees,
  Package,
  Origami,
  User,
  Boxes,
  Gem,
  Shell,
  Cat,
} from 'lucide';
import { studioAppearance } from './studioAppearance.js';
import { paintSlots } from './palette.js';
import { preview } from './preview.js';

const $ = (id) => document.getElementById(id);
const show = (id, value) => ($(id).textContent = value);
const fmt = (n) => n.toLocaleString('en-US');
const el = (tag, cls = '', text = '') => {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
};
const icon = (symbol) => createElement(symbol, { class: 'lucide' });
function button(symbol, label, callback) {
  const b = el('button', 'icon');
  b.title = label;
  b.setAttribute('aria-label', label);
  b.append(icon(symbol));
  b.onclick = callback;
  return b;
}
createIcons({
  icons: {
    User,
    Boxes,
    Bug,
    Columns2,
    Settings,
    Pencil,
    FolderOpen,
    Maximize2,
    Minimize2,
    Palette,
    SlidersHorizontal,
    ChevronUp,
    Move,
    Paintbrush,
    Undo2,
    Redo2,
    Trash2,
    Database,
    CircleHelp,
    Search,
    Box,
    Pentagon,
    Grid3x3,
    Sun,
    Grid3X3: Grid3x3,
    Scan,
    X,
    Activity,
    Download,
  },
});
let kind = 'npc',
  parts = [],
  model,
  worker,
  searchTimer,
  searchIndex = 0,
  modelIndex = 0;
let preset = 'raw',
  format = '3mf',
  busy = false,
  ready = false,
  view,
  brush;
let mode = 'full',
  sourceColors,
  swatches = [],
  slots,
  edits = new Map();
const mobile = mobileLayout(
  $,
  () => brush?.stop(),
  () => playback.commit(),
  () => {
    pieces.stop();
    if ($('overlay').value === 'original' && !busy) {
      $('overlay').value = 'off';
      updateReport(null);
      block('');
    }
  },
);
let sourceFaces,
  currentMesh,
  planIndex,
  slicer,
  paletteMesh,
  protectedColors = [];
let stopCompare,
  previewingFile = false;
function previewFile(on) {
  if (on === previewingFile) return;
  if (on) {
    if (busy || !ready || animating || planIndex != null) return;
    closeCompare();
    brush.stop();
    pieces.stop();
    mobile.close();
    if (inspectionActive()) {
      $('analysis').hidden = true;
      $('overlay').value = 'off';
      $('section').value = 100;
      updateReport(null);
      updateCut();
    }
  }
  previewingFile = on;
  $('stage').classList.toggle('filePreview', on);
  $('exitPreview').hidden = !on;
  $('previewFile').setAttribute('aria-pressed', String(on));
  previewLabel();
  view.filePreview(on ? format : null);
}
$('previewFile').onclick = () => previewFile(!previewingFile);
$('exitPreview').onclick = () => previewFile(false);
$('meshAlert').onclick = () => {
  const expanded = $('meshAlert').getAttribute('aria-expanded') !== 'true';
  $('meshAlert').setAttribute('aria-expanded', String(expanded));
  if (expanded) $('check').scrollIntoView({ block: 'nearest' });
};

const monoColor = () => parseInt($('monoColor').value.slice(1), 16);
const monoPaint = () => new Uint32Array(sourceColors.length).fill(monoColor());
function comparisonState(original) {
  const paint =
    brush.painted ??
    (mode === 'mono' ? monoPaint() : mode === 'full' ? sourceColors : paintSlots(slots, palette()));
  const colors = paint && sourceFaces ? Uint32Array.from(sourceFaces, (i) => paint[i]) : paint;
  return {
    original,
    parts,
    current: { ...currentMesh, colors },
    match: () => displayAppearance(usingTextures),
    colourLabel: { mono: 'Mono', full: 'Full colour', filament: 'Filaments' }[mode],
    length: reading('length'),
    hide: $('hideMarkers').checked,
    textures: $('textures').checked,
  };
}
function closeCompare() {
  stopCompare?.();
  stopCompare = null;
  $('compare').title = 'Compare original and result';
  $('compare').classList.remove('on');
  $('compare').setAttribute('aria-pressed', 'false');
}
$('compare').onclick = () => {
  if (stopCompare) return closeCompare();
  if (animating || !ready || busy || planIndex != null) return;
  mobile.close();
  pieces.stop();
  if (inspectionActive()) {
    $('analysis').hidden = true;
    $('overlay').value = 'off';
    $('section').value = 100;
    updateReport(null);
    updateCut();
  }
  brush.stop();
  block('Preparing comparison…');
  worker.postMessage({ compare: true });
};
$('palettes').onclick = () => {
  if (!ready || busy || planIndex != null) return;
  brush.stop();
  comparePalette({
    mesh: paletteMesh,
    visible: currentMesh,
    limit: limit(),
    threshold: +$('threshold').value,
    locked: protectedColors,
    apply(n, locked) {
      if (limit() !== n) edits.clear();
      $('limit').value = n;
      protectedColors = locked;
      recolor();
    },
  });
};
$('slicerProject').onchange = () => {
  if (!$('slicerProject').checked || !slicer) return;
  const matched = closestSpools(palette(), slicer.colors);
  edits = new Map(swatches.map((c, i) => [c, matched[i]]));
  drawPaint();
};
$('spools').onclick = () =>
  spoolEditor(
    palette(),
    (matched) => {
      if (slicer && matched.some((c) => !slicer.colors.includes(c))) $('slicerProject').checked = false;
      edits = new Map(swatches.map((c, i) => [c, matched[i]]));
      drawPaint();
    },
    (template) => {
      slicer = template;
      $('slicerProject').checked = true;
      updateExport();
    },
  );
const pieces = pieceControls($, {
  groupName: (group) => parts.find((p) => p.group === group)?.owner ?? 'Model ' + (group + 1),
  mobile,
  view: () => view,
  clearInspection() {
    closeCompare();
    closePlan();
    brush.stop();
    $('analysis').hidden = true;
    $('section').value = 100;
    $('overlay').value = 'off';
    updateCut();
    updateReport(null);
  },
  request(data) {
    block(
      data.review
        ? 'Finding separate pieces…'
        : data.attached?.length
          ? 'Joining loose pieces…'
          : 'Updating selection…',
    );
    $('cancel').hidden = false;
    worker.postMessage(data);
  },
  refresh() {
    if (!busy) block('');
  },
});
function updateExport() {
  const split = pieces.exports(format) || planIndex != null;
  fileHint();
  $('suggestSplit').hidden =
    !printing() ||
    ['glb', 'obj'].includes(format) ||
    planIndex != null ||
    pieces.multiple ||
    !currentMesh ||
    !!currentMesh.open ||
    !!currentMesh.bad ||
    currentMesh.faces.length > 900000;
  $('splitPlan').hidden = planIndex == null;
  $('joinSettings').hidden = planIndex == null && $('suggestSplit').hidden;
  $('checkJoin').hidden = planIndex == null;
  if (planIndex == null) {
    currentPlan = null;
    $('staleCut').hidden = true;
  }
  joinHelp();
  $('compare').hidden = $('palettes').hidden = planIndex != null || !currentMesh;
  $('projectRow').hidden = !slicer || split || format !== '3mf' || mode !== 'filament';
  $('export').querySelector('span').textContent =
    $('overlay').value === 'original'
      ? 'Viewing original'
      : split
        ? 'Export ' + format.toUpperCase() + ' files · ZIP'
        : 'Export ' + format.toUpperCase() + (format === 'obj' ? ' · ZIP' : '');
}
$('separateFiles').onchange = updateExport;

let currentPlan;
function joinOptions() {
  const axis = $('cutAxis').value;
  return {
    type: $('joinType').value,
    diameter: +$('joinDiameter').value,
    depth: +$('joinDepth').value,
    clearance: $('joinGap').value === '' ? (preset === 'sla' ? 0.15 : 0.2) : +$('joinGap').value,
    extra: +$('joinExtra').value,
    ...(axis === 'auto' ? {} : { axis: +axis, t: +$('cutAt').value / 100 }),
  };
}
function joinHelp() {
  const { type, axis, clearance } = joinOptions();
  $('joinGap').placeholder = preset === 'sla' ? '0.15' : '0.20';
  $('cutAtRow').hidden = axis == null;
  $('joinDimensions').hidden = type === 'plain';
  show(
    'joinHelp',
    (type === 'dowel' ? 'Depth is per half. ' : 'Blank size fields use automatic sizing. ') +
      'Socket diameter adds ' +
      (2 * clearance).toFixed(2) +
      ' mm. Extra depth leaves space at the end.',
  );
}
function invalidJoin() {
  return [...$('joinSettings').querySelectorAll('input')].find(
    (input) => !input.closest('[hidden]') && !input.validity.valid,
  );
}
function changedJoin() {
  joinHelp();
  if (!currentPlan || planIndex == null) return;
  const dirty = !!invalidJoin() || JSON.stringify(joinOptions()) !== JSON.stringify(currentPlan.recipe);
  $('staleCut').hidden = !dirty;
  if (dirty) $('export').title = 'Recheck the cut before exporting';
  else if ($('overlay').value !== 'original') $('export').title = '';
  $('export').disabled = busy || dirty || !ready || $('overlay').value === 'original';
  for (const id of ['fitTest', 'assembled', 'plane']) $(id).disabled = busy || dirty;
}
function loadJoin(recipe) {
  $('cutAxis').value = recipe.axis ?? 'auto';
  $('cutAt').value = Number(((recipe.t ?? 0.5) * 100).toFixed(5));
  $('joinType').value = recipe.type;
  $('joinDiameter').value = recipe.diameter || '';
  $('joinDepth').value = recipe.depth || '';
  $('joinGap').value = recipe.clearance === (preset === 'sla' ? 0.15 : 0.2) ? '' : recipe.clearance;
  $('joinExtra').value = recipe.extra;
  changedJoin();
}
$('joinSettings').oninput = changedJoin;
$('restoreCut').onclick = () => loadJoin(currentPlan.recipe);
$('editCut').onclick = () => {
  const { axis, t } = currentPlan.options[planIndex];
  $('joinSettings').open = true;
  $('cutAxis').value = axis;
  $('cutAt').value = Number((100 * t).toFixed(2));
  changedJoin();
  $('cutAt').focus();
};
function requestPlan(plan, action) {
  const check = ['start', 'again', 'edit'].includes(action);
  if (check && invalidJoin()) {
    $('joinSettings').open = true;
    invalidJoin().reportValidity();
    return;
  }
  pieces.stop();
  $('analysis').hidden = true;
  $('section').value = 100;
  $('overlay').value = 'off';
  updateCut();
  updateReport(null);
  block(action === 'test' ? 'Building tolerance test…' : 'Checking cuts and connector fit…');
  $('cancel').hidden = false;
  worker.postMessage({
    plan,
    action,
    options: check ? joinOptions() : undefined,
    piece: +$('targetPiece').value,
    together:
      action === 'toggle' ? !currentPlan.together : action === 'start' ? false : !!currentPlan?.together,
  });
}
function showPlan(r) {
  closeCompare();
  const initial = planIndex == null;
  planIndex = r.plan;
  currentPlan = r;
  $('plane').replaceChildren(
    ...r.options.map(
      ({ axis, t }, i) =>
        new Option(
          (r.options.length === 1 ? 'Cut' : i === 0 ? 'Best' : 'Cut ' + (i + 1)) +
            ' · ' +
            'XYZ'[axis] +
            ' at ' +
            (t * 100).toFixed(1) +
            '%',
          i,
        ),
    ),
  );
  $('plane').value = r.plan;
  const { diameter, depth, type, clearance, extra, seam, area, nearSeam, dowels } = r.options[r.plan];
  const description = { round: 'round pin', keyed: 'D-shaped pin', dowel: 'loose dowel', plain: 'Plain cut' }[
    type
  ];
  const joint =
    type === 'plain'
      ? description
      : diameter +
        ' mm ' +
        description +
        ' · ' +
        depth +
        ' mm deep' +
        (type === 'dowel' ? ' per half' : '') +
        ' · ' +
        clearance.toFixed(2) +
        ' mm per side · ' +
        extra.toFixed(2) +
        ' mm extra depth';
  show(
    'pinInfo',
    r.sizes.length +
      ' pieces' +
      (dowels ? ' + ' + dowels + ' dowel' + (dowels > 1 ? 's' : '') : '') +
      ' · ' +
      joint +
      '. Seam ' +
      seam.toFixed(1) +
      ' mm · ' +
      area.toFixed(1) +
      ' mm²' +
      (nearSeam ? ' · near part boundary' : '') +
      '.',
  );
  $('fitTest').hidden = type === 'plain';
  const previousPiece = $('targetPiece').value;
  $('targetPiece').replaceChildren(
    ...r.sizes.map(
      (size, i) =>
        new Option('Piece ' + (i + 1) + ' · ' + size.map((v) => v.toFixed(1)).join(' × ') + ' mm', i),
    ),
  );
  if (!initial && +previousPiece < r.sizes.length) $('targetPiece').value = previousPiece;
  $('cutAgain').hidden = $('targetPiece').hidden = r.sizes.length >= 8;
  $('undoCut').hidden = r.sizes.length <= 2;
  $('assembled').setAttribute('aria-pressed', String(r.together));
  show('assembled', r.together ? 'Show apart' : 'Show together');
  sourceFaces = r.preview.sourceFaces;
  view.show(r.preview, initial);
  show('triangles', fmt(r.preview.faces.length / 3));
  delete r.preview;
  applyColors();
  block('');
  loadJoin(r.recipe);
  $('splitPlan').scrollIntoView({ block: 'nearest' });
}
function closePlan() {
  if (planIndex == null) return;
  planIndex = null;
  sourceFaces = currentMesh.sourceFaces;
  view.show(currentMesh, true);
  show('triangles', fmt(currentMesh.faces.length / 3));
  applyColors();
  updateExport();
  if (!busy) block('');
}
$('suggestSplit').onclick = () => requestPlan(0, 'start');
$('assembled').onclick = () => requestPlan(planIndex, 'toggle');
$('recheck').onclick = () => requestPlan(0, 'edit');
$('fitTest').onclick = () => requestPlan(planIndex, 'test');
$('cutAgain').onclick = () => requestPlan(0, 'again');
$('undoCut').onclick = () => requestPlan(0, 'undo');
$('plane').onchange = () => requestPlan(Number($('plane').value));
$('whole').onclick = closePlan;
$('dock').addEventListener(
  'click',
  (e) => {
    if (e.target.closest('[data-panel="colour"]')) closePlan();
  },
  true,
);

const limit = () => (mode === 'filament' ? Number($('limit').value) : 0);
const hex = (c) => '#' + c.toString(16).padStart(6, '0');
const palette = () => swatches.map((c) => edits.get(c) ?? c);
let height = 0,
  usingTextures = false;
let outputColours = 0;
function previewLabel() {
  const stl = format === 'stl';
  show('previewFile', previewingFile ? 'Exit preview' : stl ? 'Show STL' : 'Show 3MF colours');
  $('previewFile').title = previewingFile
    ? 'Return to the normal view'
    : stl
      ? 'View the mesh without colour'
      : 'View face colours without original textures';
}
function canEmbed() {
  return format === '3mf' && usingTextures && planIndex == null && !pieces.exports(format);
}
const embedMaps = () => canEmbed() && $('embedTextures').checked;
$('embedTextures').onchange = () => {
  previewFile(false);
  fileHint();
  checkpoint();
};
function fileHint() {
  // Keep the format bar anchored across game switches, even when the
  // selected body has no diffuse image maps.
  $('embedRow').hidden =
    !currentMesh ||
    format !== '3mf' ||
    mode !== 'full' ||
    printing() ||
    planIndex != null ||
    pieces.exports(format);
  $('embedTextures').hidden = !canEmbed();
  show(
    'embedLabel',
    canEmbed()
      ? 'Embed textures in 3MF'
      : $('textures').indeterminate
        ? 'No image maps available'
        : 'Original textures are off',
  );
  previewLabel();
  $('outputSummary').hidden = !currentMesh;
  if (!currentMesh) return;
  const maps = embedMaps() || (usingTextures && ['glb', 'obj'].includes(format));
  const alpha = parts.some(
    (p) =>
      p.visible &&
      p.override == null &&
      !(p.slot === 'Cape' && (printing() || mode !== 'full')) &&
      p.layers?.some((l) => l.alpha === 'cutoff' || l.alpha === 'blend'),
  );
  const detail = maps
    ? format === 'obj'
      ? 'OBJ + MTL + PNG maps'
      : 'Embedded textures'
    : format === 'stl'
      ? 'Geometry only'
      : fmt(outputColours) + (outputColours === 1 ? ' face colour' : ' face colours');
  const note =
    format === 'stl'
      ? 'STL drops colour.'
      : embedMaps()
        ? 'If Bambu Studio skips the maps, use OBJ instead.'
        : maps
          ? ''
          : alpha && !currentMesh.cutFaces
            ? 'Texture holes stay filled.'
            : '';
  $('fileHint').replaceChildren(detail);
  if (note) $('fileHint').append(el('br'), note);
  $('previewFile').hidden =
    planIndex != null || !(format === 'stl' || (format === '3mf' && usingTextures && !embedMaps()));
}
function applyColors(reference) {
  previewFile(false);
  const colors = mode === 'mono' ? null : mode === 'full' ? sourceColors : paintSlots(slots, palette());
  const painted = brush.apply(colors, mode === 'filament' ? palette() : null) ?? monoPaint();
  const display = painted && sourceFaces ? Uint32Array.from(sourceFaces, (i) => painted[i]) : painted;
  const showMaps = (preset === 'raw' || preset === 'clean') && mode === 'full';
  const eligible = showMaps && parts.some((p) => p.visible && p.override == null && p.layers?.length);
  $('textureControls').hidden = !showMaps;
  $('textureControls').classList.toggle('unavailable', !eligible);
  const painting = !$('paintTools').hidden;
  $('textures').disabled = !eligible || painting || !!brush.painted;
  $('textures').indeterminate = !eligible;
  usingTextures = eligible && $('textures').checked && !brush.painted && !painting;
  $('textureNote').hidden = !brush.painted && !painting;
  show(
    'textureNote',
    brush.painted
      ? 'Custom paint uses face colours. Clear it to restore textures.'
      : 'Painting uses face colours. Finish painting to return to textures.',
  );
  view.color(display);
  view.textures(
    usingTextures ? parts : null,
    $('hideMarkers').checked,
    $('smoothMethod').value === 'taubin' ? 0 : Number($('levels').value),
  );
  if (showMaps) {
    const scrolling =
      usingTextures &&
      parts.some((p) => p.visible && p.override == null && p.layers?.some((l) => l.scrolling));
    show(
      'paintHint',
      !eligible
        ? 'This model uses face colours.'
        : scrolling
          ? 'Scrolling textures use the first frame.'
          : usingTextures
            ? 'GLB and OBJ keep maps. Embed them in 3MF under File format.'
            : 'Showing printable face colours.',
    );
  }

  $('resetPaint').hidden = mode !== 'filament' || !swatches.some((c) => edits.has(c));
  const count = display ? new Set(display).size : 0;
  outputColours = count;
  show(
    'coverage',
    usingTextures
      ? 'Textured'
      : mode === 'mono'
        ? $('monoColor').value.toUpperCase()
        : fmt(count) + (count === 1 ? ' colour' : ' colours'),
  );
  if (stopCompare && currentMesh) stopCompare.update(comparisonState(reference));
  fileHint();
  checkpoint();
}
function colorInput(c, label, change) {
  const input = el('input');
  input.type = 'color';
  input.value = hex(c);
  input.title = label + ' · ' + input.value;
  input.setAttribute('aria-label', label);
  input.onchange = () => {
    input.title = label + ' · ' + input.value;
    change(parseInt(input.value.slice(1), 16));
  };
  return input;
}
function drawPaint(reference) {
  $('paint').hidden = false;
  $('monoRow').hidden = mode !== 'mono';
  $('separation').hidden = mode !== 'filament';
  show('palettes', protectedColors.length ? 'Protected · ' + protectedColors.length : 'Compare colours');
  for (const opt of $('limit').options) opt.disabled = +opt.value < protectedColors.length;
  $('swatches').replaceChildren(
    ...palette().map((c, i) =>
      colorInput(c, 'Change colour ' + (i + 1), (value) => {
        edits.set(swatches[i], value);
        if (slicer && !slicer.colors.includes(value)) $('slicerProject').checked = false;
        applyColors();
      }),
    ),
  );
  show(
    'paintHint',
    {
      filament: 'Click a swatch to recolour its region.',
      full: 'Keep all sampled face colours.',
      mono: '3MF, OBJ and GLB keep this colour. STL exports geometry only.',
    }[mode],
  );
  const missing = parts.reduce((n, p) => n + (p.visible && p.override == null ? p.fallback : 0), 0);
  const averaged = parts.reduce((n, p) => n + (p.visible && p.override == null ? p.averaged : 0), 0);
  $('missing').hidden = !missing || mode === 'mono';
  show(
    'missing',
    model?.oldschool
      ? [
          averaged ? fmt(averaged) + ' faces use average texture colours.' : '',
          missing > averaged ? fmt(missing - averaged) + ' faces use grey for missing textures.' : '',
        ]
          .filter(Boolean)
          .join(' ')
      : 'Missing material data on ' + fmt(missing) + ' source faces. Using vertex tints.',
  );
  applyColors(reference);
}
$('textures').onchange = () => applyColors();
$('resetPaint').onclick = () => {
  edits.clear();
  $('slicerProject').checked = false;
  drawPaint();
};
function recolor() {
  if (!ready) return;
  block('Matching colours…');
  worker.postMessage({
    recolor: true,
    limit: limit(),
    protectedColors,
    threshold: Number($('threshold').value),
  });
}
$('threshold').onchange = recolor;
$('hideMarkers').onchange = () => {
  drawParts();
  processMesh(true);
};
$('limit').onchange = () => {
  edits.clear();
  recolor();
};
$('monoColor').oninput = () => {
  if (mode === 'mono' && ready && !busy) applyColors();
};
$('monoColor').onchange = () => checkpoint();
$('modes').onclick = (e) => {
  if (!e.target.value || e.target.value === mode) return;
  const rebuild =
    !printing() &&
    (mode === 'full' || e.target.value === 'full') &&
    parts.some((p) => p.visible && p.layers?.some((l) => isEmblem(p, l)));
  mode = e.target.value;
  updateExport();
  select('modes', e.target);
  if (rebuild) processMesh();
  else recolor();
};
const names = { player: 'Player', npc: 'NPC', loc: 'Scenery', item: 'Item', model: 'Raw model' };
function message(text, error = false) {
  if (error) problem(text, { type: 'app' });
  $('message').hidden = !text;
  $('message').classList.toggle('error', error);
  $('message').querySelector('span').textContent = text;
  $('dismiss').hidden = !error;
  $('message').querySelector('.spinner').hidden = error;
}
let frameBuild = false;
function block(text, interruptible = false) {
  frameBuild = interruptible;
  busy = !!text;
  if (busy) {
    $('emptyScene').hidden = true;
    previewFile(false);
    brush?.stop();
  }
  if (!busy) $('cancel').hidden = true;
  $('brush').disabled =
    busy || !ready || mode === 'mono' || planIndex != null || inspectionActive() || pieces.highlighting();
  $('source').disabled = busy;
  $('game').inert = busy;
  $('editSize').disabled = busy || !ready;
  $('compare').disabled = busy;
  if (__PAGES__) $('clearCache').disabled = busy;
  $('left').inert = busy;
  $('analysis').inert = busy || animating;
  $('pieces').querySelector('summary').inert = busy;
  $('inspectPrint').hidden = !printing() || !ready;
  $('inspectPrint').disabled = busy;
  inspectionButton();
  $('projects').disabled = busy || !$('source').value;
  $('export').disabled = busy || !ready || $('overlay').value === 'original';
  $('export').title = $('overlay').value === 'original' ? 'Close the original preview first' : '';
  for (const field of document.querySelectorAll('#right input,#right select,#right button:not(#export)'))
    field.disabled =
      field.hasAttribute('data-unavailable') ||
      (busy && !(frameBuild && (field.id === 'playPose' || field.id === 'percent')));
  if (!busy) {
    if (document.body.classList.contains('switchingSource')) {
      document.body.classList.remove('switchingSource');
      if (!model) emptyAssembly();
    }
    const hidden = model && !parts.some((p) => p.visible);
    $('emptyScene').hidden = !hidden && (!!model || !$('source').value);
    if (!$('emptyScene').hidden) {
      show('emptyTitle', hidden ? 'All models hidden' : 'Scene is empty');
      show('browseEmpty', hidden ? 'Show assembly' : 'Browse models');
    }
    pieces.highlight();
    checkpoint();
    if ($('overlay').value === 'original') $('export').querySelector('span').textContent = 'Viewing original';
    else updateExport();
    if (planIndex != null) changedJoin();
  }
  message(text);
}
function fail(err) {
  view?.endMotion();
  block('');
  message(err.message || String(err), true);
}
$('dismiss').onclick = () => message('');
const scale = $('interfaceScale');
scale.value = String(stored('interfaceScale', 100));
if (!scale.value) scale.value = '100';
function scaleUI() {
  document.documentElement.style.setProperty('--ui', Number(scale.value) / 100);
  document.body.classList.toggle('largeUI', Number(scale.value) > 110);
}
scaleUI();
scale.onchange = () => {
  scaleUI();
  persist('interfaceScale', Number(scale.value));
};
$('help').onclick = () => $('about').showModal();
$('settingsButton').onclick = () => $('settingsDialog').showModal();
$('resetTools').onclick = resetTools;
function sidebarToggle(side, label, closeIcon, openIcon) {
  const button = $('toggle' + side);
  const preference = 'hide' + side;
  const home = button.parentElement;
  function setHidden(hidden) {
    const focused = document.activeElement === button;
    document.body.classList.toggle(preference, hidden);
    // Keep the same keyboard target when its sidebar leaves the layout.
    if (hidden) $('stage').append(button);
    else if (side === 'Left') home.append(button);
    else home.prepend(button);
    button.replaceChildren(icon(hidden ? openIcon : closeIcon));
    button.setAttribute('aria-expanded', String(!hidden));
    button.title = (hidden ? 'Show ' : 'Hide ') + label;
    button.setAttribute('aria-label', button.title);
    if (focused) button.focus({ preventScroll: true });
  }
  setHidden(stored(preference, false));
  function update(hidden) {
    setHidden(hidden);
    persist(preference, hidden);
  }
  button.onclick = () => update(!document.body.classList.contains(preference));
  return () => {
    if (!mobile.active && document.body.classList.contains(preference)) update(false);
  };
}
const revealBrowser = sidebarToggle('Left', 'model browser', PanelLeftClose, PanelLeftOpen);
const revealSettings = sidebarToggle('Right', 'print settings', PanelRightClose, PanelRightOpen);
const themes = [...document.querySelectorAll('input[name=theme]')];
const initialTheme = stored('theme', null);
const theme =
  themes.find((input) => input.value === initialTheme) ?? themes.find((input) => input.defaultChecked);
theme.checked = true;
document.documentElement.dataset.theme = theme.value;
for (const input of themes)
  input.onchange = () => {
    document.documentElement.dataset.theme = input.value;
    persist('theme', input.value);
    if (lightPreset.value === 'theme') lightPreset.onchange();
  };
movable($('terrainTools3D'), $('stage'), 'Base');
movable($('analysis'), $('stage'), 'Inspection');
movable($('paintTools'), $('stage'), 'Paint');
movable($('topview').querySelector('.toolbar'), $('stage'), 'View');
movable($('angles'), $('stage'), 'Camera');
$('editSize').onclick = () => {
  if (!ready || busy || animating) return;
  revealSettings();
  mobile.open('print');
  $('figureSize').scrollIntoView({ block: 'center' });
  $('length').focus({ preventScroll: true });
  $('length').select();
};
// Electron disables pop-ups. Read the same bundled files in Help on every platform.
for (const link of $('licensing').querySelectorAll('a')) {
  link.onclick = async (event) => {
    event.preventDefault();
    const box = $('licenceText');
    box.hidden = false;
    box.textContent = 'Loading…';
    box.setAttribute('aria-label', link.textContent);
    box.focus();
    try {
      const response = await fetch(link.href);
      if (!response.ok) throw Error();
      const text = await response.text();
      if (box.getAttribute('aria-label') === link.textContent) {
        box.textContent = text;
        box.scrollTop = 0;
      }
    } catch {
      box.textContent = 'Could not load this file. Please reload Runeform and try again.';
    }
  };
}

if (__PAGES__) {
  $('browserInfo').hidden = false;
  $('clearCache').onclick = async () => {
    $('clearCache').disabled = true;
    try {
      await browserRequest('clearCache', {});
      show('cacheStatus', 'Cleared downloads from this browser.');
    } catch {
      show('cacheStatus', 'Browser storage is unavailable.');
    } finally {
      $('clearCache').disabled = busy;
    }
  };
}
async function api(endpoint, params = {}) {
  if (['model', 'poses', 'pose', 'sources'].includes(endpoint)) {
    activity(endpoint, {
      kind: params.kind ?? kind,
      source: params.source ?? $('source').value,
      id: /^\d{1,7}$/.test(params.id) ? Number(params.id) : undefined,
      sequence: Number(params.sequence) || undefined,
      variant: params.variant,
    });
  }
  const query = { kind, source: $('source').value, ...params };
  return __PAGES__ ? browserRequest(endpoint, query) : localRequest(endpoint, query);
}
async function localRequest(endpoint, query) {
  const url = '/api/' + endpoint + '?' + new URLSearchParams(query);
  const r = await fetch(url);
  const data = await r.json();
  if (!r.ok) throw Error(data.error);
  return data;
}
function pickIcon(id) {
  if (kind === 'npc' && document.body.classList.contains('oldschool')) return id === 239 ? Skull : Cat;
  if (kind !== 'npc') return { item: Package, loc: Trees, model: Boxes }[kind];
  return (
    { 50: Skull, 53: Flame, 5917: Dog, 89: Origami, 54: Flame, 0: User, 133: Gem, 1693: Shell }[id] || Cat
  );
}
function highlight() {
  for (const row of $('results').children)
    row.classList.toggle('on', model?.kind === kind && model?.id === Number(row.dataset.id));
}
$('gallery').onclick = () => {
  browseGallery(kind, $('query').value, api, (category, id, variant, q) => {
    $('studio').close();
    kind = category;
    select('kinds', $('kinds').querySelector('[value="' + kind + '"]'));
    $('query').value = q;
    search();
    pickModel(id, variant, category);
  });
};
async function search() {
  $('query').placeholder = kind === 'model' ? 'Model ID' : 'Name or ID';
  const seq = ++searchIndex,
    q = $('query').value.trim();
  show('resultsLabel', q ? 'Search results' : 'Quick picks');
  show('count', '');
  $('results').replaceChildren(el('p', 'note', 'Looking up models…'));
  try {
    const list = await api('search', { q });
    if (seq !== searchIndex) return;
    $('results').replaceChildren();
    show('count', list.length === 60 ? '60+' : list.length);
    if (!list.length) $('results').append(el('p', 'note', 'No matches. Try fewer words or enter an ID.'));
    for (const { id, name } of list) {
      const row = el('div', 'result'),
        pick = el('button', 'pick'),
        badge = el('span', 'glyph'),
        label = el('span');
      badge.append(icon(pickIcon(id)));
      label.append(el('b', '', name), el('small', '', names[kind] + ' · ' + id));
      pick.append(badge, label);
      pick.title = name;
      pick.onclick = () => pickModel(id, 0, kind, name);
      row.dataset.id = id;
      row.append(
        pick,
        button(Plus, 'Add ' + name + ' to assembly', () => load(id, true)),
      );
      $('results').append(row);
    }
    highlight();
  } catch (e) {
    if (seq === searchIndex)
      $('results').replaceChildren(
        el('p', 'note', 'Name lookup unavailable. Try a numeric ID. ' + e.message),
      );
  }
}
function select(group, target) {
  for (const b of $(group).children) b.classList.toggle('on', b === target);
}
$('query').oninput = () => {
  clearTimeout(searchTimer);
  searchIndex++;
  searchTimer = setTimeout(search, 230);
};
$('query').onkeydown = async (e) => {
  if (e.key === 'Enter') {
    clearTimeout(searchTimer);
    const seq = searchIndex + 1;
    await search();
    if (seq === searchIndex && !busy) $('results').querySelector('.pick')?.click();
  }
};
$('kinds').onclick = (e) => {
  if (!e.target.value) return;
  kind = e.target.value;
  syncGame();
  select('kinds', e.target);
  $('query').value = '';
  search();
};

function updateProfile() {
  const name = $('playerName').value.trim();
  const valid = /^[a-zA-Z0-9 _-]{1,12}$/.test(name);
  $('openProfile').hidden = !valid || !__PAGES__;
  $('openProfile').removeAttribute('href');
  if (valid)
    $('openProfile').href =
      'https://secure.runescape.com/m=avatar-rs/' + encodeURIComponent(name) + '/appearance.dat';
  $('avatarError').hidden = true;
}
if (__PAGES__) {
  show(
    'playerIntro',
    'RuneScape blocks automatic reads from this site. Open your public appearance and paste the code or choose the downloaded file.',
  );
  show(
    'pasteHint',
    'Copy the entire line from the new tab and paste it here. If your browser downloads the file, choose it below.',
  );
}
$('playerName').oninput = updateProfile;
$('player').onclick = () => {
  if (document.body.classList.contains('oldschool')) return buildPlayer();
  updateProfile();
  $('avatarDialog').showModal();
  $('buildRS3').focus();
};
function buildPlayer(group) {
  $('avatarDialog').close();
  const editing = group != null;
  equipmentBuilder(
    editing ? players[group] : null,
    api,
    (params, append) => {
      const extra = editing ? { name: actors[group].profileName ?? '', ...params } : params;
      return editing && !append
        ? replacePlayer(group, extra)
        : load('avatar', append, 0, 'player', extra);
    },
    !!parts.length && sources.length < 32,
    document.body.classList.contains('oldschool'),
    editing ? parts.find((p) => p.group === group).owner : undefined,
  );
}
$('buildRS3').onclick = () => buildPlayer();
$('avatarFile').onchange = async () => {
  const file = $('avatarFile').files[0];
  if (!file) return;
  $('avatarFile').value = '';
  if (file.size > 4096) return avatarError('Choose a small appearance.dat or text file.');
  try {
    $('appearance').value = (await file.text()).trim();
  } catch {
    avatarError('Cannot read that file.');
  }
};
function avatarError(msg) {
  problem(msg, { type: 'player import' });
  show('avatarError', msg);
  $('avatarError').hidden = false;
}
$('avatarForm').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('playerName').value.trim(),
    appearance = $('appearance').value.trim();
  if (name && !/^[a-zA-Z0-9 _-]{1,12}$/.test(name)) return avatarError('Check the display name.');
  if (!appearance && (__PAGES__ || !name))
    return avatarError(
      __PAGES__
        ? 'Paste a code or choose an appearance file.'
        : 'Enter a display name or an appearance code.',
    );
  $('avatarDialog').close();
  const extra = e.submitter === $('addPlayer') && !!parts.length;
  await load('avatar', extra, 0, 'player', { name, appearance });
  if (extra && parts.length) {
    $('avatarForm').reset();
    mobile.open('parts');
  }
};
function profile(m) {
  return m?.kind === 'player'
    ? {
        name: m.profileName ?? '',
        appearance: m.appearance,
        equipment: m.equipment ?? JSON.stringify(m.wornItems?.map((i) => i.id) ?? []),
      }
    : {};
}
function modelParts(data, group) {
  return data.parts.map((p, index) => ({
    group,
    index,
    primary: group ? null : index,
    id: p.id,
    xyz: new Float32Array(p.xyz),
    colors: new Uint32Array(p.colors),
    fallback: p.fallback,
    averaged: p.averaged ?? 0,
    markers: p.markers,
    maps: p.maps,
    layers: p.layers?.map((l) => ({ ...l, corners: new Float32Array(l.corners) })),
    visible: p.visible !== false,
    defaultHidden: p.visible === false,
    offset: [0, 0, 0],
    angle: 0,
    pitch: 0,
    roll: 0,
    factor: 1,
    owner: data.name,
    slot: p.slot,
    itemName: p.title,
  }));
}
new ResizeObserver(([entry]) => {
  $('scroll').style.setProperty('--identity-height', entry.target.offsetHeight + 'px');
}).observe($('modelHeader'));
function showAssembly() {
  $('assembly').hidden = false;
  $('partPanel').open =
    model.kind === 'player' || parts.some((p) => (!p.visible && !p.defaultHidden) || p.group !== 0 || p.edit);
  $('scroll').scrollTop = 0;
  $('variant').replaceChildren(...model.choices.map((name, i) => new Option(name, i)));
  $('variant').value = model.variant;
  $('variant').hidden =
    model.choices.length < 2 ||
    parts.length !== model.parts.length ||
    parts.some((p, i) => p.id !== model.parts[i]?.id);
  highlight();
  drawParts();
}
let contactPaint = null;
let baseOffset = [0, 0];
let freeform = [];
let hills = [],
  baseMap;
let sources = [],
  actors = [],
  companionPoses = [],
  players = [],
  baseline,
  restoring;
const projects = projectHistory();
function capture() {
  return {
    version: 1,
    name: assemblyName,
    source: $('source').value,
    models: sources,
    preset,
    format,
    mode,
    fields: settings(),
    hills,
    freeform,
    baseOffset,
    contactPaint,
    pose: poseState,
    companionPoses: companionPoses.slice(1),
    profile: printing() ? $('printProfile').value : null,
    parts: parts.map(({ group, index, id, offset, visible, angle, pitch, roll, factor, override }) => ({
      group,
      index,
      id,
      offset,
      visible,
      angle,
      pitch,
      roll,
      factor,
      override,
    })),
    edits: [...edits],
    protectedColors: [...protectedColors],
    selection: pieces.selection,
    key: brush.key,
    paint: brush.save(),
  };
}
function sceneState() {
  const { format, key, ...state } = capture();
  if (!state.selection?.excluded?.length && !state.selection?.attached?.length) state.selection = null;
  return JSON.stringify(state);
}
function pickModel(id, variant = 0, category = kind, label) {
  const open = (append) => load(id, append, variant, category);
  if (!model || (sources.length === 1 && model.kind !== 'player' && sceneState() === baseline))
    return open(false);
  const box = $('replaceScene');
  box.returnValue = 'cancel';
  box.querySelector('[value=add]').disabled = sources.length >= 32;
  show(
    'replaceText',
    'Loading ' +
      (label || names[category] + ' #' + id) +
      ' will replace “' +
      assemblyName +
      '” and its edits. Add it instead to keep this scene.',
  );
  box.onclose = () => {
    if (box.returnValue === 'replace') open(false);
    if (box.returnValue === 'add') open(true);
  };
  box.showModal();
}
function checkpoint() {
  if (ready && !busy && !restoring && model && currentMesh) projects.record(capture());
}
$('projects').onclick = () => {
  brush.stop();
  checkpoint();
  projects.open(
    ready && model && currentMesh ? capture() : null,
    (data, history) => (data === null ? clearScene() : restoreProject(data, history)),
    () => view.snapshot(),
    (saved) => {
      const source = $('source');
      if (![...source.options].some((o) => o.value === saved.source))
        return message('That snapshot is unavailable.', true);
      if (source.value !== saved.source) {
        source.value = saved.source;
        switchSource(saved);
      } else pickModel(saved.id, saved.variant, saved.kind, saved.name);
    },
  );
};
async function restoreProject(data, history = false) {
  if (busy && ready) return;
  closeCompare();
  block('Opening project…');
  try {
    checkProject(data, history);
    if (![...$('source').options].some((o) => o.value === data.source))
      throw Error('This project needs cache ' + data.source + '.');
    if (['solid', 'sla'].includes(data.preset) && !Object.hasOwn(profiles[data.preset], data.profile))
      throw Error('Unknown print preset.');
    const models = [];
    for (const entry of data.models) {
      const { kind, id, variant, name, appearance, equipment } = entry;
      const m = await api('model', {
        source: data.source,
        kind,
        id,
        variant,
        extra: models.length ? 1 : 0,
        ...(kind === 'player' ? { name: name || '', appearance, equipment: equipment || '[]' } : {}),
      }).catch((e) => {
        throw Error((entry.displayName || 'Model ' + (models.length + 1)) + ' · ' + e.message);
      });
      if (kind === 'player') m.profileName = name;
      models.push(m);
    }
    const primary = models[0];
    const labels = groupNames(
      models,
      data.models,
      models.map((_, i) => i),
    );
    const assembled = models.map((m, i) => modelParts(m, i));
    const next = data.parts.map((p) => {
      const part = assembled[p.group]?.[p.index];
      if (!part || part.id !== p.id) throw Error(labels[p.group] + ' no longer matches the original cache.');
      return {
        ...part,
        visible: p.visible,
        offset: p.offset.slice(),
        factor: p.factor,
        angle: p.angle,
        pitch: p.pitch ?? 0,
        roll: p.roll ?? 0,
        override: p.override,
      };
    });
    let options, restoredClip;
    if (data.pose?.sequence) {
      try {
        const { kind, id } = primary;
        const params = { kind, id, source: data.source, ...(primary.rigKey ? { rig: primary.rigKey } : {}) };
        options = await api('poses', params);
        const { sequence, percent, edit } = data.pose;
        restoredClip = await getClip(primary, sequence, data.source);
        const posed = restoredClip.sample(percent, edit);
        poseParts(
          next.filter((p) => p.group === 0),
          posed,
          primary,
        );
      } catch (e) {
        throw Error(labels[0] + ' · ' + e.message);
      }
    }
    const saved = models.map((m, i) =>
      i ? (data.companionPoses?.[i - 1] ?? { sequence: '', percent: 35 }) : null,
    );
    for (let i = 1; i < models.length; i++) {
      const state = saved[i];
      if (!state.sequence) continue;
      try {
        const clip = await getClip(models[i], state.sequence, data.source);
        poseParts(
          next.filter((p) => p.group === i),
          clip.sample(state.percent, state.edit),
          models[i],
        );
      } catch (e) {
        throw Error(labels[i] + ' · ' + e.message);
      }
    }
    actors = models;
    companionPoses = saved;
    restoring = data;
    worker?.terminate();
    $('source').value = data.source;
    syncGame();
    show(
      'status',
      data.source === 'local'
        ? 'Local NXT cache'
        : $('source').selectedOptions[0].title + (__PAGES__ ? ' · Browser' : ' · On demand'),
    );
    model = primary;
    parts = next;
    sources = data.models;
    players = models.map(playerInfo);
    baseline = null;
    folded.clear();
    baseOffset = data.baseOffset ?? [0, 0];
    hills = data.hills ?? [];
    freeform = data.freeform ?? [];
    contactPaint = data.contactPaint ?? null;
    slicer = null;
    brush.clear();
    edits = new Map(data.edits);
    protectedColors = data.protectedColors ?? [];
    setupPose(options);
    if (options) {
      track = restoredClip;
      poseState = data.pose;
      showPose();
    }
    showAssembly();
    mode = data.mode;
    format = data.format;
    preset = data.preset;
    $('repairOriginal').checked = preset === 'clean';
    for (const [id, value] of [
      ['modes', mode],
      ['formats', format],
      ['presets', preset === 'clean' ? 'raw' : preset],
    ])
      select(id, $(id).querySelector('[value="' + value + '"]'));
    $('section').value = 100;
    $('overlay').value = 'off';
    $('advanced').open = false;
    $('analysis').hidden = true;
    $('description').hidden = printing();
    for (const id of ['advanced', 'profilePanel', 'baseRow']) $(id).hidden = !printing();
    for (const key of fields) {
      const input = $(key);
      if (input.type === 'checkbox') input.checked = data.fields[key];
      else input.value = data.fields[key];
    }
    nozzle = Number($('nozzle').value);
    if (printing()) {
      preferences[preset] = { name: data.profile, settings: {} };
      restoreProfile();
    }
    search();
    mobile.close();
    processMesh(true);
  } catch (e) {
    restoring = null;
    fail(e);
  }
}

async function load(id, append = false, variant = 0, category = kind, extra = {}) {
  if (busy && ready) return;
  if (append && sources.length >= 32) {
    message('Up to 32 models can share a scene.', true);
    return;
  }
  closeCompare();
  const seq = ++modelIndex;
  if (!parts.length) append = false;
  block(
    category === 'player' ? 'Loading player and equipment…' : 'Loading ' + names[category] + ' #' + id + '…',
  );
  try {
    const data = await api('model', { id, variant, kind: category, ...extra, extra: append ? 1 : 0 });
    if (category === 'player') data.profileName = extra.name;
    const added = modelParts(data, append ? sources.length : 0);
    const initial = await weaponIdle(data, added);
    if (seq !== modelIndex) return;
    if (!append) {
      $('analysis').hidden = true;
      $('overlay').value = 'off';
      $('section').value = 100;
      slicer = null;
      if (category === 'player' && !data.oldschool) {
        $('avatarForm').reset();
        updateProfile();
      }
      parts = [];
      baseOffset = [0, 0];
      hills = [];
      freeform = [];
      contactPaint = null;
      baseMap = null;
      $('positionBase').disabled = true;
      $('cutouts').checked = false;
      for (const saved of Object.values(preferences)) saved.settings.cutouts = false;
      if (
        !model ||
        model.kind !== data.kind ||
        model.id !== data.id ||
        (category === 'player' && model.appearance !== data.appearance)
      ) {
        mode = 'full';
        select('modes', $('modes').querySelector('[value=full]'));
      }
      $('textures').checked = true;
      model = data;
      protectedColors = [];
      if (data.kind !== 'player') {
        const entry = {
          name: data.name,
          kind: data.kind,
          id: data.id,
          variant: data.variant,
          source: $('source').value,
        };
        const recent = stored('recent', []).filter(
          (m) =>
            m.id !== entry.id ||
            m.kind !== entry.kind ||
            m.source !== entry.source ||
            m.variant !== entry.variant,
        );
        persist('recent', [entry, ...recent.slice(0, 7)]);
      }
      brush.clear();
      setupPose();
      if (initial) {
        track = initial.clip;
        poseState = initial.state;
      }
      edits.clear();
    }
    if (!append) {
      sources = [];
      actors = [];
      companionPoses = [];
      players = [];
      baseline = undefined;
      folded.clear();
    } else if (sources.length === 1) folded.add(0);
    players.push(playerInfo(data));
    if (append) placeBeside(parts, added);
    parts.push(...added);
    actors.push(data);
    companionPoses.push(initial?.state ?? { sequence: '', percent: 35 });
    sources.push({ kind: data.kind, id: data.id, variant: data.variant, ...profile(data) });
    showAssembly();
    if (!append && !document.body.classList.contains('switchingSource')) mobile.closeBrowser();
    processMesh(true);
  } catch (e) {
    if (seq === modelIndex) {
      $('variant').value = model?.variant ?? 0;
      fail(e);
      return e;
    }
  }
}
$('variant').onchange = () => load(model.id, false, Number($('variant').value), model.kind, profile(model));
let poseState,
  availablePoses = [],
  track,
  animating = false;
const getClip = clips(api);
function cancelFrameBuild() {
  if (!frameBuild) return;
  // A new playback session supersedes the pending still. Never allow the
  // stopped worker to replace a newer frame or to unlock stale exports.
  worker.onmessage = worker.onerror = null;
  worker.terminate();
  worker = null;
  ready = false;
  block('');
}
function motionMode(on) {
  if (on) {
    previewFile(false);
    closeCompare();
  }
  if (animating === on) return;
  animating = on;
  if (on) {
    cancelFrameBuild();
    brush.stop();
  }
  for (const id of [
    'left',
    'printSetup',
    'save',
    'parts',
    'variant',
    'markers',
    'poseChoice',
    'poseStudio',
    'projects',
    'cacheSource',
    'topview',
    'analysis',
  ]) {
    $(id).inert = on;
  }
  $('export').disabled = on || !ready || $('overlay').value === 'original';
  $('brush').disabled =
    on || !ready || mode === 'mono' || planIndex != null || inspectionActive() || pieces.highlighting();
  document.body.classList.toggle('animating', on);
}
const playback = timeline({
  play: $('playPose'),
  input: $('percent'),
  output: $('poseLabel'),
  preview(clip, percent) {
    motionMode(true);
    view.animate(
      clip.sample(percent, poseState.edit),
      parts,
      reading('length'),
      $('hideMarkers').checked,
      mode === 'mono' && $('monoColor').value,
      usingTextures,
    );
  },
  finish(value) {
    motionMode(false);
    cancelFrameBuild();
    if (!ready || value !== poseState.percent) applyPose(poseState.edit);
    else {
      view.endMotion();
      showPose();
    }
  },
  error(e) {
    motionMode(false);
    showPose();
    fail(e);
  },
});
// Start decoding on desktop intent. Opening the studio shares this same
// request, and the normal load path reports errors or retries if necessary.
$('poseStudio').onpointerenter = (e) => {
  if (e.pointerType === 'mouse' && ready && !busy && availablePoses.length)
    getClip(model, poseState.sequence || 'rest-' + availablePoses[0].id).catch(() => {});
};
function displayAppearance(textures) {
  const direct =
    preset === 'raw' &&
    !+$('levels').value &&
    sourceColors.length ===
      parts.reduce(
        (n, p) =>
          n + (p.visible ? p.colors.length - ($('hideMarkers').checked ? (p.markers?.length ?? 0) : 0) : 0),
        0,
      );
  return studioAppearance(parts, {
    mode,
    mono: monoColor(),
    textures,
    hideMarkers: $('hideMarkers').checked,
    swatches,
    palette: palette(),
    direct,
    paint: brush.painted ?? (direct && mode === 'filament' ? paintSlots(slots, palette()) : null),
  });
}

$('poseStudio').onclick = () => {
  closePlan();
  previewFile(false);
  closeCompare();
  brush.stop();
  $('stage').viewport = view;
  const appearance = displayAppearance(
    usingTextures ||
      (printing() &&
        mode === 'full' &&
        !$('detailRow').hidden &&
        +$('texturePitch').value > 0 &&
        !brush.painted),
  );
  editScene({
    appearance,
    parts,
    actors,
    states: [poseState, ...companionPoses.slice(1)],
    options: availablePoses,
    getClip,
    query: api,
    length: reading('length'),
    hideMarkers: $('hideMarkers').checked,
    commit(draft, states, tracks, studioView) {
      parts = draft;
      if (poseState !== states[0]) {
        poseState = states[0];
        track = tracks[0];
        showPose();
      }
      companionPoses = states;
      drawParts();
      processMesh(false, { studioView });
    },
  });
};
function playerInfo(m) {
  if (m.kind !== 'player' || m.variant !== 0) return null;
  return { ...m.outfit, appearance: m.appearance };
}
// The selected stance is a real timeline frame. Keep the unposed models
// intact for Original, editing, pose playback and project restoration.
async function weaponIdle(data, next) {
  if (!data.stance) return;
  const state = { sequence: String(data.stance.sequence), percent: 0 };
  const clip = await getClip(data, state.sequence);
  poseParts(next, clip.sample(0), data);
  return { state, clip };
}
$('weaponState').onchange = async () => {
  const outfit = players[0];
  const weapon = $('weaponState').value;
  $('weaponState').value = outfit.weapon;
  if (busy || weapon === outfit.weapon) return;
  await replacePlayer(0, {
    name: model.profileName ?? '',
    ...outfitRecipe({ ...outfit, weapon }, false),
  });
};
async function replacePlayer(group, extra) {
  if (busy) return;
  closeCompare();
  const label = parts.find((p) => p.group === group).owner;
  block('Updating ' + label + '…');
  try {
    const data = await api('model', {
      kind: 'player',
      id: 'avatar',
      variant: 0,
      ...extra,
      extra: group ? 1 : 0,
    });
    data.profileName = extra.name;
    const old = parts.filter((p) => p.group === group);
    const next = modelParts(data, group);
    const anchor = old.find((p) => p.slot === 'Body' || p.slot === 'Torso') ?? old[0];
    for (const p of next) {
      const same = old.find((q) => q.slot === p.slot && q.id === p.id);
      const from = same ?? old.find((q) => q.slot === p.slot) ?? anchor;
      p.offset = from.offset.slice();
      p.factor = from.factor;
      p.angle = from.angle;
      p.roll = from.roll;
      p.pitch = from.pitch;
      if (same) {
        p.visible = same.visible;
        p.override = same.override;
      }
    }
    let posed;
    let state = group ? companionPoses[group] : poseState;
    const previous = actors[group];
    const switched = previous.outfit?.weapon !== data.outfit.weapon ||
      previous.stance?.group !== data.stance?.group;
    if (switched) {
      const initial = await weaponIdle(data, next);
      posed = initial?.clip;
      state = initial?.state ?? { sequence: '', percent: 35 };
    } else if (state.sequence) {
      try {
        const clip = await getClip(data, state.sequence);
        const frame = clip.sample(state.percent, state.edit);
        if (
          next.every(
            (p) => frame.parts[p.index]?.id === p.id && frame.parts[p.index].xyz.length === p.xyz.length,
          )
        ) {
          for (const p of next) {
            p.xyz = new Float32Array(frame.parts[p.index].xyz);
            p.markers = frame.parts[p.index].markers ?? p.markers;
          }
          posed = clip;
        }
      } catch {
        /* The new rig may not support this pose. */
      }
    }
    parts = parts
      .filter((p) => p.group !== group)
      .concat(next)
      .sort((a, b) => a.group - b.group);
    actors[group] = data;
    if (group) companionPoses[group] = posed ? state : { sequence: '', percent: 35 };
    players[group] = playerInfo(data);
    const { displayName } = sources[group];
    sources[group] = { kind: 'player', id: 'avatar', variant: 0, ...profile(data), displayName };
    if (!group) {
      model = data;
      setupPose();
      if (posed) {
        track = posed;
        poseState = state;
      }
    }
    showAssembly();
    processMesh(true);
  } catch (e) {
    const error = new Error(label + ' · ' + e.message);
    fail(error);
    return error;
  }
}
function setupPose(options) {
  track = null;
  playback.set(null, 35);
  availablePoses = [];
  poseState = { sequence: '', percent: 35 };
  weaponChoices($('weaponState'), model.outfit?.gear ?? [], model.outfit?.weapon);
  $('posing').hidden = !['npc', 'player'].includes(model.kind) || model.choices[model.variant] !== 'Body';
  $('findPoses').hidden = $('poseStudio').hidden = $('poseChoice').hidden = $('poseTime').hidden = true;
  if (!$('posing').hidden) readPoses(options);
}
async function readPoses(options) {
  const body = model;
  $('findPoses').hidden = true;
  $('poseLoading').hidden = false;
  $('posing').classList.add('loading');
  show('poseLoading', 'Loading poses…');
  try {
    const list =
      options ??
      (await api('poses', { kind: body.kind, id: body.id, ...(body.rigKey ? { rig: body.rigKey } : {}) }));
    if (model !== body) return;
    availablePoses = list;
    $('sequence').replaceChildren(
      new Option('Original', ''),
      ...list.map((p) => new Option(p.label + ' · ' + p.id, p.id)),
    );
    $('poseChoice').hidden = !list.length;
    if (poseState.sequence) showPose();
    syncStudio();
    $('poseLoading').hidden = !!list.length;
    if (!list.length) show('poseLoading', 'No supported animation for this body');
  } catch {
    if (model !== body) return;
    $('poseLoading').hidden = true;
    $('findPoses').hidden = false;
  } finally {
    if (model === body) $('posing').classList.remove('loading');
  }
}
$('findPoses').onclick = () => readPoses();
function poseChoice(sequence) {
  const list = $('sequence');
  list.querySelector('[data-custom]')?.remove();
  if (sequence.startsWith('rest-')) {
    const option = new Option('Custom pose', sequence);
    option.dataset.custom = '';
    list.options[0].after(option);
  }
  list.value = sequence;
}
function showPose() {
  poseChoice(poseState.sequence);
  const animated = poseState.sequence && !poseState.sequence.startsWith('rest-');
  playback.set(animated ? track : null, poseState.percent);
  $('poseTime').hidden = !animated;
}
async function applyPose(edit, fromStudio = false) {
  if (busy) return;
  const sequence = $('sequence').value,
    percent = Number($('percent').value);
  const switching = sequence !== poseState.sequence;
  if (switching) block('Loading animation…');
  try {
    const next = sequence ? (!switching && track ? track : await getClip(model, sequence)) : null;
    const posed = next ? next.sample(percent, edit) : model;
    const body = parts.filter((p) => p.primary != null);
    if (
      body.some(
        (p) => posed.parts[p.primary]?.id !== p.id || posed.parts[p.primary].xyz.length !== p.xyz.length,
      )
    )
      throw Error('Pose does not match these parts.');
    let changedMask = false;
    for (const p of body) {
      const frame = posed.parts[p.primary];
      p.xyz = new Float32Array(frame.xyz);
      const markers = frame.markers ?? model.parts[p.primary].markers;
      if (p.markers.length !== markers.length) changedMask = true;
      p.markers = markers;
    }
    if (changedMask) drawParts();
    poseState = { sequence, percent, edit };
    track = next;
    showPose();
    // Display the applied pose while the worker seals the new mesh and
    // fits the base. Export stays disabled until the final surface arrives.
    if (fromStudio && printing() && parts.some((p) => p.visible)) {
      view.animate(
        posed,
        parts,
        reading('length'),
        $('hideMarkers').checked,
        mode === 'mono' && $('monoColor').value,
        false,
      );
    }
    processMesh(switching && !fromStudio, { quiet: !switching });
  } catch (e) {
    showPose();
    fail(e);
  }
}
$('sequence').onchange = () => applyPose();
const folded = new Set();
function visibilityChanged() {
  drawParts();
  // Give immediate feedback while the exact print surface is recomputed.
  if (
    printing() &&
    parts.some((p) => p.visible && (!$('hideMarkers').checked || p.markers.length < p.colors.length))
  ) {
    const frame = { parts: model.parts.map((p, i) => parts.find((q) => q.primary === i) ?? p) };
    view.animate(
      frame,
      parts,
      reading('length'),
      $('hideMarkers').checked,
      mode === 'mono' && $('monoColor').value,
      false,
    );
  }
  processMesh(false, { reuseSource: true });
}
function syncStudio() {
  const visible = parts.filter((p) => p.visible);
  $('poseStudio').hidden = !visible.length || (!availablePoses.length && actors.length < 2);
}
let assemblyName = '';
function updateIdentity(grouped) {
  const ids = [...grouped.keys()];
  const labels = groupNames(actors, sources, ids);
  ids.forEach((id, i) => {
    for (const p of grouped.get(id)) p.owner = labels[i];
  });
  const multi = ids.length > 1,
    primary = actors[ids[0]];
  assemblyName = sceneTitle(labels);
  show(
    'identity',
    multi
      ? 'Scene · ' + ids.length + ' models'
      : primary.kind === 'player'
        ? primary.oldschool
          ? 'Player · OSRS'
          : 'Player · RS3'
        : names[primary.kind] + ' · ' + primary.id,
  );
  show('name', assemblyName);
  $('name').title = labels.join(' + ');
  $('name').classList.toggle('sceneName', multi);
  show('mobileName', assemblyName);
  show('poseOwner', multi ? 'Pose · ' + (labels[ids.indexOf(0)] ?? '') : 'Pose');
  $('poseChoice').classList.toggle('namedPose', multi);
  const included = ids
    .filter((id) => grouped.get(id).some((p) => p.visible))
    .map((id) => grouped.get(id)[0].owner);
  $('meshScope').hidden = !(multi || sources[ids[0]].displayName) || !included.length;
  show('meshScope', (included.length > 1 ? 'Combined mesh · ' : 'Model · ') + sceneTitle(included));
  $('meshScope').title = included.join(' + ');
}
function renameGroup(header, group, label) {
  const input = el('input', 'groupName');
  input.type = 'text';
  input.maxLength = nameLimit;
  input.setAttribute('aria-label', 'Display name for ' + label);
  input.value = sources[group].displayName ?? label;
  input.placeholder = actors[group].name;
  input.title = 'Clear to restore the default name';
  const finish = (save) => {
    if (save) {
      const value = cleanName(input.value);
      if (
        value &&
        value !== label &&
        parts.some(
          (p) => p.group !== group && p.owner.normalize().toLowerCase() === value.normalize().toLowerCase(),
        )
      ) {
        input.setCustomValidity('Choose a different name for this group.');
        input.reportValidity();
        return;
      }
      if (!value) delete sources[group].displayName;
      else if (value !== label) sources[group].displayName = value;
    }
    drawParts();
    if (save) {
      pieces.rename();
      checkpoint();
    }
    $('parts')
      .querySelector('[data-group="' + group + '"] .renameGroup')
      ?.focus({ preventScroll: true });
  };
  input.oninput = () => input.setCustomValidity('');
  input.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      finish(e.key === 'Enter');
    }
  };
  header.replaceChildren(
    input,
    button(Check, 'Save display name', () => finish(true)),
    button(X, 'Cancel rename', () => finish(false)),
  );
  input.focus({ preventScroll: true });
  input.select();
}
function confirmRemoval(group, label) {
  if (busy || animating) return;
  const dialog = $('removeModel');
  const source = sources[group];
  const last = sources.length === 1;
  const notes = [];
  if (last) notes.push('This is the last model. The scene will be empty.');
  else {
    notes.push('All its parts will be removed. The remaining models keep their poses and placement.');
    if (!parts.some((p) => p.group !== group && p.visible))
      notes.push('All remaining models are hidden. Use the checkboxes in Assembly to show them.');
    if (brush.painted || pieces.attached || pieces.excluded || contactPaint || planIndex != null)
      notes.push('Surface paint, painted contacts, loose piece choices and cuts may reset when the mesh changes.');
  }
  notes.push('You can undo this in Projects.');
  show('removeTitle', 'Remove “' + label + '” from the scene?');
  show('removeText', notes.join(' '));
  dialog.returnValue = 'cancel';
  dialog.onclose = () => {
    if (dialog.returnValue === 'remove' && sources[group] === source) removeGroup(group);
  };
  dialog.showModal();
}
async function removeGroup(group) {
  if (busy || animating) return;
  brush.stop();
  checkpoint();
  if (sources.length === 1) return clearScene();
  block('Removing model…');
  try {
    // Resolve the new primary timeline before mutating anything. A companion
    // already has its posed geometry, including any manual joint edits.
    const state = companionPoses[1] ?? { sequence: '', percent: 35 };
    const clip = !group && state?.sequence ? await getClip(actors[1], state.sequence) : null;
    closeCompare();
    for (const list of [actors, sources, players, companionPoses]) list.splice(group, 1);
    parts = parts.filter((p) => p.group !== group);
    for (const p of parts) {
      if (p.group > group) p.group--;
      p.primary = p.group === 0 ? p.index : null;
    }
    const collapsed = [...folded];
    folded.clear();
    for (const id of collapsed) if (id !== group) folded.add(id > group ? id - 1 : id);
    if (!group) {
      model = actors[0];
      setupPose();
      poseState = state;
      track = clip;
    }
    contactPaint = null;
    showAssembly();
    $('partPanel').open = true;
    processMesh(true);
  } catch (e) {
    fail(e);
  }
}
function clearScene() {
  closeCompare();
  previewFile(false);
  brush.stop();
  brush.clear();
  model = track = poseState = contactPaint = baseMap = slicer = null;
  sourceColors = slots = paletteMesh = null;
  swatches = [];
  usingTextures = false;
  view.clear();
  parts = [];
  actors = [];
  sources = [];
  players = [];
  companionPoses = [];
  availablePoses = [];
  playback.set(null, 35);
  folded.clear();
  edits.clear();
  baseOffset = [0, 0];
  hills = [];
  freeform = [];
  protectedColors = [];
  baseline = undefined;
  assemblyName = '';
  $('section').value = 100;
  $('overlay').value = 'off';
  $('analysis').hidden = $('check').hidden = true;
  $('positionBase').disabled = true;
  highlight();
  emptyAssembly();
  processMesh(true);
  projects.record(null);
  mobile.close();
}
function emptyAssembly() {
  drawParts();
  $('view').hidden = $('variant').hidden = $('posing').hidden = true;
  $('check').hidden = $('outputSummary').hidden = $('paint').hidden = true;
  $('meshScope').hidden = $('assembly').hidden = true;
  $('name').title = '';
  $('name').classList.remove('sceneName');
  show('name', 'Select a model');
  show('mobileName', 'Runeform');
  show('identity', 'Selection');
}
$('browseEmpty').onclick = () => {
  if (model) {
    revealSettings();
    mobile.open('parts');
    $('partPanel').open = true;
    $('partPanel').scrollIntoView({ block: 'nearest' });
    $('parts').querySelector('.assemblyGroup input')?.focus();
    return;
  }
  revealBrowser();
  mobile.open('browse');
  $('query').focus();
};
$('partPanel').addEventListener('toggle', () => {
  if (!$('partPanel').open) view?.clearSelection();
});
function drawParts() {
  view?.clearSelection();
  syncStudio();
  if (!parts.some((p) => p.primary != null)) $('posing').hidden = true;
  const host = $('parts');
  const markers = parts.reduce((n, p) => n + (p.visible ? p.markers.length : 0), 0);
  $('markers').hidden = !markers;
  show('markerCount', '(' + markers + ')');
  host.replaceChildren();
  const included = parts.filter((p) => p.visible).length;
  show('partCount', included + ' of ' + parts.length + (parts.length === 1 ? ' part' : ' parts'));
  if (parts.some((p) => !p.visible && !p.defaultHidden)) $('partPanel').open = true;
  const grouped = new Map();
  for (const p of parts) {
    if (!grouped.has(p.group)) grouped.set(p.group, []);
    grouped.get(p.group).push(p);
  }
  if (grouped.size) updateIdentity(grouped);
  for (const [group, members] of grouped) {
    const count = members.filter((p) => p.visible).length;
    const header = el('div', 'assemblyGroup'),
      toggle = el('input'),
      expand = el('button', 'assemblyTitle');
    toggle.type = 'checkbox';
    toggle.checked = !!count;
    toggle.indeterminate = count > 0 && count < members.length;
    toggle.setAttribute('aria-label', 'Include ' + members[0].owner);
    toggle.onchange = () => {
      for (const p of members) p.visible = toggle.checked;
      visibilityChanged();
    };
    const label = el('span', '', members[0].owner);
    expand.title = members[0].owner;
    expand.append(
      icon(folded.has(group) ? ChevronDown : ChevronUp),
      label,
      el('small', '', count + '/' + members.length),
    );
    expand.setAttribute('aria-expanded', String(!folded.has(group)));
    expand.onclick = () => {
      if (!folded.delete(group)) folded.add(group);
      drawParts();
    };
    header.dataset.group = group;
    const rename = button(Pencil, 'Rename ' + members[0].owner, () =>
      renameGroup(header, group, members[0].owner),
    );
    rename.classList.add('renameGroup');
    const remove = button(Trash2, 'Remove ' + members[0].owner + ' from scene', () =>
      confirmRemoval(group, members[0].owner),
    );
    remove.classList.add('removeGroup');
    header.append(toggle, expand, rename, remove);
    if (players[group]) {
      const edit = el('button', 'tool editOutfit', 'Edit outfit');
      edit.title = 'Edit outfit · ' + members[0].owner;
      edit.onclick = () => buildPlayer(group);
      header.append(edit);
    }
    host.append(header);
    if (folded.has(group)) continue;
    for (const p of members) {
      const row = el('div', 'part'),
        check = el('input'),
        edit = el('div', 'edit');
      check.type = 'checkbox';
      check.checked = p.visible;
      check.title = 'Include model ' + p.id;
      const item = p.itemName?.trim();
      const named = p.slot && item && item !== 'null' && item !== p.slot;
      const modelLabel = (p.slot || 'Model') + ' ' + p.id;
      const description = named ? item + ' · ' + modelLabel : modelLabel;
      check.setAttribute('aria-label', 'Include ' + p.owner + ' · ' + description);
      check.onchange = () => {
        p.visible = check.checked;
        visibilityChanged();
      };
      if (p.edit) {
        for (const [label, key, idx, min, max] of [
          ['X', 'offset', 0, -1e6, 1e6],
          ['Y', 'offset', 1, -1e6, 1e6],
          ['Z', 'offset', 2, -1e6, 1e6],
          ['X °', 'pitch', null, -360, 360],
          ['Y °', 'roll', null, -360, 360],
          ['Z °', 'angle', null, -360, 360],
          ['Scale', 'factor', null, 0.001, 100],
        ]) {
          const l = el('label', '', label),
            input = el('input');
          input.type = 'number';
          input.step = key === 'factor' ? 0.05 : 1;
          input.min = min;
          input.max = max;
          input.value = idx === null ? p[key] : p[key][idx];
          input.onchange = () => {
            const value = Math.min(max, Math.max(min, Number(input.value)));
            input.value = value;
            if (idx === null) p[key] = value;
            else p[key][idx] = value;
            processMesh(true);
          };
          l.append(input);
          edit.append(l);
        }
        const override = el('label', 'partColor', 'Part colour');
        override.append(
          colorInput(p.override ?? p.colors[0], 'Override model ' + p.id, (value) => {
            p.override = value;
            drawParts();
            processMesh();
          }),
        );
        edit.append(override);
        if (p.slot && parts.some((o) => o !== p && o.group === p.group && o.slot === p.slot)) {
          const match = el('button', 'tool', 'Match ' + p.slot);
          match.title = 'Apply this part colour to the whole equipment slot';
          match.onclick = () => {
            for (const other of parts)
              if (other.group === p.group && other.slot === p.slot)
                other.override = p.override ?? p.colors[0];
            drawParts();
            processMesh();
          };
          edit.append(match);
        }
        if (p.override != null) {
          const restore = el('button', 'restore', 'Restore');
          restore.onclick = () => {
            delete p.override;
            drawParts();
            processMesh();
          };
          edit.append(restore);
        }
      }
      const triangles = fmt(p.xyz.length / 9) + ' tri';
      const select = el('button', 'partSelect');
      const available = p.visible && p.xyz.length > ($('hideMarkers').checked ? p.markers.length * 9 : 0);
      select.disabled = !available;
      select.toggleAttribute('data-unavailable', !available);
      select.title = available ? 'Highlight in viewport · click again to clear' : 'Hidden in viewport';
      select.setAttribute('aria-label', 'Highlight ' + p.owner + ' · ' + description);
      select.setAttribute('aria-pressed', 'false');
      select.onclick = () => {
        if (select.getAttribute('aria-pressed') === 'true') return view.clearSelection();
        if (!ready || busy || animating || planIndex != null || !currentMesh?.assemblyBounds) return;
        if (inspectionActive()) toggleInspection();
        previewFile(false);
        brush.stop();
        pieces.stop();
        const { assemblyBounds, poseBounds } = currentMesh;
        const release = () => select.setAttribute('aria-pressed', 'false');
        if (view.highlight(p, assemblyBounds, poseBounds, $('hideMarkers').checked, release)) {
          select.setAttribute('aria-pressed', 'true');
          if (mobile.active) mobile.shrink();
        }
      };
      if (p.slot) {
        const label = el('div', 'partItem'),
          text = el('span', '', named ? item : p.slot),
          detail = el('small', 'partDetail', (named ? p.slot : 'Model') + ' · ' + p.id);
        detail.append(el('span', '', triangles));
        text.append(detail);
        select.append(text);
        label.append(check, select);
        row.append(label);
      } else {
        const label = el('span', '', modelLabel);
        label.title = p.owner;
        select.append(label, el('small', '', triangles));
        row.append(check, select);
      }
      row.append(
        button(p.edit ? ChevronUp : ChevronDown, 'Transform part', () => {
          p.edit = !p.edit;
          drawParts();
        }),
      );
      if (p.edit && members.length > 1)
        edit.append(
          button(Trash2, 'Remove part', () => {
            parts = parts.filter((other) => other !== p);
            $('variant').hidden = true;
            drawParts();
            processMesh(true);
          }),
        );
      host.append(row);
      if (p.edit) host.append(edit);
    }
  }
}

const printing = () => preset === 'solid' || preset === 'sla';
const preferences = {};
let nozzle = Number($('nozzle').value);
function applySettings(settings) {
  for (const [id, value] of Object.entries(settings)) {
    if (typeof value === 'boolean') $(id).checked = value;
    else $(id).value = value;
  }
}
function updatePrintProfile() {
  const name = $('printProfile').value;
  const original = defaults(preset, name, nozzle);
  const settings = {};
  for (const [id, value] of Object.entries(original)) {
    settings[id] =
      typeof value === 'boolean' ? $(id).checked : typeof value === 'number' ? reading(id) : $(id).value;
  }
  preferences[preset] = { name, settings };
  $('modified').hidden = Object.keys(original).every((id) => original[id] === settings[id]);
  show('profileSummary', summary(settings));
}
function restoreProfile() {
  const { name, settings } = preferences[preset] ?? { name: recommended[preset] };
  const options = Object.entries(profiles[preset]).map(
    ([id, label]) => new Option(label + (id === recommended[preset] ? ' · Recommended' : ''), id),
  );
  $('printProfile').replaceChildren(...options);
  $('printProfile').value = name;
  applySettings(settings ?? defaults(preset, name, nozzle));
}
$('printProfile').onchange = $('resetProfile').onclick = () => {
  applySettings(defaults(preset, $('printProfile').value, nozzle));
  processMesh(false, { refreshMaps: true });
};
const reading = (id) => {
  const field = $(id);
  field.value = Math.max(Number(field.min), Math.min(Number(field.max), Number(field.value)));
  return Number(field.value);
};
function inspectionButton() {
  const active = inspectionActive();
  $('inspectPrint').classList.toggle('on', active);
  $('inspectPrint').setAttribute('aria-pressed', String(active));
  $('inspectPrint').title = active ? 'Close inspection' : 'Inspect print';
}
function inspectionActive() {
  return printing() && !$('analysis').hidden;
}
function updateCut() {
  previewFile(false);
  if (stopCompare && inspectionActive()) closeCompare();
  const value = Number($('section').value);
  view.section(value === 100 ? null : value / 100);
  probe.hidden = value !== 100;
  inspectionButton();
  show('cut', value === 100 ? 'Off' : ((height * value) / 100).toFixed(1) + ' mm');
  if (inspectionActive()) brush.stop();
  $('brush').disabled =
    busy || !ready || mode === 'mono' || planIndex != null || inspectionActive() || pieces.highlighting();
}
let measured;
const probe = el('strong');
$('view').addEventListener('pointermove', probeWall);
$('view').addEventListener('pointerup', (e) => {
  if (e.pointerType === 'touch') probeWall(e);
});
function probeWall(e) {
  if (!measured || busy || !ready || e.buttons || $('section').value !== '100') return;
  const hit = view.pick(e.clientX, e.clientY);
  if (!hit) {
    probe.textContent = mobile.active ? 'Tap a face' : 'Hover a face';
    return;
  }
  const value = measured[hit.faceIndex];
  probe.textContent = value < 0 ? 'Uncertain' : '≈ ' + value.toFixed(2) + ' mm';
}
function updateReport(r) {
  measured = r?.values;
  view.diagnostic(r?.colors, r?.reference);
  const legend = $('legend');
  legend.replaceChildren();
  $('report').hidden = legend.hidden = !r;
  if (!r) return;
  function label(color, text) {
    const s = el('span', '', text);
    s.prepend(el('i', color));
    legend.append(s);
  }
  if (r.mode === 'original') {
    label('grey', 'Original · preview only');
    show('report', 'Before print processing. Choose Off to return to the export mesh.');
  } else if (r.mode === 'tips') {
    label('amber', 'Fine tips');
    show(
      'report',
      r.count +
        ' pointed details estimated narrower than ' +
        r.target +
        ' mm at that depth. Short or rounded tips can be missed.',
    );
  } else if (r.mode === 'deviation') {
    label('green', 'Under 0.1 mm');
    label('amber', '0.1–0.5 mm');
    label('red', 'Over 0.5 mm');
    legend.append(probe);
    show(
      'report',
      'Face centres to nearest original surface · ' +
        r.peak.toFixed(2) +
        ' mm maximum. Includes added geometry.',
    );
  } else if (r.mode === 'walls') {
    label('red', 'Below ' + (r.target * 0.7).toFixed(2) + ' mm');
    label('amber', (r.target * 0.7).toFixed(2) + '–' + r.target + ' mm');
    label('green', 'At target or above');
    label('grey', 'Uncertain');
    probe.textContent = mobile.active ? 'Tap a face' : 'Hover a face';
    probe.hidden = $('section').value !== '100';
    legend.append(probe);
    show(
      'report',
      fmt(r.thin) +
        ' faces below target · ' +
        r.thinArea.toFixed(1) +
        ' mm² flagged · ' +
        fmt(r.unknown) +
        ' uncertain. Estimates from four rays per face.',
    );
  } else if (r.mode === 'crossings') {
    label('red', 'Intersecting triangles');
    show(
      'report',
      fmt(r.count) +
        ' crossing pairs' +
        (r.complete ? '. Coplanar overlaps can be missed.' : ' or more. Check incomplete.'),
    );
  } else {
    label('red', 'Low points');
    label('amber', 'Downward faces');
    show(
      'report',
      fmt(r.minima) +
        ' raised minima · ' +
        fmt(r.overhangs) +
        ' downward faces. ' +
        (r.peak > 0
          ? 'Peak cup area ' + r.peak.toFixed(1) + ' mm² at Z ' + r.height.toFixed(1) + ' mm. '
          : 'No cup detected. ') +
        'Estimated trapped space ' +
        r.trapped.toFixed(1) +
        ' mm³ at ' +
        r.pitch.toFixed(2) +
        ' mm sampling. Verify supported layers in your slicer.',
    );
  }
}
function scan(allowPlayback = false) {
  if (!ready || !printing()) return;
  const scan = $('overlay').value;
  if (scan === 'off') {
    updateReport(null);
    block('');
    return;
  }
  closeCompare();
  block('Inspecting print geometry…', allowPlayback === true);
  $('cancel').hidden = false;
  worker.postMessage({ scan, target: reading('target') });
}
$('section').oninput = updateCut;
$('overlay').onchange = scan;
function toggleInspection() {
  const opening = $('analysis').hidden;
  if (opening) {
    closePlan();
    closeCompare();
    pieces.stop();
    brush.stop();
    mobile.close();
  }
  $('analysis').hidden = !opening;
  $('section').value = 100;
  $('overlay').value = opening ? (preset === 'sla' ? 'resin' : 'walls') : 'off';
  updateCut();
  scan();
}
$('inspectPrint').onclick = $('closeInspect').onclick = toggleInspection;
$('advanced').ontoggle = () => {
  if ($('advanced').open) $('advanced').scrollIntoView({ block: 'nearest' });
};
$('target').onchange = () => {
  updatePrintProfile();
  if ($('reinforce').checked) processMesh(false, { reuseSource: true });
  else if (['walls', 'tips'].includes($('overlay').value)) scan();
};
$('nozzle').onchange = () => {
  const { name, settings } = preferences.solid;
  const next = Number($('nozzle').value);
  applySettings(changeNozzle(name, settings, nozzle, next));
  nozzle = next;
  processMesh(false, { refreshMaps: true });
};
$('cancel').onclick = () => {
  worker?.terminate();
  restoring = null;
  block('');
  $('cancel').hidden = true;
  $('overlay').value = 'off';
  $('levels').value = '0';
  $('presets').querySelector('[value=raw]').click();
};

$('positionBase').onclick = editBase;
let baseExpanded;
function editBase() {
  // Keep Undo and Clear available if a particular brush stroke
  // failed the fusion check. The next edit will retry the full build.
  if (busy || !baseMap) return;
  closeCompare();
  closePlan();
  pieces.stop();
  if (!$('analysis').hidden) toggleInspection();
  brush.stop();
  baseExpanded = document.body.classList.contains('expanded');
  mobile.close();
  block('Preparing base editor…');
  worker.postMessage({ editTerrain: 'position' });
}
function updateBase() {
  processMesh(false, { baseOnly: true });
}
function processMesh(
  reset = false,
  {
    quiet = false,
    baseOnly = false,
    detailOnly = false,
    reuseSource = false,
    refreshMaps = false,
    studioView,
  } = {},
) {
  view?.clearSelection();
  // An idle print worker can keep its wall helpers between edits. Texture
  // changes still need new part maps. Never reuse a busy or cancelled job.
  const idle = !!(ready && !busy && worker);
  const sameSource = reuseSource && idle;
  $('repairRow').hidden = printing();
  const reuseBase = baseOnly && idle && printing();
  const reuseDetail = detailOnly && idle && printing();
  const keepWorker = reuseBase || reuseDetail || sameSource || (refreshMaps && idle);
  if (!keepWorker) worker?.terminate();
  planIndex = currentMesh = null;
  pieces.reset();
  sourceFaces = null;
  updateExport();
  ready = false;
  // Reserve the previous report's space so changing presets doesn't jump the sidebar.
  $('check').style.visibility = 'hidden';
  const length = Math.min(2000, Math.max(5, Number($('length').value) || 120));
  $('length').value = length;
  const levels = Number($('levels').value);
  const smoothMethod = $('smoothMethod').value;
  $('smoothRow').hidden = $('smoothHint').hidden = !levels;
  const relax = smoothMethod === 'taubin';
  $('levels').options[1].text = relax ? 'Light · 2 passes' : 'Light · 4× faces';
  $('levels').options[2].text = relax ? 'Fine · 4 passes' : 'Fine · 16× faces';
  show(
    'smoothHint',
    relax
      ? 'Softens uneven areas without adding faces.'
      : smoothMethod === 'loop'
        ? 'Rounds curved forms and may soften small details.'
        : 'Keeps original corners and limits rounding on narrow triangles. For exact geometry, turn smoothing off.',
  );
  $('terrainTools').hidden = $('terrain').value === 'plain';
  $('terrainColor').hidden = !$('inlay').checked;
  show('patternNumber', Number($('seed').value) + 1);
  $('patternRow').hidden = $('wrap').parentElement.hidden = $('terrainTools').hidden;
  $('fdmSettings').hidden = preset !== 'solid';
  $('resinSettings').hidden = preset !== 'sla';
  $('drainSettings').hidden = !$('hollow').checked;

  measured = null;
  $('legend').hidden = $('report').hidden = $('changes').hidden = $('cavity').hidden = true;
  show(
    'targetHint',
    preset === 'sla'
      ? 'Use your resin profile’s minimum feature size.'
      : 'The nozzle suggests a target. Match it to your slicer’s line width.',
  );

  const eligible = parts.some(
    (p) =>
      p.visible && p.layers?.some((l) => !isEmblem(p, l) && (l.alpha === 'blend' || l.alpha === 'cutoff')),
  );
  $('detailRow').hidden =
    !printing() || !parts.some((p) => p.visible && p.override == null && p.layers?.length);
  $('detailHelp').hidden = $('detailRow').hidden || !+$('texturePitch').value;
  $('cutoutOptions').hidden = !printing() || !eligible;
  show(
    'cutoutStatus',
    $('cutouts').checked
      ? 'Tracing transparent areas…'
      : 'Turn transparent areas into real openings in the mesh.',
  );
  if (!eligible) $('cutouts').checked = false;
  $('cleanupSummary').hidden = true;
  $('playerDetail').hidden = true;
  if (printing()) updatePrintProfile();
  else if (preset === 'raw')
    show(
      'description',
      levels
        ? 'Smooth the source mesh without sealing holes.'
        : 'Keep the original triangles at the selected scale.',
    );
  else
    show(
      'description',
      'Remove duplicate and collapsed faces, align faces and patch small holes. Intersections are reported without moving vertices.',
    );
  if (!printing() && mode !== 'full' && parts.some((p) => p.visible && p.layers?.some((l) => isEmblem(p, l))))
    $('description').textContent += ' Skillcape symbols use raised geometry.';
  const baseOn = printing() && $('base').value !== 'off';
  const reveal = baseOn && $('baseSettings').hidden;
  $('baseSettings').hidden = !baseOn;
  if (reveal) requestAnimationFrame(() => $('baseSettings').scrollIntoView({ block: 'nearest' }));
  const number = reading;
  $('embed').max = (number('baseHeight') - 0.1).toFixed(1);
  $('letterRow').hidden = !$('baseName').value.trim();
  const base = baseOn
    ? {
        hills,
        freeform,
        offset: baseOffset,
        paint: contactPaint,
        shape: $('base').value,
        connect: $('connectFeet').checked,
        surface: $('terrain').value,
        border: $('border').checked,
        wrap: $('wrap').checked,
        seed: Number($('seed').value),
        detail: $('inlay').checked ? parseInt($('terrainColor').value.slice(1), 16) : null,
        label: lettering($('baseName').value, $('letterStyle').value),
        accent: parseInt($('accent').value.slice(1), 16),
        margin: number('rim'),
        height: number('baseHeight'),
        embed: number('embed'),
        color: parseInt($('baseColor').value.slice(1), 16),
      }
    : null;
  if (!parts.some((p) => p.visible && (!$('hideMarkers').checked || p.markers.length < p.colors.length))) {
    closeCompare();
    $('view').hidden = true;
    $('paint').hidden = true;
    show('bounds', '—');
    show('triangles', '—');
    // Keep an all-hidden assembly in session history so removing the last
    // visible group can still be undone. No paint belongs to an empty mesh.
    if (parts.length && !parts.some((p) => p.visible)) {
      restoring = null;
      projects.record({ ...capture(), paint: null, key: null });
    }
    block('');
    if (parts.some((p) => p.visible))
      message('Only transparent faces remain. Uncheck Hide transparent faces to see them.', true);
    return;
  }
  $('view').hidden = false;
  block(printing() ? 'Preparing print geometry…' : 'Preparing geometry…', quiet);
  if (quiet && !printing()) message('');
  $('cancel').hidden = !printing();
  if (!keepWorker)
    worker = new Worker(new URL('./work.js', import.meta.url), { type: 'module' });
  worker.onerror = (e) => fail(Error(e.message || 'Mesh processing failed.'));
  worker.onmessage = ({ data: r }) => {
    if (r.editor) {
      block('');
      const panels = [
        $('panels'),
        ...document.querySelectorAll('header > :not(#reportProblem,#help)'),
        $('dock'),
      ];
      const hidden = $('view').hidden;
      $('view').hidden = false;
      try {
        if (mode === 'mono') r.editor.mono = monoColor();
        r.editor.freeform = freeform;
        r.editor.multiple = sources.length > 1;
        view.editBase(r.editor, hills, worker, (draft) => {
          document.body.classList.remove('sculpting');
          for (const panel of panels) panel.inert = false;
          $('view').hidden = hidden;
          mobile.open('print', baseExpanded);
          $('positionBase').focus({ preventScroll: true });
          if (!draft) return;
          baseOffset = draft.offset;
          hills = draft.hills;
          freeform = draft.freeform;
          contactPaint = draft.marks.length ? { key: r.editor.key, marks: draft.marks } : null;
          $('connectFeet').checked = draft.connect;
          updateBase();
        });
        document.body.classList.add('sculpting');
        for (const panel of panels) panel.inert = true;
      } catch (e) {
        $('view').hidden = hidden;
        fail(e);
      }
      return;
    }
    if (r.error) {
      restoring = null;
      if (ready) {
        if (pieces.bridgeError(r.error)) return block('');
        pieces.stop();
        fail(Error(r.error));
        return;
      }
      closeCompare();
      $('view').hidden = true;
      $('paint').hidden = true;
      if (printing() && $('cutouts').checked) {
        mobile.open('print');
        show('cutoutStatus', 'Try a different thickness or turn off cutouts.');
        $('cutoutOptions').scrollIntoView({ block: 'nearest' });
      } else if (preset === 'sla' && $('hollow').checked) {
        mobile.open('print');
        $('advanced').open = true;
        $('drainSettings').scrollIntoView({ block: 'nearest' });
      }
      fail(Error(r.error));
      return;
    }
    if (r.preview) {
      showPlan(r);
      return;
    }
    if (r.review) {
      pieces.receive(r);
      updateExport();
      block('');
      return;
    }
    if (r.comparison) {
      block('');
      $('compare').title = 'Close comparison';
      $('compare').classList.add('on');
      $('compare').setAttribute('aria-pressed', 'true');
      stopCompare = compareModel({
        ...comparisonState(r.comparison),
        view,
        close: closeCompare,
        model,
        source: $('source').value,
        options: [...$('source').options].filter((o) => !o.hidden),
        api,
      });
      return;
    }
    if (r.diagnostic) {
      updateReport(r.diagnostic);
      block('');
      return;
    }
    if (r.bytes) {
      download(r.bytes, r.split, r.filename);
      return;
    }
    if (!r.filtered) {
      swatches = r.palette || [];
      if (slicer && $('slicerProject').checked && swatches.length) {
        const matched = closestSpools(swatches, slicer.colors);
        edits = new Map(swatches.map((c, i) => [c, matched[i]]));
      }
      slots = r.slots;
    }
    if (r.recolor) {
      drawPaint();
      block('');
      return;
    }
    if (!r.filtered) {
      const original = r.sourceMesh ?? r;
      paletteMesh = { faces: original.faces, verts: original.verts, colors: original.colors };
      sourceColors = original.colors;
      brush.mesh(original);
      if (restoring && restoring.key === brush.key) brush.restore(restoring.paint);
      restoring = null;
      height = r.size[2];
    }
    currentMesh = {
      assemblyBounds: r.filtered ? currentMesh?.assemblyBounds : r.assemblyBounds,
      poseBounds: r.filtered ? currentMesh?.poseBounds : r.poseBounds,
      cutFaces: r.filtered ? currentMesh?.cutFaces : r.cutFaces,
      verts: r.verts,
      faces: r.faces,
      sourceFaces: r.sourceFaces,
      size: r.size,
      open: r.open,
      bad: r.bad,
      crossing: r.crossing,
      shells: r.shells,
      baseSize: r.baseSize,
      contactCount: r.contactCount,
    };
    sourceFaces = r.sourceFaces;
    view.show(r, !r.filtered && reset, r.filtered ? undefined : studioView);
    pieces.receive(r);
    updateExport();
    if (printing()) updateCut();
    if (!r.filtered) {
      if (printing() && $('cutouts').checked)
        show(
          'cutoutStatus',
          r.cutFaces
            ? 'Openings carved. Check thin edges in Inspect.'
            : 'No printable openings found at this size.',
        );
      $('playerDetail').hidden = !r.limitedSheets;
      if (r.cleanup) {
        const { removed, flipped, filled, before, after, open } = r.cleanup;
        $('cleanupSummary').hidden = false;
        show(
          'cleanupSummary',
          fmt(removed) +
            ' removed · ' +
            fmt(flipped) +
            ' reoriented · ' +
            fmt(filled) +
            ' holes patched · Conflicts ' +
            fmt(before) +
            ' → ' +
            fmt(after) +
            ' · Open edges ' +
            fmt(open) +
            ' → ' +
            fmt(r.open),
        );
      }
      $('changes').hidden = !r.changes.length;
      show('changes', r.changes.join(' · '));
      if (r.drains) {
        $('cavity').hidden = false;
        show(
          'cavity',
          (r.saved / 1000).toFixed(2) +
            ' mL removed · Hole centres (X, Y, Z in mm) ' +
            r.drains.map((p) => p.map((v) => (Math.abs(v) < 0.05 ? 0 : v).toFixed(1)).join(', ')).join(' / '),
        );
      }
      if (r.baseSize) {
        baseMap = r.footprint;
        $('positionBase').disabled = !baseMap;
        baseOffset = baseMap?.shift ?? baseOffset;
        $('baseShift').hidden = !baseOffset.some(Boolean);
        show('baseShift', 'Position · X ' + baseOffset[0].toFixed(2) + ' · Y ' + baseOffset[1].toFixed(2) + ' mm');
        if (contactPaint && contactPaint.key !== r.contactKey) contactPaint = null;
        show('baseSize', r.baseSize.map((n) => n.toFixed(1)).join(' × ') + ' mm');
        $('contactStatus').hidden = r.contactCount == null;
        show(
          'contactStatus',
          r.contactCount
            ? r.contactCount +
                (r.contactCount === 1 ? ' terrain rise' : ' terrain rises') +
                ' · Check the contact points.'
            : contactPaint
              ? 'No rises added. Check painted areas from below.'
              : 'No raised contacts detected.',
        );
      }
    }
    drawPaint(r.compareSource);
    ready = true;
    if (baseline === undefined) baseline = sceneState();
    show('bounds', r.size.map((x) => x.toFixed(1)).join(' × '));
    show('triangles', fmt(r.faces.length / 3));
    const warn = r.open || r.bad || r.shells > 1 || r.crossing || r.crossing === null;
    const issues = [
      pieces.excluded && pieces.excluded + ' excluded',
      r.open && fmt(r.open) + ' open edges',
      r.bad && fmt(r.bad) + ' edge conflicts',
      r.shells > 1 && r.shells + ' shells',
      r.crossing ? 'Intersections' : r.crossing === null ? 'Scan incomplete' : '',
    ].filter(Boolean);
    $('meshAlert').setAttribute('aria-expanded', 'false');
    $('meshAlert').classList.toggle('pass', !issues.length);
    show('alertText', issues.join(' · ') || 'Edge checks passed');
    $('check').style.visibility = '';
    $('check').hidden = false;
    $('check').classList.toggle('warn', !!warn);
    show(
      'verdict',
      r.open || r.bad
        ? 'Check mesh before slicing'
        : r.shells > 1
          ? 'Disconnected shells'
          : r.crossing
            ? 'Check intersecting faces'
            : r.crossing === null
              ? 'Intersection check incomplete'
              : 'Edge checks passed',
    );
    show(
      'detail',
      [
        pieces.excluded ? pieces.excluded + ' excluded' : '',
        pieces.attached ? pieces.attached + ' attached' : '',
        r.open + ' open edges',
        r.bad + ' edge conflicts',
        r.shells + ' shell' + (r.shells === 1 ? '' : 's'),
        r.crossing ? 'intersections detected' : r.crossing === null ? 'intersection check incomplete' : '',
        r.removed ? fmt(r.removed) + (r.removed === 1 ? ' face removed' : ' faces removed') : '',
      ]
        .filter(Boolean)
        .join(' · '),
    );
    if (printing() && $('overlay').value !== 'off') scan(quiet);
    else block('');
  };
  worker.postMessage({
    restore: restoring?.selection ? { ...restoring.selection, key: restoring.key } : null,
    withReference: !!stopCompare,
    bakeEmblems: printing() || mode !== 'full',
    reuseBase,
    reuseDetail,
    trackDetail: !$('detailRow').hidden,
    visibility: sameSource ? parts.map((p) => p.visible) : null,
    parts:
      reuseBase || sameSource
        ? undefined
        : parts.map(({ maps, layers, ...p }) => {
            if (printing() && (p.group ? companionPoses[p.group] : poseState)?.sequence)
              p.rest = new Float32Array(actors[p.group].parts[p.index].xyz);
            return (printing() && ($('cutouts').checked || +$('texturePitch').value)) ||
              (p.slot === 'Cape' && (printing() || mode !== 'full'))
              ? { ...p, maps, layers }
              : p;
          }),
    nozzle: preset === 'solid' ? nozzle : null,
    detail: printing() && !$('detailRow').hidden ? +$('texturePitch').value : 0,
    cutouts: printing() && $('cutouts').checked,
    fix: printing() && $('fix').checked,
    reinforce: printing() && $('reinforce').checked,
    target: number('target'),
    hollow:
      preset === 'sla' && $('hollow').checked
        ? {
            wall: number('shellWall'),
            diameter: number('drain'),
            axis: $('axis').value,
            vent: $('vent').value === 'top',
          }
        : null,
    hideMarkers: $('hideMarkers').checked,
    length,
    preset,
    wall: number('wall'),
    levels,
    smoothMethod,
    base,
    limit: limit(),
    protectedColors,
    threshold: Number($('threshold').value),
  });
}
for (const id of [
  'length',
  'wall',
  'texturePitch',
  'cutouts',
  'fix',
  'reinforce',
  'shellWall',
  'drain',
  'vent',
  'axis',
  'hollow',
  'levels',
  'smoothMethod',
])
  $(id).onchange = () =>
    processMesh(id === 'length', {
      detailOnly: id === 'texturePitch',
      refreshMaps: id === 'cutouts',
      reuseSource: id !== 'texturePitch' && id !== 'cutouts',
    });
for (const id of [
  'wrap',
  'inlay',
  'terrainColor',
  'rim',
  'baseHeight',
  'embed',
  'baseColor',
  'base',
  'terrain',
  'accent',
  'border',
  'baseName',
  'letterStyle',
])
  $(id).onchange = updateBase;
function changePattern(step) {
  $('seed').value = (Number($('seed').value) + step + 10000) % 10000;
  updateBase();
}
$('previousPattern').onclick = () => changePattern(-1);
$('variation').onclick = () => changePattern(1);
// The terrain gallery uses these palettes and pattern variants.
const finishes = {
  plain: ['#54443b', null, 0],
  rock: ['#7d818b', null, 2],
  cobbles: ['#998876', '#514b49', 0],
  grass: ['#54744d', '#94aa59', 3],
  sand: ['#c79e65', null, 5],
  dungeon: ['#74818d', '#343b41', 2],
  timber: ['#935836', '#452a24', 5],
  lava: ['#484145', '#e66b24', 1],
  temple: ['#d1b582', '#715031', 3],
};
function restoreColours(changePattern) {
  const [base, detail, seed] = finishes[$('terrain').value];
  $('baseColor').value = base;
  $('inlay').checked = !!detail;
  $('terrainColor').value = detail ?? '#514b49';
  if (changePattern) $('seed').value = seed;
  else $('accent').value = '#ebc47a';
  updateBase();
}
$('terrain').onchange = () => restoreColours(true);
$('resetColors').onclick = () => restoreColours(false);
$('repairOriginal').onchange = () => {
  preset = $('repairOriginal').checked ? 'clean' : 'raw';
  processMesh();
};
$('presets').onclick = (e) => {
  if (!e.target.value) return;
  preset = e.target.value === 'raw' && $('repairOriginal').checked ? 'clean' : e.target.value;
  $('section').value = 100;
  $('overlay').value = 'off';
  $('advanced').open = false;
  $('analysis').hidden = true;
  select('presets', e.target);
  $('description').hidden = printing();
  for (const id of ['advanced', 'profilePanel', 'baseRow']) $(id).hidden = !printing();
  if (printing()) restoreProfile();
  processMesh();
  if (printing()) $('printSetup').scrollIntoView({ block: 'start' });
};
$('formats').onclick = (e) => {
  if (!e.target.value) return;
  if (['obj', 'glb'].includes(e.target.value)) closePlan();
  previewFile(false);
  format = e.target.value;
  fileHint();
  select('formats', e.target);
  updateExport();
  checkpoint();
};
function download(bytes, split = false, filename) {
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
  a.download =
    filename ??
    [
      ...(model.oldschool ? ['OSRS'] : []),
      assemblyName.replace(/[^a-z0-9]+/gi, '-'),
      model.id,
      ...(poseState?.sequence ? ['pose' + poseState.sequence + '-' + poseState.percent] : []),
      preset,
      ...(preset === 'sla' && $('hollow').checked ? ['hollow'] : []),
      ...(Number($('levels').value) ? [$('smoothMethod').value + $('levels').value] : []),
      ...(printing() && $('base').value !== 'off' ? [$('base').value] : []),
      format === 'stl'
        ? 'mono'
        : mode === 'filament'
          ? new Set(brush.painted ?? palette()).size + 'col'
          : mode,
      ...(printing() && $('cutouts').checked ? ['cutouts'] : []),
      ...(printing() && !$('detailRow').hidden && +$('texturePitch').value
        ? ['detail' + $('texturePitch').value]
        : []),
      ...(format === 'obj' ? ['obj'] : []),
      ...(embedMaps() ? ['textures'] : []),
      ...(pieces.excluded ? ['selection'] : []),
      ...(pieces.attached ? ['bridged'] : []),
      ...(split ? [format, planIndex != null ? 'split' : 'pieces'] : []),
      $('length').value + 'mm',
    ].join('_') +
      '.' +
      (split || format === 'obj' ? 'zip' : format);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  block('');
}
$('export').onclick = async () => {
  brush.stop();
  block('Encoding ' + format.toUpperCase() + '…');
  try {
    if (format === 'glb') download(await view.glb());
    else if (format === 'obj') download(await view.obj());
    else
      worker.postMessage({
        format,
        mode,
        split: planIndex != null || pieces.exports(format),
        planExport: planIndex,
        texture: embedMaps() ? view.texturePacket() : null,
        project: !$('projectRow').hidden && $('slicerProject').checked ? slicer : null,
        palette: palette(),
        monoColor: monoColor(),
        painted: brush.painted,
      });
  } catch (e) {
    fail(e);
  }
};
const lightPreset = $('lightPreset');
const savedLighting = stored('lighting', 'studio');
lightPreset.value = savedLighting === 'classic' ? 'theme' : savedLighting;
if (!lightPreset.value) lightPreset.value = 'studio';
lightPreset.onchange = () => {
  persist('lighting', lightPreset.value);
  view.lighting(lightPreset.value);
  document.querySelector('.ikStage')?.cameraTools?.lighting(lightPreset.value);
};
const activeView = () => document.querySelector('.ikStage')?.cameraTools ?? view;
$('frame').onclick = () => activeView().frame();
$('angles').onclick = (e) => {
  if (e.target.tagName === 'BUTTON' && !e.target.classList.contains('grip')) {
    select('angles', e.target);
    activeView().frame(e.target.textContent);
  }
};
$('grid').onclick = () => $('grid').classList.toggle('on', activeView().grid());
for (const id of ['wire', 'shaded'])
  $(id).onclick = () => {
    activeView().wire(id === 'wire');
    $('wire').classList.toggle('on', id === 'wire');
    $('shaded').classList.toggle('on', id === 'shaded');
  };
document.addEventListener('keydown', (e) => {
  if (document.body.matches('.sculpting, .bridgeEditing')) return;
  if (
    e.ctrlKey ||
    e.altKey ||
    e.metaKey ||
    ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) ||
    document.querySelector('dialog[open]') ||
    document.body.classList.contains('poseEditing')
  )
    return;
  if (animating) {
    if (e.key === 'Escape') playback.commit();
    return;
  }
  if (busy) return;
  if (e.key === 'Escape' && $('parts').querySelector('.partSelect[aria-pressed=true]'))
    return view.clearSelection();
  if (e.key === 'Escape' && previewingFile) return previewFile(false);
  if (e.key === 'Escape' && inspectionActive()) return toggleInspection();
  if (e.key === 'Escape' && stopCompare) return closeCompare();
  if (e.key === 'Escape' && planIndex != null) closePlan();
  if (e.key === '/') {
    e.preventDefault();
    revealBrowser();
    mobile.open('browse');
    $('query').focus();
  }
  if (e.key.toLowerCase() === 'f') view?.frame();
});
function gameFor(option) {
  return option.dataset.game || 'rs3';
}
function syncGame() {
  const source = $('source');
  if (!source.selectedOptions.length) return false;
  const game = gameFor(source.selectedOptions[0]);
  if (document.body.classList.contains('oldschool') !== (game === 'osrs')) {
    $('query').value = '';
    kind = 'npc';
    select('kinds', $('kinds').firstElementChild);
    clearTimeout(searchTimer);
  }
  const choice = $('game').querySelector('[value="' + game + '"]');
  for (const button of $('game').children) button.setAttribute('aria-pressed', String(button === choice));
  $('activeGame').replaceChildren(choice.firstElementChild.cloneNode(true));
  $('activeGame').title = choice.title;
  $('activeGame').setAttribute('aria-label', choice.title);
  for (const opt of source.options) opt.disabled = opt.hidden = gameFor(opt) !== game;
  $('player').title = game === 'osrs' ? 'Build an Old School outfit' : 'Build or import an RS3 player';
  $('player').setAttribute('aria-label', $('player').title);
  document.body.classList.toggle('oldschool', game === 'osrs');
  return game === 'osrs';
}
function switchSource(recent) {
  const osrs = syncGame();
  const switchingGames = !!model?.oldschool !== osrs;
  const source = $('source');
  show(
    'status',
    source.value === 'local'
      ? 'Local NXT cache'
      : source.selectedOptions[0].title + (__PAGES__ ? ' · Browser' : ' · On demand'),
  );
  ready = false;
  worker?.terminate();
  parts = [];
  // Keep the sidebars in place while the new cache resolves. The old
  // controls are inert until the replacement model has been prepared.
  document.body.classList.toggle('switchingSource', !!model);
  planIndex = currentMesh = null;
  pieces.reset();
  closeCompare();
  $('legend').hidden = true;
  show('bounds', '—');
  show('triangles', '—');
  const previous = model;
  model = null;
  search();
  if (recent?.kind) return load(recent.id, false, recent.variant, recent.kind);
  if (switchingGames || !previous) return load(osrs ? 239 : 50, false, 0, 'npc');
  load(previous?.id ?? 50, false, 0, previous?.kind ?? 'npc', profile(previous));
}
async function boot() {
  block('Reading cache snapshots…');
  try {
    // Start the cache worker and archive lookup before WebGL setup and font I/O.
    const startup = Promise.all([
      api('sources'),
      Promise.allSettled([document.fonts.load('72px Jersey'), document.fonts.load('700 54px Inter')]),
      Promise.resolve().then(() => preview($('view'))),
    ]);
    const [{ list, hasLocal }, , viewport] = await startup;
    view = viewport;
    brush = painter(
      view,
      () => {
        if (ready && currentMesh && !busy) applyColors();
      },
      () => {
        view.clearSelection();
        closeCompare();
        mobile.close();
        previewFile(false);
      },
    );
    if (!list.length && !hasLocal) throw Error('No supported cache found.');
    $('source').replaceChildren(
      ...list.map((s) => {
        const option = new Option('#' + s.id + ' · ' + s.date, s.id);
        option.title = 'OpenRS2 · ' + (s.oldschool ? 'OSRS' : 'RS3') + ' · ' + option.text;
        if (s.oldschool) option.dataset.game = 'osrs';
        return option;
      }),
    );
    if (hasLocal) $('source').add(new Option('Local NXT cache', 'local'));
    $('game').hidden = !list.some((s) => s.oldschool);
    $('game').firstElementChild.disabled = !hasLocal && !list.some((s) => !s.oldschool);
    $('game').onclick = (e) => {
      const button = e.target.closest('button');
      if (!button || busy || button.getAttribute('aria-pressed') === 'true') return;
      const next = [...$('source').options].find((o) => gameFor(o) === button.value);
      $('source').value = next.value;
      switchSource();
    };
    $('source').onchange = () => switchSource();
    if (location.hash.startsWith('#runeform=')) {
      try {
        const recipe = JSON.parse(decodeURIComponent(location.hash.slice(10)));
        checkProject(recipe);
        if (recipe.models.some((m) => m.kind === 'player'))
          throw Error('Use a project file to open player appearances.');
        await restoreProject(recipe);
        if (model) return;
      } catch (e) {
        console.warn(e.message);
      }
    }
    switchSource();
  } catch (e) {
    show('status', 'Workspace unavailable');
    fail(e);
  }
}
// Take one immutable copy before the report dialog changes focus. Opening a
// report must not commit an animation, finish a brush or change undo history.
function captureProblem() {
  const stage = document.querySelector('.ikStage');
  const terrain = $('view').querySelector('canvas')?.terrainDraft?.();
  let frame;
  try {
    frame = stage ? stage.reportState?.() : view?.reportFrame();
  } catch {
    /* WebGL may be the failing component. */
  }
  const { canvas, pose, ...camera } = frame ?? {};
  const game = document.body.classList.contains('oldschool') ? 'OSRS' : 'RS3';
  const player = sources.some((m) => m.kind === 'player');
  const label = model
    ? model.kind === 'player'
      ? 'Player'
      : model.name + ' · ' + model.kind + ' ' + model.id
    : 'No model';
  const workspace = stage
    ? 'Pose Studio'
    : terrain
      ? 'Edit base'
      : stopCompare
        ? 'Compare'
        : !$('paintTools').hidden
          ? 'Paint'
          : !$('analysis').hidden
            ? 'Inspect'
            : planIndex != null
              ? 'Split'
              : 'Model';
  const values = settings();
  const privateScene = player || !!values.baseName || sources.some((m) => m.displayName);
  const { baseName, ...safeFields } = values;
  const diagnostics = {
    game,
    source: $('source').value,
    workspace,
    mode,
    preset,
    format,
    busy,
    ready,
    platform: __PAGES__ ? 'pages' : 'local',
    models: model
      ? sources.map(({ kind, id, variant }) => ({ kind, id: kind === 'player' ? 'avatar' : id, variant }))
      : [],
    fields: safeFields,
    view: camera,
    ui: {
      theme: document.documentElement.dataset.theme,
      scale: $('interfaceScale').value,
      lighting: $('lightPreset').value,
      wire: $('wire').classList.contains('on'),
      grid: $('grid').classList.contains('on'),
      mobile: mobile.active,
      panel: document.body.dataset.panel,
      dialog: document.querySelector('dialog[open]')?.id,
      overlay: $('overlay').value,
      section: $('section').value,
      splitIndex: planIndex,
      connector: currentPlan?.options[currentPlan.plan],
      exportPreview: previewingFile,
      separateFiles: $('separateFiles').checked,
      slicerProject: $('slicerProject').checked,
      splitPlane: planIndex != null ? $('plane').value : undefined,
      paintTool: $('tool').value,
      paintDiameter: $('diameter').value,
      terrainTool: terrain ? (terrain.moving ? 'move' : $('terrainMode').querySelector('.on')?.value) : undefined,
      radius: terrain ? $('hillRadius').value : undefined,
      height: terrain ? $('hillHeight').value : undefined,
    },
    pose: pose ?? poseState,
    playing: animating,
    mesh: currentMesh
      ? {
          size: currentMesh.size,
          triangles: currentMesh.faces.length / 3,
          open: currentMesh.open,
          edgeConflicts: currentMesh.bad,
          shells: currentMesh.shells,
          intersections: currentMesh.crossing,
          base: currentMesh.baseSize,
          contacts: currentMesh.contactCount,
        }
      : null,
  };
  let project = null;
  if (model && parts.length && brush) {
    try {
      const data = structuredClone(capture());
      if (pose) data.pose = structuredClone(pose);
      else if (animating && data.pose) data.pose.percent = Number($('percent').value);
      if (terrain) {
        data.baseOffset = terrain.offset.slice();
        data.hills = structuredClone(terrain.hills);
        data.freeform = structuredClone(terrain.freeform);
        data.contactPaint = terrain.marks.length ? { key: terrain.key, marks: terrain.marks } : null;
        data.fields.connectFeet = terrain.connect;
      }
      checkProject(data);
      project = data;
    } catch {
      diagnostics.invalidProject = true;
    }
  }
  return {
    diagnostics: structuredClone(diagnostics),
    project,
    canvas,
    privateScene,
    label: [game, label, workspace].join(' · '),
  };
}
problemReports(captureProblem);
boot();
if (__PAGES__) appUpdates($);
