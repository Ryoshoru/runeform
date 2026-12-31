import { refinePrint, textureSources } from './printDetail.js';
import { meshKey } from './strokes.js';
import { SplitSession } from './splitSession.js';
import { exportSplit } from './split.js';
import { attachPieces } from './joints.js';
import { bakeEmblems } from './emblems.js';
import { makeMasks } from './cutouts.js';
import { findPieces, selectPieces, keptColors, splitFiles } from './pieces.js';
import { reinforce, fixCrossings } from './analysis.js';
import { prepareWallWorkers } from './wallPool.js';
import { hollow } from './resin.js';
import { diagnose, deviation, tips } from './diagnostics.js';
import { crosses, crossings } from './intersections.js';
import { repair, mendSurface } from './repair.js';
import { subdivide } from './smooth.js';
import { raisedContacts, solePoints } from './contacts.js';
import { addBase } from './base.js';
import { withoutMarkers, arrange, expandFaces, inspect, bounds, threeMF, stl } from './geometry.js';
import { printPalette, paintSlots } from './palette.js';

let prepared, sourceParts;
const recent = new Map();
// Worker-owned finished buffers are immutable. Base, detail, hollowing
// and piece edits replace at least one of the two arrays.
const measurements = new WeakMap();
let result, separation, active, review, excluded, attached, profile, plans, partBounds, original;
function palette({ limit, threshold, protectedColors }) {
  separation = limit ? printPalette(result, limit, threshold, protectedColors) : null;
  return separation;
}
self.onmessage = async ({ data }) => {
  try {
    if (data.editTerrain) {
      if (!prepared?.base) throw Error('Choose a display base first.');
      const { recipe: stored, detected, layout, key, marks, translation } = prepared.base;
      // The editor replays its own draft strokes on the plain height field.
      const recipe = { ...stored, hills: [], offset: data.offset ?? stored.offset };
      const { verts, faces, colors } = prepared.result;
      const placing = data.editTerrain === 'position';
      const surface = await addBase(prepared.result, recipe, [], layout, placing ? 'position' : true);
      const connected =
        !placing && detected.length
          ? await addBase(prepared.result, recipe, detected, layout, true)
          : surface;
      if (data.reply) {
        data.reply.postMessage({ surface, connected });
        return;
      }
      self.postMessage({
        editor: { surface, connected, figure: { verts, faces, colors }, translation, key, marks },
      });
      return;
    }
    if (data.distances) {
      self.postMessage({
        removed: deviation(data.original, data.current),
        added: deviation(data.current, data.original),
      });
      return;
    }
    if (data.poseScan) {
      const verts = new Float32Array(data.original.flat());
      const faces = Uint32Array.from({ length: verts.length / 3 }, (_, i) => i);
      const old = crossings({ verts, faces });
      const next = crossings({ verts: data.positions, faces }, false, { verts, pairs: old.pairs });
      if (!old.complete || !next.complete) self.postMessage({ hits: null });
      else {
        const before = new Set(old.pairs.map((pair) => pair.join(',')));
        const hits = new Set(next.pairs.filter((pair) => !before.has(pair.join(','))).flat());
        self.postMessage({ hits: [...hits] });
      }
      return;
    }
    if (data.plan != null) {
      plans ??= new SplitSession();
      const reply = await plans.request(active, result.colors, profile, partBounds, data);
      self.postMessage(reply);
      return;
    }
    if (data.review) {
      review ??= findPieces(result);
      self.postMessage({ review });
      return;
    }
    if (data.excluded) {
      const supports = (data.attached ?? attached).filter(
        (i) => !data.excluded.includes(i) && !data.excluded.includes(review.items[i]?.body ?? 0),
      );
      const manual = (data.bridges ?? active.bridges ?? []).filter(
        (b) => b.manual && supports.includes(b.id),
      );
      const next = supports.length
        ? await attachPieces(result, review, data.excluded, supports, profile, manual)
        : selectPieces(result, review, data.excluded);
      attached = supports;
      if (next !== result && 'crossing' in result) next.crossing = crosses(next);
      active = next;
      plans = null;
      excluded = data.excluded;
      self.postMessage({ ...active, filtered: true, excluded, attached, size: bounds(active.verts).size });
      return;
    }
    if (data.compare) {
      self.postMessage({ comparison: original });
      return;
    }
    if (data.scan) {
      const measured = measurements.get(active.verts);
      const report = measured?.faces === active.faces && measured.target === data.target ? measured : null;
      self.postMessage({
        diagnostic:
          data.scan === 'tips'
            ? tips(active, data.target)
            : data.scan === 'original'
              ? { reference: original, mode: 'original' }
              : data.scan === 'deviation'
                ? deviation(active, original)
                : await diagnose(active, data.scan, data.target, report),
      });
      return;
    }
    if (data.format) {
      const colors =
        data.painted ??
        (data.mode === 'mono'
          ? new Uint32Array(result.colors.length).fill(data.monoColor ?? 0xe6e1d8)
          : data.mode === 'full'
            ? result.colors
            : paintSlots(separation.slots, data.palette));
      const bytes =
        data.planExport != null
          ? exportSplit(plans.current, colors, data.format)
          : data.split && attached.length
            ? splitFiles(active, findPieces(active), [], keptColors(colors, active.sourceFaces), data.format)
            : data.split
              ? splitFiles(result, review, excluded, colors, data.format)
              : data.format === '3mf'
                ? threeMF(
                    { ...active, colors: keptColors(colors, active.sourceFaces) },
                    data.project,
                    data.texture,
                  )
                : stl(active);
      self.postMessage({ bytes, split: data.split }, [bytes.buffer || bytes]);
      return;
    }
    if (data.recolor) {
      self.postMessage({ recolor: true, ...palette(data) });
      return;
    }
    const { length, preset } = data;
    const solid = preset === 'solid' || preset === 'sla';
    plans = null;
    let changes = [],
      cutFaces = 0,
      contactCount = null,
      cleanup;
    // Visibility and geometry settings share an immutable assembly. Retain
    // at most two small results, e.g. the plain and 4x versions for comparison.
    if (!data.visibility && !data.reuseBase) sourceParts = data.parts;
    if (data.visibility) data.parts = sourceParts.map((p, i) => ({ ...p, visible: data.visibility[i] }));
    // A detail-only edit can reuse an unrefined surface. The complete
    // output cache also distinguishes textures, hollowing and base settings.
    const recipe =
      data.parts &&
      JSON.stringify([
        preset,
        length,
        data.levels,
        data.smoothMethod,
        data.hideMarkers,
        data.bakeEmblems,
        data.wall,
        data.cutouts,
        data.fix,
        data.reinforce,
        data.target,
        data.nozzle,
        data.parts.map((p) => [p.visible, p.override]),
      ]);
    const mask = recipe && JSON.stringify([recipe, data.detail, data.hollow, data.base]);
    if (!data.visibility) recent.clear();
    const cached = recent.get(mask);
    if (cached) {
      recent.delete(mask);
      recent.set(mask, cached);
      ({
        prepared,
        result,
        original,
        partBounds,
        review,
        active,
        profile,
        cleanup,
        contactCount,
        changes,
        cutFaces,
        excluded,
      } = cached);
      attached = [];
    } else {
      // A worker belongs to a single assembly and preparation recipe.
      // Keep the unlifted mesh and reference
      // separate from the active result, filtered pieces and split plans.
      if (data.reuseBase) {
        if (!prepared || !solid) throw Error('Missing prepared figure. Reapply the print preset.');
        ({ result, original, partBounds, cutFaces } = prepared);
        changes = prepared.changes.slice();
      } else if (data.reuseDetail && recipe && prepared?.surface?.recipe === recipe) {
        const { surface, rest, keepPieces } = prepared;
        ({ original, partBounds, cutFaces } = prepared);
        result = surface.result;
        changes = surface.changes.slice();
        // Drop the previous refined mesh and any contacts keyed to it.
        prepared = { surface, rest, keepPieces, original, partBounds, cutFaces };
      } else {
        prepared = null;
        const parts = data.hideMarkers ? data.parts.map(withoutMarkers) : data.parts;

        let assemblyBounds;
        const xyz = arrange(parts, length, (_, box) => (assemblyBounds = box));
        const visible = parts.filter((p) => p.visible);

        const input = new Uint32Array(xyz.length / 9);
        let offset = 0;

        partBounds = [];
        for (const part of visible) {
          const { colors, override } = part;
          if (override != null) input.fill(override, offset, offset + colors.length);
          else input.set(colors, offset);
          if (colors.length && solid)
            partBounds.push(bounds(xyz.subarray(offset * 9, (offset + colors.length) * 9)));
          offset += colors.length;
        }
        // Hold on to the actual posed source, before Clean, smoothing or print repair.
        const overridden = visible.some((p) => p.override != null);
        original = inspect(xyz, false, input);
        original.assemblyBounds = assemblyBounds;
        if (overridden) {
          let start = 0;
          for (const part of visible) {
            original.colors.set(part.colors, start);
            start += part.colors.length;
          }
        }
        const baked = data.bakeEmblems && bakeEmblems(data.parts, xyz, input, data.hideMarkers);
        const actors = solid && visible.some((p) => p.slot);
        const multi = new Set(visible.map((p) => p.group)).size > 1;
        const track = solid && (data.detail || data.trackDetail);
        const kept = multi || actors || (preset === 'clean' && !baked) || data.cutouts || track ? [] : null;
        result =
          baked || preset !== 'raw'
            ? inspect(baked?.xyz ?? xyz, preset !== 'raw', baked?.colors ?? input, kept)
            : overridden
              ? { ...original, colors: input }
              : original;
        if (preset === 'clean') {
          const patch = mendSurface(result, kept);
          result = patch.mesh;
          cleanup = {
            removed: result.removed,
            flipped: patch.flipped,
            filled: patch.filled,
            open: original.open,
            before: original.bad,
            after: result.bad,
          };
        }
        // Keep references in the print coordinate frame. Every smoothing pass
        // and the final wall repair can re-centre, ground and scale the figure.
        // Only transform coordinates, never change the reference topology.
        const followFit = (transform) => {
          original = { ...original, verts: original.verts.map(transform) };
          for (const part of partBounds) {
            part.min = part.min.map(transform);
            part.max = part.max.map(transform);
            part.size = part.max.map((x, i) => x - part.min[i]);
          }
        };
        const beforeSmoothing = result;
        const children = data.smoothMethod === 'taubin' ? 1 : 4 ** (data.levels || 0);
        if (data.levels) result = subdivide(result, data.levels, length, data.smoothMethod, followFit);

        // Intersections in game assets often mean overlapping clothing, teeth or
        // skin. The local solver moves vertices and belongs to opt-in print repair.
        if (cleanup) result.crossing = crosses(result);
        // Map each surviving triangle back to its assembly group, independent
        // of visibility, subdivision, duplicate removal and reversed winding.
        if (multi) {
          const groups = new Int32Array(input.length);
          let cursor = 0;
          for (const p of visible) {
            groups.fill(p.group, cursor, cursor + p.colors.length);
            cursor += p.colors.length;
          }
          result.owners = Int32Array.from(result.colors, (_, i) => {
            const parent = kept[Math.floor(i / children)];
            const face = parent < 0 ? ~parent : parent;
            return groups[baked ? baked.parents[face] : face] ?? -1;
          });
        }
        if (baked) changes.push('Cape emblem traced from texture');
        if (solid) {
          const masks = data.cutouts
            ? makeMasks(data.parts, xyz, input, data.hideMarkers, data.wall, !!baked, {
                kept,
                parents: baked?.parents,
                levels: data.smoothMethod === 'taubin' ? 0 : data.levels,
                smoothed: result,
              })
            : [];
          // A player beside a boss can be only a few mm high. Keep the
          // origin of each face through marker filtering, baking and subdivision.
          let player;
          if (actors) {
            const slots = new Uint32Array(input.length);
            let cursor = 0;
            for (const [index, p] of visible.entries()) {
              if (p.slot) slots.fill(index + 1, cursor, cursor + p.colors.length);
              cursor += p.colors.length;
            }
            player = {
              mesh: beforeSmoothing,
              children,
              part(face) {
                const parent = kept[Math.floor(face / children)];
                return slots[baked ? baked.parents[parent] : parent];
              },
            };
          }
          const reference = result,
            parents = track || multi ? [] : null;
          if (data.reinforce) prepareWallWorkers(result.faces.length / 3, !data.levels);
          result = await repair(
            result,
            length,
            data.wall,
            masks,
            (transform) => {
              followFit(transform);
              if (track) reference.verts = reference.verts.map(transform);
            },
            parents,
            player,
          );
          if (result.pairedSheets) changes.push('Joined equipment seams · ' + result.pairedSheets);
          if (result.limitedSheets)
            changes.push('Protected ' + result.limitedSheets + ' fine player surfaces · check thin walls');
          cutFaces = result.cutFaces ?? 0;
          if (data.cutouts)
            changes.push(
              result.cutFaces
                ? 'Texture cuts added ' + result.cutFaces + ' faces'
                : 'No printable texture cutouts found',
            );
          const workspace = {};
          let checked;
          if (data.fix) {
            const { mesh, check, before } = fixCrossings(result, undefined, workspace);
            result = mesh;
            checked = check;
            changes.push(
              check.complete
                ? 'Crossing pairs · ' + before + ' → ' + check.pairs.length
                : 'Repair skipped · incomplete crossing check',
            );
          }
          if (data.reinforce) {
            const { mesh, moved, report, translated } = await reinforce(
              result,
              data.target,
              checked,
              workspace,
            );
            // Re-grounding rounds positions to float32 after the last scan.
            if (!translated) {
              const { values, thin, thinArea, unknown, target } = report;
              measurements.set(mesh.verts, { faces: mesh.faces, values, thin, thinArea, unknown, target });
            }
            result = mesh;
            changes.push(
              moved ? 'Reinforced ' + moved + ' vertices' : 'No suitable local reinforcement found',
            );
          }
          if (data.fix || data.reinforce) {
            const xyz = expandFaces(result.verts, result.faces);
            const verified = inspect(xyz, false, result.colors);
            if (verified.bad || verified.open || verified.shells !== result.shells)
              throw Error('Local edits changed connectivity. Disable reinforcement or repair.');
          }

          delete result.motionLimits;
          if (multi) result.owners = Int32Array.from(parents, (f) => reference.owners[f] ?? -1);
          const restParts = data.parts.map(({ rest, ...part }) => (rest ? { ...part, xyz: rest } : part));
          const rest = data.parts.some((p) => p.rest)
            ? arrange(data.hideMarkers ? restParts.map(withoutMarkers) : restParts, length)
            : xyz;
          prepared = {
            keepPieces: actors || multi,
            surface: track
              ? {
                  recipe,
                  result,
                  changes: changes.slice(),
                  reference,
                  kept,
                  parents,
                  bakedParents: baked?.parents,
                }
              : null,
            original,
            partBounds,
            cutFaces,
            rest,
          };
        }
      }
      if (solid && !data.reuseBase) {
        if (prepared.surface) {
          const { reference, kept, parents, bakedParents } = prepared.surface;
          // Bound retained face maps independently of the refinement budget.
          if (reference.colors.length + result.colors.length + kept.length > 250000) prepared.surface = null;
          if (data.detail) {
            const textures = textureSources(
              data.parts,
              data.hideMarkers,
              kept,
              bakedParents,
              data.smoothMethod === 'taubin' ? 0 : data.levels,
            );
            const before = result.colors.length;
            result = refinePrint(result, reference, textures, parents, data.detail, data.cutouts);
            changes.push(
              'Texture detail · ' +
                (result.colors.length - before).toLocaleString('en-US') +
                ' extra triangles' +
                (result.limited ? ' · refinement limit reached' : ''),
            );
          }
        }
        prepared.result = result;
        prepared.changes = changes.slice();
      }
      if (solid) {
        result = { ...result };
        if (data.base) {
          partBounds = [];
          const recipe = data.base;
          const key = (prepared.key ??= meshKey(result));
          const marks = recipe.paint?.key === key ? recipe.paint.marks : [];
          if (recipe.paint && !marks.length) changes.push('Figure changed · contact paint reset');
          const soles = (prepared.soles ??= solePoints(prepared.rest, original));
          // A veto must not pull the rim (or existing brush strokes) back
          // towards the grounded foot. Reserve room for the original stance
          // even when a rise is disabled. A new painted target can widen it.
          const { embed } = recipe;
          const { wall } = data;
          if (!prepared.stance || prepared.stance.embed !== embed || prepared.stance.wall !== wall) {
            const rises = raisedContacts(prepared.rest, original, result, embed, wall);
            prepared.stance = { embed, wall, rises };
          }
          const automatic = prepared.stance.rises;
          const detected = marks.length
            ? raisedContacts(prepared.rest, original, result, embed, wall, marks)
            : automatic;
          const contacts = recipe.connect ? detected : [];
          const targets = marks.length ? automatic.concat(detected.filter((c) => c.manual)) : automatic;
          const layout = [...soles, ...targets.map(({ x, y, core }) => ({ x, y, radius: core }))];
          prepared.base = { recipe, detected, layout, key, marks };
          result = await addBase(result, recipe, contacts, layout);
          prepared.base.translation = result.translation;
          result.contactKey = key;
          if (data.base.connect) contactCount = contacts.length;
          original = { ...original, verts: original.verts.map((x, i) => x + result.translation[i % 3]) };
        }
        if (preset === 'sla' && data.hollow) result = await hollow(result, data.hollow);
        result.crossing = crosses(result);
      }
      active = result;
      excluded = [];
      review = null;
      attached = [];
      profile = solid ? { sla: preset === 'sla', wall: data.wall, nozzle: data.nozzle } : null;
      if (solid && result.shells > 1) {
        if (result.shells <= 128 && result.faces.length <= 900000) {
          review = findPieces(result, true);
          if (!prepared.keepPieces) excluded = review.items.slice(1).map((p) => p.id);
          else if (review.items.some((p) => p.id !== p.body))
            changes.push('Separate figures and equipment kept · review loose pieces');
          active = selectPieces(result, review, excluded);
          if (active !== result) active.crossing = crosses(active);
        } else changes.push('Large mesh · loose pieces kept for review');
      }
      if (
        mask &&
        !data.restore &&
        !data.base?.paint &&
        result.faces.length <= 240000 &&
        original.faces.length <= 240000
      ) {
        if (recent.size >= 2) recent.delete(recent.keys().next().value);
        recent.set(mask, {
          prepared,
          result,
          original,
          partBounds,
          review,
          active,
          profile,
          cleanup,
          contactCount,
          changes,
          cutFaces,
          excluded,
        });
      }
    }
    if (data.restore) {
      if (data.restore.key === meshKey(result)) {
        review ??= findPieces(result, solid);
        excluded = data.restore.excluded;
        attached = data.restore.attached.filter((i) => {
          const item = review.items[i];
          return item && i !== item.body && !excluded.includes(item.body) && !item.shared;
        });
        active = attached.length
          ? await attachPieces(result, review, excluded, attached, profile, data.restore.bridges)
          : selectPieces(result, review, excluded);
        if (solid && active !== result) active.crossing = crosses(active);
      } else changes.push('Geometry changed · review paint and loose pieces');
    }
    self.postMessage({
      ...result,
      ...active,
      poseBounds: bounds(original.verts),
      assemblyBounds: original.assemblyBounds,
      compareSource: data.withReference ? original : null,
      pieceReview: review,
      excluded,
      attached,
      printPreset: solid,
      bridgeProfile: profile,
      limitedSheets: solid ? prepared.result.limitedSheets : 0,
      contactCount,
      cleanup,
      cutFaces,
      sourceMesh: (solid && review?.items.length > 1) || active !== result ? result : null,
      changes,
      size: bounds(active.verts).size,
      ...palette(data),
    });
  } catch (e) {
    (data.reply ?? self).postMessage({ error: e.message });
  }
};
