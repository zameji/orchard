import { describe, expect, it } from 'vitest';
import { exposures, sunDir } from '../src/js/sim/light.js';
import { Canopy, distance2 } from '../src/js/sim/model.js';
import { Tree } from '../src/js/sim/tree.js';
import { plant, specs } from './helpers.js';
import type { Branch } from '../src/js/sim/types.js';

/**
 * Full O(n²) reference for the crossing rules: padded box overlap, the
 * parent/close-base exclusions, then the segment-gap contact test. The
 * spatial broad phase in Canopy must flag exactly these edges.
 */
function bruteCross(list: Branch[]): Set<number> {
  const boxes = list.map((q) => {
    const r = q.r + 0.008;
    return {
      q,
      x: Math.min(q.a.x, q.b.x) - r,
      X: Math.max(q.a.x, q.b.x) + r,
      y: Math.min(q.a.y, q.b.y) - r,
      Y: Math.max(q.a.y, q.b.y) + r,
      z: Math.min(q.a.z, q.b.z) - r,
      Z: Math.max(q.a.z, q.b.z) + r,
    };
  });
  const flagged = new Set<number>();
  for (let i = 0; i < boxes.length; i++)
    for (let k = i + 1; k < boxes.length; k++) {
      const a = boxes[i],
        b = boxes[k],
        q = a.q,
        j = b.q;
      if (
        a.X < b.x ||
        b.X < a.x ||
        a.Y < b.y ||
        b.Y < a.y ||
        a.Z < b.z ||
        b.Z < a.z ||
        q.par === j ||
        j.par === q
      )
        continue;
      const gap = 0.016 + q.r + j.r;
      if (q.par === j.par && q.a.distanceToSquared(j.a) < gap * gap) continue;
      if (distance2(q, j) < gap * gap) {
        flagged.add(q.s.id);
        flagged.add(j.s.id);
      }
    }
  return flagged;
}

describe('Canopy', () => {
  it('does not mutate the tree state', () => {
    const { t } = plant(74129, specs.appleSpur, 5);
    const snapshot = JSON.stringify(t);
    void new Canopy(t, specs.appleSpur);
    void new Canopy(t, specs.appleSpur);
    expect(JSON.stringify(t)).toBe(snapshot);
  });

  it('is deterministic and order-independent to read', () => {
    const { t } = plant(74129, specs.appleSpur, 5);
    const a = new Canopy(t, specs.appleSpur),
      b = new Canopy(t, specs.appleSpur);
    expect(a.score).toBe(b.score);
    expect(a.fruitCount).toBe(b.fruitCount);
    expect(a.list.map((q) => q.light)).toEqual(b.list.map((q) => q.light));
    expect(a.list.map((q) => q.r)).toEqual(b.list.map((q) => q.r));
  });

  it('computes parent-child geometry consistently', () => {
    const { m } = plant(74129, specs.appleSpur, 5);
    for (const q of m.list) {
      expect(q.r).toBeGreaterThan(0);
      if (q.par)
        expect(q.a.distanceTo(q.par.b)).toBeLessThan(q.par.s.len + 1e-9);
      expect(q.b.distanceTo(q.a)).toBeCloseTo(q.s.len, 6);
      expect(q.subCount).toBeGreaterThanOrEqual(1);
      if (q.par) expect(q.par.subCount).toBeGreaterThan(q.subCount);
    }
  });

  it('scores stay within 0..100 and light within bounds', () => {
    const { m } = plant(74129, specs.appleSpur, 5);
    expect(m.score).toBeGreaterThanOrEqual(0);
    expect(m.score).toBeLessThanOrEqual(100);
    for (const q of m.list) {
      expect(q.light).toBeGreaterThanOrEqual(0.075);
      expect(q.light).toBeLessThanOrEqual(1);
    }
    expect(m.avg).toBeGreaterThan(0);
    expect(m.health).toBeGreaterThan(0);
    expect(m.removal).toBe(0);
  });
});

describe('year-one terminal classification', () => {
  // Tart cherry splits the one-year shoot curve: terminal 0.93, lateral
  // 0.36, two stations at 0.62 and 1.0 along the original increment.
  const spec = specs.cherryTart;

  function head(t: Tree, q: Branch, at: number) {
    return new Canopy(t.forkCut(q, at).after, spec).map.get(q.s.id)!;
  }

  function ageOne(m: Canopy, extended: boolean) {
    return m.list.find(
      (b) =>
        b.age === 1 &&
        b.s.p !== 0 &&
        !b.s.dead &&
        b.s.order > 0 &&
        b.kids.some((k) => !k.s.fork && k.s.at === 1) === extended,
    );
  }

  it('does not let a heading cut promote an extended shoot to terminal', () => {
    const { t, m } = plant(74129, spec, 4);
    const q = ageOne(m, true);
    expect(q).toBeDefined();
    // Lateral curve: the tip station already belongs to the extension.
    expect(q!.potential).toBeCloseTo(0.18, 9);
    // Heading removes the extension; the shoot stays what it was — lateral.
    expect(head(t, q!, 0.7).potential).toBeCloseTo(0.18, 9);
  });

  it('keeps heading an unextended shoot on the terminal curve', () => {
    const { t, m } = plant(74129, spec, 4);
    const q = ageOne(m, false);
    expect(q).toBeDefined();
    expect(q!.potential).toBeCloseTo(0.93, 9);
    // The cut clips the tip station but does not rewrite the classification.
    expect(head(t, q!, 0.7).potential).toBeCloseTo(0.465, 9);
  });

  it('classifies a heading cut the same before and after a save round-trip', () => {
    const { t, m } = plant(74129, spec, 4);
    const q = ageOne(m, false);
    expect(q).toBeDefined();
    const f = t.forkCut(q!, 0.7);
    const live = new Canopy(f.after, spec).map.get(q!.s.id)!;
    const reloaded = new Canopy(Tree.restore(f.after), spec).map.get(q!.s.id)!;
    expect(reloaded.potential).toBe(live.potential);
  });
});

describe('crossing detection', () => {
  it('flags exactly the edges a full pairwise scan would', () => {
    for (const spec of [specs.appleSpur, specs.appleMixed]) {
      const { m } = plant(74129, spec, 8);
      const expected = bruteCross(m.list);
      expect(expected.size).toBeGreaterThan(0);
      const actual = new Set(m.list.filter((b) => b.cross).map((b) => b.s.id));
      expect(actual).toEqual(expected);
    }
  });
});

describe('exposures', () => {
  it('returns bounded, deterministic values', () => {
    const { t, m } = plant(74129, specs.appleSpur, 5);
    const s = sunDir(12);
    const a = exposures(m.list, s),
      b = exposures(m.list, s);
    expect(Array.from(a)).toEqual(Array.from(b));
    for (const x of a) {
      expect(x).toBeGreaterThanOrEqual(0.075);
      expect(x).toBeLessThanOrEqual(1);
    }
    expect(a).toHaveLength(t.edges.length);
  });

  it('brightens the sunward side of the canopy', () => {
    const { m } = plant(74129, specs.appleSpur, 8);
    const s = sunDir(12);
    const lit = exposures(m.list, s);
    let sunward = 0,
      shaded = 0;
    for (const q of m.list) {
      if (q.mid.dot(s) > 0.35) sunward += lit[q.i];
      else if (q.mid.dot(s) < -0.35) shaded += lit[q.i];
    }
    expect(sunward).toBeGreaterThan(shaded);
  });
});
