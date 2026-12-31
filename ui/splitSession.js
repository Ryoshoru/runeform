import { bounds } from './geometry.js';
import { extendSplit, planSplit, previewSplit } from './split.js';
import { toleranceTest } from './connectors.js';

// Commit a change to the preview only after every geometric check succeeds.
// A rejected recut leaves the previous alternatives and export intact.
export class SplitSession {
  analysis = new WeakMap();
  history = [];
  plans = [];
  index = 0;
  get current() {
    return this.plans[this.index];
  }
  async request(mesh, colors, profile, parts, { plan, action, options, piece, together }) {
    if (action === 'test') {
      const { type, diameter, depth, clearance, extra } = this.current;
      const bytes = await toleranceTest(this.current);
      return {
        bytes,
        filename:
          ['Runeform', type, diameter + 'x' + depth + 'mm', clearance + '-side', extra + '-end'].join('-') +
          '.stl',
      };
    }
    let history = this.history,
      plans = this.plans;
    if (action === 'undo') {
      if (!history.length) throw Error('No previous cut.');
      ({ plans, index: plan } = history.at(-1));
      history = history.slice(0, -1);
    } else if (options) {
      if (action === 'start') history = [];
      if (action === 'again') {
        if (this.current.pair.length >= 8) throw Error('Up to eight pieces per assembly.');
        history = history.concat({ plans, index: this.index, piece });
      }
      const last = history.at(-1),
        parent = last?.plans[last.index],
        i = last?.piece;
      const target = parent ? parent.pair[i] : mesh;
      if (!target) throw Error('Choose a piece to split.');
      const cuts = await planSplit(target, colors, profile, parts, options, parent?.guards[i], this.analysis);
      plans = cuts.map((cut) => ({ ...(parent ? extendSplit(parent, i, cut) : cut), options }));
      plan = 0;
    }
    const selected = plans[plan];
    if (!selected) throw Error('Find a split first.');
    const preview = previewSplit(selected, together);
    this.plans = plans;
    this.index = plan;
    this.history = history;
    return {
      preview,
      plan,
      together,
      recipe: selected.options,
      sizes: selected.pair.map((m) => bounds(m.verts).size),
      options: plans.map(
        ({ axis, t, diameter, depth, type, clearance, extra, seam, area, nearSeam, dowels }) => ({
          axis,
          t,
          diameter,
          depth,
          type,
          clearance,
          extra,
          seam,
          area,
          nearSeam,
          dowels: dowels.length,
        }),
      ),
    };
  }
}
