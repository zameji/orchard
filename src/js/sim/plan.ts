import { clamp } from '../util.js';
import { Canopy, modelOf } from './model.js';
import { cloneState } from './state.js';
import type { Tree } from './tree.js';
import type { PracticeMode, TreeSpec } from './axes.js';
import type { Branch, CutPlan, Grade, Model, TreeState } from './types.js';

export const partNames = [
  'Light gain',
  'Structure / angles',
  'Canopy balance',
  'Flagged wood removed',
];

/** Plans non-mutating hypothetical cuts against one tree. */
export class CutPlanner {
  constructor(
    private readonly t: Tree,
    private readonly spec: TreeSpec,
  ) {}

  /** Non-mutating hypothetical cut: forked tree plus derived model. */
  plan(q: Branch, at: number): CutPlan {
    if (modelOf(q).spec !== this.spec) throw new Error('preview/spec mismatch');
    const f = this.t.forkCut(q, at);
    return {
      id: q.s.id,
      at,
      ids: f.ids,
      length: f.length,
      lost: f.lost,
      originals: f.originals,
      after: f.after,
      model: new Canopy(f.after, this.spec),
    };
  }
}

/** Grades candidate cuts into integer parts and a 0-100 score. */
export class Grader {
  constructor(
    private readonly t: TreeState,
    private readonly spec: TreeSpec,
    private readonly practice: PracticeMode,
  ) {}

  assess(q: Branch, c: CutPlan, m: Model): Grade {
    if (
      modelOf(q) !== m ||
      modelOf(q).spec !== this.spec ||
      c.id !== q.s.id ||
      modelOf(q).stamp !== JSON.stringify(cloneState(this.t)) ||
      !(c.model instanceof Canopy) ||
      c.model.spec !== this.spec ||
      c.model.stamp !== JSON.stringify(c.after) ||
      Math.abs(c.after.removed - this.t.removed - c.length) > 1e-8
    )
      throw new Error('grade against the same branch, tree and preview');
    const thin = c.at === 0,
      a = c.model,
      frac = a.removal;
    // Compare the same surviving sites, not the means of two different sets.
    let lg = 0,
      w = 0;
    for (const k of a.list) {
      const old = m.map.get(k.s.id)!;
      if (k.s.dead || !k.s.order) continue;
      lg += (k.light - old.light) * k.s.len;
      w += k.s.len;
    }
    lg /= Math.max(0.01, w);
    const light = Math.round(clamp(lg * 300, -12, 16));
    let structure = 0;
    if (thin && (q.narrow || q.rival)) structure += 8;
    if (thin && (q.cross || q.inward)) structure += 5;
    if (thin && q.s.role === 'sprout' && q.rival) structure += 3;
    if (q.s.role === 'leader' && this.spec.form.rec.protectLeader)
      structure -= this.spec.form.leaderCutPenalty;
    if (q.s.role === 'scaffold' && q.s.fork && !q.bad && !q.narrow)
      structure -= thin ? 9 : 3;
    if (!thin && !q.s.dead)
      structure -= 2 + this.spec.species.headingStructurePenalty;
    const concern = (k: Branch) => k.s.dead || k.cross || k.weak || k.narrow;
    const damaged =
      c.lost.reduce((v, s) => v + (concern(m.map.get(s.id)!) ? s.len : 0), 0) +
      (concern(q) && c.at ? q.s.len * (1 - c.at) : 0);
    const ds = Math.round(
      clamp(
        damaged /
          Math.max(
            0.02,
            c.lost.reduce((x, s) => x + s.len, 0) +
              (c.at ? q.s.len * (1 - c.at) : 0),
          ),
      ) * 15,
    );
    const fruitLoss = (m.fruitCount - a.fruitCount) / Math.max(1, m.fruitCount);
    const zoneLoss =
      Math.max(0, m.productive - a.productive) / Math.max(1, m.productive);
    let balance = Math.round(
      0 -
        42 * Math.max(0, fruitLoss) -
        22 * zoneLoss -
        (22 * c.length) / this.t.base -
        150 *
          Math.max(
            0,
            Math.max(0, frac - this.spec.species.budget) -
              Math.max(0, m.removal - this.spec.species.budget),
          ),
    );
    if (!thin && q.age === 1 && q.subFruit > 0)
      balance -= Math.round(
        this.spec.habit.youngHeadingPenalty *
          clamp((q.subFruit - (a.map.get(q.s.id)?.subFruit ?? 0)) / q.subFruit),
      );
    // Renovation is staged: keeping within this year's live-wood allowance
    // matters even when the eventual goal is a much smaller crown.
    if (
      this.practice === 'renovate' &&
      frac > this.spec.species.budget &&
      c.length > 0
    )
      balance -= 4;
    const pts = [light, structure, balance, ds],
      score = clamp(50 + pts.reduce((x, y) => x + y, 0), 0, 100);
    return { pts, score, delta: a.score - m.score, lg };
  }
}
