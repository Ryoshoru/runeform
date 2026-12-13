// Exclusions refer only to this worker's final mesh. Never replay a
// numeric piece ID against an edited assembly or another pose.
export function pieceControls($, { view, request, clearInspection, refresh, mobile }) {
  const panel = $('pieces'),
    list = $('pieceList');
  let review, sourceFaces;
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
    review = sourceFaces = null;
    excluded = [];
  }
  function exports(format) {
    const count = review ? included() : 0;
    $('splitRow').hidden = count < 2 || count > 128 || format === 'glb' || !review?.measured;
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
      colors[i] = id === piece.id ? 0x46dfbd : id === 0 ? 0x697684 : 0xff9f42;
    }
    view().diagnostic(colors);
    view().mark(piece);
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
      (omitted ? ' · excluded' : '');
    $('omitPiece').textContent = omitted ? 'Include' : piece.id === 0 ? 'Exclude main' : 'Exclude';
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
        : 'Touching surfaces grouped. Main has the largest surface area. Gap estimates use the complete model, including excluded pieces.';
    $('pieceTitle').textContent =
      count === 1 ? 'No loose pieces' : 'Loose pieces · ' + included() + ' of ' + count + ' kept';
    $('reviewPieces').textContent = excluded.length ? 'Change selection' : 'Review loose pieces';
    if (count > 1) {
      const previous = list.value;
      list.replaceChildren(
        ...review.items.map(
          ({ id, count }) =>
            new Option(
              (id ? 'Piece ' + id : 'Main') +
                ' · ' +
                faceLabel(count) +
                (excluded.includes(id) ? ' · excluded' : ''),
              id,
            ),
        ),
      );
      list.value = previous || '1';
    }
  }
  function stop() {
    if (!panel.open) return;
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
      if (!$('analysis').open) view().diagnostic(null);
      refresh();
    }
  };
  $('reviewPieces').onclick = () => {
    mobile.open('print');
    panel.open = true;
    panel.scrollIntoView({ block: 'nearest' });
  };
  list.onchange = highlight;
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
    stop,
    highlighting,
    highlight,
    exports,
    get excluded() {
      return excluded.length;
    },
    receive(r) {
      if (r.review) {
        review = r.review;
        draw();
        panel.scrollIntoView({ block: 'nearest' });
      } else if (r.filtered) {
        sourceFaces = r.sourceFaces;
        excluded = r.excluded;
        draw();
      } else {
        panel.hidden = $('reviewPieces').hidden = r.shells <= 1;
        $('reviewPieces').textContent = 'Review loose pieces';
      }
    },
  };
}
