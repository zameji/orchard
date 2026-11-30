import { describe, expect, it } from 'vitest';
import { Canopy } from '../src/js/sim/model.js';
import { CutPlanner, Grader } from '../src/js/sim/plan.js';
import { withForm } from '../src/js/sim/spec.js';
import type { Edge } from '../src/js/sim/types.js';
import { plant, specs } from './helpers.js';

describe('CutPlanner', () => {
  it('never mutates the tree it plans against', () => {
    const { t } = plant(74129, specs.appleSpur, 5);
    const snapshot = JSON.stringify(t);
    const q = plant(74129, specs.appleSpur, 5).m.list[1];
    const planner = new CutPlanner(t, specs.appleSpur);
    planner.plan(q, 0);
    planner.plan(q, 0.5);
    expect(JSON.stringify(t)).toBe(snapshot);
  });

  it('removes exactly the subtree on a thinning cut', () => {
    const { t, m } = plant(74129, specs.appleSpur, 5);
    const q = m.list.find((x) => x.par && x.kids.length > 0)!;
    const subtree = new Set<number>();
    const stack = [q];
    while (stack.length) {
      const k = stack.pop()!;
      subtree.add(k.s.id);
      stack.push(...k.kids);
    }
    const plan = new CutPlanner(t, specs.appleSpur).plan(q, 0);
    expect(plan.ids).toEqual(subtree);
    expect(plan.lost.map((s) => s.id).sort()).toEqual([...subtree].sort());
    for (const s of plan.after.edges) expect(subtree.has(s.id)).toBe(false);
    expect(plan.after.removed).toBeGreaterThan(t.removed);
  });

  it('keeps lower children and retimes them on a heading cut', () => {
    const { t, m } = plant(74129, specs.appleSpur, 8);
    const q = m.list.find((x) => x.kids.some((k) => k.s.at < 0.5))!;
    const at = 0.5;
    const plan = new CutPlanner(t, specs.appleSpur).plan(q, at);
    const kept = plan.after.edges.find((s) => s.id === q.s.id)!;
    expect(kept.len).toBeCloseTo(q.s.len * at, 9);
    expect(kept.head).toBe(t.year);
    for (const k of q.kids) {
      const next = plan.after.edges.find((s) => s.id === k.s.id);
      if (k.s.at >= at) expect(next).toBeUndefined();
      else expect(next!.at).toBeCloseTo(k.s.at / at, 9);
    }
    expect(plan.lost.some((s) => s.id === q.s.id)).toBe(false);
  });

  it('supports exact undo through its recorded originals', () => {
    const { t, m } = plant(74129, specs.appleSpur, 5);
    const q = m.list.find((x) => x.par && x.kids.length > 0)!;
    const before = JSON.stringify(t.edges);
    const plan = new CutPlanner(t, specs.appleSpur).plan(q, 0);
    const map = new Map(plan.originals.map((s) => [s.id, s] as [number, Edge]));
    const restored = plan.after.edges
      .map((s) => map.get(s.id) || s)
      .concat(plan.lost)
      .sort((a, b) => a.id - b.id);
    expect(JSON.stringify(restored)).toBe(before);
  });
});

describe('Grader', () => {
  it('grades within fixed bounds', () => {
    const { t, m } = plant(74129, specs.appleSpur, 5);
    const q = m.list.find((x) => x.par && x.kids.length > 0)!;
    const plan = new CutPlanner(t, specs.appleSpur).plan(q, 0);
    const grade = new Grader(t, specs.appleSpur, 'normal').assess(q, plan, m);
    expect(grade.pts).toHaveLength(4);
    expect(grade.score).toBeGreaterThanOrEqual(0);
    expect(grade.score).toBeLessThanOrEqual(100);
    expect(grade.delta).toBe(plan.model.score - m.score);
    for (const p of grade.pts) expect(Number.isInteger(p)).toBe(true);
  });

  it('penalizes cutting the leader in a leader-trained system', () => {
    const { t, m } = plant(74129, specs.appleSpur, 5);
    const leader = m.list.find(
      (x) => x.par && x.s.role === 'leader' && x.kids.length,
    )!;
    const plan = new CutPlanner(t, specs.appleSpur).plan(leader, 0);
    const grade = new Grader(t, specs.appleSpur, 'normal').assess(
      leader,
      plan,
      m,
    );
    // The same branch graded against a vase canopy of the same tree:
    // assess() only grades a preview derived from its own spec.
    const vaseSpec = withForm(specs.appleSpur, 'vase');
    const mv = new Canopy(t, vaseSpec);
    const qv = mv.map.get(leader.s.id)!;
    const vasePlan = new CutPlanner(t, vaseSpec).plan(qv, 0);
    const vaseGrade = new Grader(t, vaseSpec, 'normal').assess(
      qv,
      vasePlan,
      mv,
    );
    expect(grade.pts[1]).toBe(vaseGrade.pts[1] - 18);
    expect(grade.pts[1]).toBe(-18);
  });

  it('stages renovation cost in balance, not structure', () => {
    const { t, m } = plant(74129, specs.appleSpur, 5);
    const leader = m.list.find(
      (x) => x.par && x.s.role === 'leader' && x.kids.length,
    )!;
    const plan = new CutPlanner(t, specs.appleSpur).plan(leader, 0);
    expect(plan.model.removal).toBeGreaterThan(specs.appleSpur.species.budget);
    const normal = new Grader(t, specs.appleSpur, 'normal').assess(
      leader,
      plan,
      m,
    );
    const renovate = new Grader(t, specs.appleSpur, 'renovate').assess(
      leader,
      plan,
      m,
    );
    // The leader-cut penalty stands in every practice; renovation adds its
    // over-budget staging cost on the balance part instead.
    expect(renovate.pts[1]).toBe(normal.pts[1]);
    expect(renovate.pts[2]).toBe(normal.pts[2] - 4);
  });
});
