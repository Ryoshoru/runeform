import { editBridge } from './bridgeEditor.js';

// Exclusions refer only to this worker's final mesh. Never replay a
// numeric piece ID against an edited assembly or another pose.
export function pieceControls($, { view, request, clearInspection, refresh, mobile, groupName }) {
  const panel = $('pieces'),
    list = $('pieceList');
  let review, sourceFaces, full, printing;
  let attached = [], bridges = [], profile, editor;
  const external = () =>
    review.items.filter((p) => p.id !== p.body && !p.internal && !excluded.includes(p.body)).map((p) => p.id);
  let excluded = [];
  const selected = () => Number(list.value);
  const included = () => review.items.length - excluded.length;
  const highlighting = () => panel.open && review?.items.length > 1;
  function reset() {
    panel.open = false;
    list.replaceChildren();
    panel.hidden = true;
    $('pieceControls').hidden = $('splitRow').hidden = $('reviewPieces').hidden = true;
    $('separateFiles').checked = false;
    $('pieceNote').textContent = '';
    $('pieceTitle').textContent = 'Review loose pieces';
    review = sourceFaces = full = null;
    attached = [];
    bridges = [];
    editor = null;
    printing = false;
    excluded = [];
  }
  function exports(format) {
    const count = review ? included() - attached.length : 0;
    $('splitRow').hidden = count < 2 || count > 128 || ['glb', 'obj'].includes(format) || !review?.measured;
    $('splitHint').textContent = 'Separate files · ' + count + ' pieces (ZIP)';
    return !$('splitRow').hidden && $('separateFiles').checked;
  }
  const faceLabel = (n) => n.toLocaleString('en-US') + (n === 1 ? ' face' : ' faces');
  function highlight() {
    if (!highlighting()) return;
    const piece = review.items[selected()];
    if (!piece) return;
    const omitted = excluded.includes(piece.id);
    const colors = new Uint32Array(sourceFaces?.length ?? review.labels.length);
    for (let i = 0; i < colors.length; i++) {
      const id = review.labels[sourceFaces?.[i] ?? i];
      colors[i] = id === piece.id ? 0x46dfbd : id === review.items[id].body ? 0x697684 : 0xff9f42;
    }
    view().diagnostic(colors);
    view().mark(piece, omitted ? full : null, review.labels);
    const joined = attached.includes(piece.id);
    const valid = printing && full && review.measured;
    $('supportActions').hidden = !valid || !external().length;
    $('attachPiece').hidden = !external().includes(piece.id);
    $('placeBridge').hidden = $('attachPiece').hidden;
    $('placeBridge').textContent = joined ? 'Edit bridge' : 'Place bridge';
    $('attachPiece').textContent = joined ? 'Remove bridge' : 'Attach to body';
    $('attachAll').hidden = external().length <= 1 || attached.length === external().length;
    $('supportActions').hidden ||= $('attachAll').hidden && $('attachPiece').hidden;
    const dims = piece.max.map((x, i) => (x - piece.min[i]).toFixed(2)).join(' × ');
    const gap =
      piece.gap == null
        ? ''
        : ' · nearest gap ' + (piece.gap < 0.001 ? '<0.001' : piece.gap.toFixed(3)) + ' mm';
    $('pieceInfo').textContent =
      dims +
      ' mm · ' +
      faceLabel(piece.count) +
      gap +
      (piece.min[2] <= 0.001 ? ' · on bed' : '') +
      (piece.internal ? ' · inside body' : '') +
      (joined ? ' · attached' : omitted ? ' · excluded' : '');
    $('omitPiece').textContent = omitted ? 'Include' : piece.id === piece.body ? 'Exclude body' : 'Exclude';
    $('omitPiece').disabled = !omitted && included() === 1;
    $('onlyPiece').disabled = !omitted && included() === 1;
    $('allPieces').disabled = !excluded.length;
  }
  function draw() {
    const count = review.items.length;
    $('pieceControls').hidden = count === 1;
    $('pieceNote').textContent = !review.measured
      ? 'Large mesh. Showing vertex connectivity only. Parts may overlap.'
      : count === 1
        ? 'All shells touch or intersect. No separate pieces found.'
        : printing && full
          ? 'Check each separate figure and detail. Include restores a piece. Attach adds a permanent bridge to the main body.'
          : 'Touching surfaces grouped. Main has the largest surface area. Gaps use the complete model.';
    $('pieceTitle').textContent =
      count === 1
        ? 'No loose pieces'
        : 'Loose pieces · ' +
          (excluded.length
            ? excluded.length + ' excluded'
            : attached.length
              ? attached.length + ' attached'
              : 'all kept');
    $('reviewPieces').textContent = excluded.length ? 'Change selection' : 'Review loose pieces';
    if (review.grouped) {
      const loose = review.items.filter((p) => p.body !== p.id).length;
      $('pieceTitle').textContent =
        'Assembly · ' +
        (count - loose) +
        (count - loose === 1 ? ' body' : ' bodies') +
        (loose ? ' · ' + loose + ' loose' : '') +
        (excluded.length ? ' · ' + excluded.length + ' excluded' : '');
      $('reviewPieces').textContent = 'Review assembly';
      if (review.measured)
        $('pieceNote').textContent =
          'Each model has its own body. Touching models stay together. Gaps and bridges use the matching model.';
    }
    if (count > 1) {
      const previous = list.value;
      const options = review.items.slice();
      if (review.grouped)
        options.sort(
          (a, b) =>
            (a.groups[0] ?? Infinity) - (b.groups[0] ?? Infinity) ||
            Number(a.body !== a.id) - Number(b.body !== b.id),
        );
      list.replaceChildren(
        ...options.map(({ id, count, internal, groups, body, shared }) => {
          const name = groups?.map(groupName).join(' + ') || 'Generated surface';
          const label = review.grouped
            ? name +
              (shared ? (groups.length ? ' · Joined' : '') : id === body ? ' · Body' : ' · Detail ' + id)
            : id
              ? 'Piece ' + id
              : 'Main';
          return new Option(
            label +
              ' · ' +
              faceLabel(count) +
              (internal ? ' · inside' : '') +
              (attached.includes(id) ? ' · attached' : excluded.includes(id) ? ' · excluded' : ''),
            id,
          );
        }),
      );
      list.value = previous || String(external()[0] ?? (review.grouped ? options[0].id : 1));
    }
  }
  function stop() {
    if (editor || !panel.open) return;
    panel.open = false;
    view().mark(null);
    view().diagnostic(null);
  }
  panel.ontoggle = () => {
    if (panel.hidden) return;
    if (panel.open) {
      clearInspection();
      if (!review) request({ review: true });
      else refresh();
      panel.scrollIntoView({ block: 'nearest' });
    } else {
      view().mark(null);
      if ($('analysis').hidden) view().diagnostic(null);
      refresh();
    }
  };
  $('reviewPieces').onclick = () => {
    mobile.open('print');
    panel.open = true;
    panel.scrollIntoView({ block: 'nearest' });
  };
  list.onchange = highlight;
  $('placeBridge').onclick = () => {
    const id = selected();
    try {
      editor = editBridge({
        mesh: full,
        review,
        id,
        profile,
        bridges,
        view: view(),
        onClose() {
          editor = null;
          mobile.open('print');
          requestAnimationFrame(() => $('placeBridge').focus({ preventScroll: true }));
        },
        apply(overrides) {
          request({
            excluded: excluded.filter((i) => i !== id),
            attached: attached.includes(id) ? attached : [...attached, id],
            bridges: overrides,
          });
        },
      });
    } catch (error) {
      $('pieceInfo').textContent = error.message;
    }
  };
  $('attachPiece').onclick = () => {
    const id = selected();
    request({
      excluded: excluded.filter((i) => i !== id),
      attached: attached.includes(id) ? attached.filter((i) => i !== id) : [...attached, id],
    });
  };
  $('attachAll').onclick = () =>
    request({ excluded: excluded.filter((i) => !external().includes(i)), attached: external() });
  $('omitPiece').onclick = () => {
    const id = selected();
    request({ excluded: excluded.includes(id) ? excluded.filter((i) => i !== id) : [...excluded, id] });
  };
  $('onlyPiece').onclick = () =>
    request({ excluded: review.items.map((p) => p.id).filter((i) => i !== selected()) });
  $('allPieces').onclick = () => request({ excluded: [] });
  let down;
  $('view').addEventListener('pointerdown', (e) => {
    down = highlighting() && e.isPrimary ? [e.clientX, e.clientY] : null;
  });
  $('view').addEventListener('pointerup', (e) => {
    if (
      !down ||
      $('pieceList').disabled ||
      !highlighting() ||
      Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5
    )
      return;
    const hit = view().pick(e.clientX, e.clientY);
    if (!hit) return;
    list.value = review.labels[view().sourceFace(hit.faceIndex)];
    highlight();
  });
  return {
    reset,
    rename() {
      if (review?.grouped) draw();
    },
    stop,
    highlighting,
    highlight,
    exports,
    get selection() {
      const manual = bridges.filter((b) => b.manual);
      return review ? { excluded, attached, ...(manual.length ? { bridges: manual } : {}) } : null;
    },
    bridgeError(error) {
      return editor?.finish(error);
    },
    get multiple() {
      return !!review && included() - attached.length > 1;
    },
    get attached() {
      return attached.length;
    },
    get excluded() {
      return excluded.length;
    },
    receive(r) {
      if (r.filtered || r.pieceReview) {
        bridges = r.bridges ?? [];
        editor?.finish();
        editor = null;
      }
      if (r.pieceReview) {
        profile = r.bridgeProfile;
        printing = r.printPreset;
        full = r.sourceMesh;
        attached = r.attached ?? [];
        review = r.pieceReview;
        excluded = r.excluded;
        sourceFaces = r.sourceFaces;
        panel.hidden = $('reviewPieces').hidden = review.items.length <= 1;
        draw();
      } else if (r.review) {
        review = r.review;
        draw();
        panel.scrollIntoView({ block: 'nearest' });
      } else if (r.filtered) {
        sourceFaces = r.sourceFaces;
        excluded = r.excluded;
        attached = r.attached;
        draw();
      } else {
        panel.hidden = $('reviewPieces').hidden = r.shells <= 1;
        $('reviewPieces').textContent = 'Review loose pieces';
      }
    },
  };
}
