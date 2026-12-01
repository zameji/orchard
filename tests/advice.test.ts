import { describe, expect, it } from 'vitest';
import { Advisor } from '../src/js/app/advice.js';
import { plant, specs } from './helpers.js';

describe('Advisor', () => {
  it('refuses the rooted stem', () => {
    const { t, m } = plant(74129, specs.appleSpur, 5);
    expect(
      new Advisor(specs.appleSpur, 'normal', 5).recommend(m.list[0], m, t),
    ).toBeNull();
  });

  it('calls dead wood first with its union advice', () => {
    const { t, m } = plant(74129, specs.appleSpur, 5);
    const dead = m.list.find(
      (x) => x.par && x.s.role !== 'leader' && x.subLive / m.live <= 0.19,
    )!;
    dead.s.dead = true;
    const rec = new Advisor(specs.appleSpur, 'normal', 5).recommend(dead, m, t);
    expect(rec).not.toBeNull();
    expect(rec!.reason).toBe('Remove dead wood back at its union.');
  });

  it('stays silent past the annual removal budget', () => {
    const { t, m } = plant(74129, specs.appleSpur, 5);
    t.removed = t.base;
    const advisor = new Advisor(specs.appleSpur, 'normal', 5);
    const any = m.list.map((q) => advisor.recommend(q, m, t)).filter(Boolean);
    expect(any).toHaveLength(0);
  });

  it('avoids unrelated picks in guide text for vase habit', () => {
    const text = new Advisor(specs.appleTip, 'normal', 5).guide(5);
    expect(text).toContain('sunny bowl');
    expect(text).toContain(specs.appleTip.food);
  });

  it('narrates renovation stages', () => {
    const text = new Advisor(specs.appleSpur, 'renovate', 5).guide(7);
    expect(text).toContain('Renovation 3/3');
    const first = new Advisor(specs.appleSpur, 'renovate', 5).guide(5);
    expect(first).toContain('Renovation 1/3');
    expect(first).toContain('flagged wood');
    expect(first).not.toContain('3Ds');
    expect(new Advisor(specs.appleSpur, 'renovate', 5).guide(20)).toContain(
      'Renovation 3/3',
    );
  });

  it('pins its whole-tree recommendations for a leader form', () => {
    const { t, m } = plant(74129, specs.appleSpur, 5);
    const advisor = new Advisor(specs.appleSpur, 'normal', 5);
    const recs = m.list
      .map((q) => advisor.recommend(q, m, t))
      .filter((r) => r !== null)
      .map((r) => [r!.q.s.id, r!.weight, r!.reason]);
    expect(recs).toEqual([
      [15, 4.497795724431907, 'Thin the low, downward-growing limb.'],
      [26, 13.919764404714284, 'These intersecting shoot paths risk rubbing.'],
      [31, 4.550691996752989, 'Thin the low, downward-growing limb.'],
      [
        45,
        2.9390631939366045,
        'Thin crowded upper wood to keep the crown tapered.',
      ],
      [49, 4.565111256893756, 'Thin the low, downward-growing limb.'],
      [51, 6.962649340925566, 'These intersecting shoot paths risk rubbing.'],
      [
        52,
        3.7691854028605687,
        'A narrow V union competes with wider scaffold attachments.',
      ],
      [57, 7.564257255785812, 'Thin the low, downward-growing limb.'],
    ]);
  });

  it('pins its whole-tree recommendations for a vase form', () => {
    const { t, m } = plant(74129, specs.appleTip, 5);
    const advisor = new Advisor(specs.appleTip, 'normal', 5);
    const recs = m.list
      .map((q) => advisor.recommend(q, m, t))
      .filter((r) => r !== null)
      .map((r) => [r!.q.s.id, r!.weight, r!.reason]);
    expect(recs).toEqual([
      [13, 4.484783900732568, 'Thin the low, downward-growing limb.'],
      [14, 3.7131712220032984, 'Thin the low, downward-growing limb.'],
      [
        15,
        2.91038198566645,
        'A narrow V union competes with wider scaffold attachments.',
      ],
      [23, 4.553807463747519, 'Thin the low, downward-growing limb.'],
      [28, 4.455323107901448, 'Thin the low, downward-growing limb.'],
      [30, 4.517083762083664, 'Thin the low, downward-growing limb.'],
      [31, 3.7519033801246753, 'Thin the low, downward-growing limb.'],
      [38, 4.552503561988259, 'Thin the low, downward-growing limb.'],
      [41, 4.562518948718785, 'Thin the low, downward-growing limb.'],
      [44, 4.5556549006356075, 'Thin the low, downward-growing limb.'],
      [
        49,
        3.7530062913234423,
        'A narrow V union competes with wider scaffold attachments.',
      ],
      [
        50,
        3.7550971213637747,
        'A narrow V union competes with wider scaffold attachments.',
      ],
      [
        52,
        9.942295820838888,
        'Open the central bowl to light for lower fruiting shoots.',
      ],
      [54, 4.569279325310497, 'Thin the low, downward-growing limb.'],
    ]);
  });
});

describe('Advisor.related', () => {
  it('detects ancestor relations in both directions', () => {
    const { m } = plant(74129, specs.appleSpur, 5);
    const root = m.list[0];
    const grandkid = m.list.find((x) => x.par?.par)!;
    expect(grandkid).toBeTruthy();
    expect(Advisor.related(root, grandkid)).toBe(true);
    expect(Advisor.related(grandkid, root)).toBe(true);
    const unrelated = m.list.find(
      (x) => x.par && !Advisor.related(x, grandkid),
    )!;
    expect(Advisor.related(grandkid, unrelated)).toBe(false);
  });
});
