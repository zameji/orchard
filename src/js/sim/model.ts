import { DEG, TAU, V, clamp } from '../util.js';
import { exposures, seasonSuns } from './light.js';
import { checked, cloneState } from './state.js';
import { noise } from './random.js';
import type { Habit, TreeSpec } from './axes.js';
import type { Branch, Model, TreeState } from './types.js';

/** Year-one shoot potential from the habit's shape rules. */
function yearOneShoot(h: Habit, terminal: boolean, len: number) {
  const s = h.shootOne;
  switch (s.kind) {
    case 'always':
      return s.v;
    case 'short':
      return len < s.limit ? s.short : s.long;
    case 'terminal':
      return terminal ? s.terminal : s.lateral;
  }
}

function potential(q: Branch, spec: TreeSpec) {
  const a = q.age,
    h = spec.habit,
    side = q.s.order > 0;
  if (q.s.dead || !side) return { sp: 0, shoot: 0 };
  const good = a >= 2 && a <= h.spurGoodMaxAge,
    old = a >= 2;
  const sp = old
    ? h.spurIntensity * (good ? 1 : Math.max(0.1, 0.56 - (a - 5) * 0.09))
    : 0;
  let shoot = 0;
  if (a === 1) {
    // Classify the original shoot, not a new "terminal" made by cutting.
    const terminal =
      !q.kids.some((k) => !k.s.fork && k.s.at === 1) && !q.s.spent;
    shoot = yearOneShoot(h, terminal, q.s.fullLen ?? q.s.len);
  }
  return { sp, shoot };
}

/** Fruit-borne stations along a shoot: fixed or scaled by length. */
function shootStations(h: Habit, len: number) {
  const s = h.shootStations;
  return s.kind === 'perLength'
    ? Math.max(s.min, Math.round(len * s.perM))
    : s.n;
}

/** Where the habit places its shoot-borne stations. */
function shootAt(h: Habit, k: number, stations: number) {
  const p = h.shootPlacement;
  if (p.kind === 'spread') return p.base + (p.span * (k + 0.5)) / stations;
  return p.kind === 'firstAt' && k === 0 ? p.at : 1;
}

function crop(q: Branch, t: TreeState, spec: TreeSpec) {
  q.buds = [];
  q.fruits = [];
  q.diameter = 0;
  const f = potential(q, spec);
  q.potential = 0;
  if (!f.sp && !f.shoot) return;
  const h = spec.habit,
    spRec = spec.species;
  const ripe = t.year >= spRec.bearingYear;
  const full = q.s.fullLen ?? q.s.len,
    retained = q.s.len / full;
  const stations = f.sp
    ? Math.max(2, Math.min(7, Math.round(full * h.spurStationsPerM)))
    : shootStations(h, full);
  for (let k = 0; k < stations; k++) {
    // Stable physical site; independent annual fruit-set draw.
    const r = (j: number) => noise(t.seed, q.s.id, 100 + k * 19 + j);
    const raw = f.sp
      ? 0.14 + (0.73 * (k + 0.27 + 0.42 * r(0))) / stations
      : shootAt(h, k, stations);
    if (raw > retained || (q.s.head >= 0 && raw >= retained)) continue;
    if (
      !f.sp &&
      raw === 1 &&
      (q.s.spent ||
        q.s.head >= 0 ||
        q.kids.some((c) => !c.s.fork && c.s.at === 1))
    )
      continue;
    const at = raw / retained,
      az = TAU * r(1);
    const ex = clamp((q.s.setLight ?? q.light) + (r(2) - 0.5) * 0.12);
    q.potential += (f.sp || f.shoot) / stations;
    if (f.sp && r(3) < Math.min(1, f.sp + 0.13))
      q.buds.push({ at, az, len: 0.025 + 0.035 * r(4) });
    const limit =
      Math.max(f.sp, f.shoot) *
      clamp((ex - 0.17) / 0.64) *
      (0.97 - t.stress * 0.64);
    if (
      !ripe ||
      ex < 0.24 ||
      noise(t.seed ^ Math.imul(t.year, 16777619), q.s.id, k) >= limit
    )
      continue;
    const clusters = spRec.fruitClusters;
    const count = clusters
      ? clusters.base + Math.floor(r(6) * clusters.span)
      : f.sp &&
          h.doubleFruitThreshold !== undefined &&
          r(6) > h.doubleFruitThreshold
        ? 2
        : 1;
    for (let j = 0; j < count; j++) {
      const diameter =
        (h.fruitDiameter ?? spRec.fruitDiameter) *
        (0.7 + 0.31 * ex + 0.09 * r(7) - 0.027 * (count - 1));
      q.fruits.push({
        at,
        az: az + (j - (count - 1) / 2) * 0.93,
        d: diameter,
        ex,
        shade: r(8),
        spur: !!f.sp,
      });
      q.diameter += diameter;
    }
  }
}

/** Squared closest distance, finite segments; handles parallel directions. */
export function distance2(q: Branch, j: Branch) {
  const w = q.a.clone().sub(j.a),
    dot = q.dir.dot(j.dir);
  const u = q.dir.dot(w),
    v = j.dir.dot(w),
    den = 1 - dot * dot;
  let t = den > 1e-10 ? clamp((dot * v - u) / den, 0, q.s.len) : 0;
  const s = clamp(v + dot * t, 0, j.s.len);
  t = clamp(dot * s - u, 0, q.s.len);
  return w.addScaledVector(q.dir, t).addScaledVector(j.dir, -s).lengthSq();
}

function findCrossings(list: Branch[]) {
  // Padded boxes go into every 1 m cell they span: overlapping boxes always
  // share a cell, so the query loop below sees exactly the pairs an O(n²)
  // scan would, without the full-scan cost at MAX_EDGES.
  const CELL = 1;
  const lo = (v: number) => Math.floor(v / CELL);
  const hash = (x: number, y: number, z: number) =>
    (Math.imul(x, 73856093) ^
      Math.imul(y, 19349663) ^
      Math.imul(z, 83492791)) >>>
    0;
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
  const buckets = new Map<number, number[]>();
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    for (let x = lo(b.x); x <= lo(b.X); x++)
      for (let y = lo(b.y); y <= lo(b.Y); y++)
        for (let z = lo(b.z); z <= lo(b.Z); z++) {
          const key = hash(x, y, z),
            hit = buckets.get(key);
          if (hit) hit.push(i);
          else buckets.set(key, [i]);
        }
  }
  // Stamps keep each pair to one test when its cells are visited again.
  const stamp = new Int32Array(boxes.length);
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i],
      q = a.q;
    for (let x = lo(a.x); x <= lo(a.X); x++)
      for (let y = lo(a.y); y <= lo(a.Y); y++)
        for (let z = lo(a.z); z <= lo(a.Z); z++) {
          const hit = buckets.get(hash(x, y, z));
          if (!hit) continue;
          for (const k of hit) {
            if (k <= i || stamp[k] === i + 1) continue;
            stamp[k] = i + 1;
            const b = boxes[k],
              j = b.q;
            // Hash collisions land non-overlapping boxes here; recheck all
            // three axes before the exclusions and the contact test.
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
            // Don't diagnose the shared base of two buds as a crossing.
            if (q.par === j.par && q.a.distanceToSquared(j.a) < gap * gap)
              continue;
            if (distance2(q, j) < gap * gap) q.cross = j.cross = true;
          }
        }
  }
}

const owner = new WeakMap<Branch, Canopy>();
export function modelOf(q: Branch) {
  const m = owner.get(q);
  if (!m) throw new Error('select a branch from a derived canopy');
  return m;
}

/**
 * Derived model M for one tree state. Pure derivation: construction never
 * mutates the tree. Recompute after any state change.
 */
export class Canopy implements Model {
  list: Branch[];
  map: Map<number, Branch>;
  height: number;
  spread: number;
  fruitCount: number;
  diam: number;
  kg: number;
  avg: number;
  live: number;
  health: number;
  score: number;
  struct: number;
  productive: number;
  removal: number;

  readonly stamp: string;
  readonly spec: TreeSpec;
  constructor(t: TreeState, spec: TreeSpec) {
    t = cloneState(checked(t));
    this.stamp = JSON.stringify(t);
    this.spec = spec;
    const list: Branch[] = [],
      map = new Map<number, Branch>();
    for (const s of t.edges) {
      const par = map.get(s.p);
      const q: Branch = {
        s,
        par,
        i: list.length,
        kids: [],
        age: t.year - s.born,
        rest: V(...s.d),
        pipe: 0,
        burden:
          s.loadKg ??
          ((s.load * Math.PI) / 6) *
            (spec.habit.fruitDiameter ?? spec.species.fruitDiameter) ** 3 *
            spec.species.fruitDensity,
        cross: false,
        r: 0,
        a: V(),
        dir: V(),
        b: V(),
        mid: V(),
        angle: 0,
        inward: false,
        narrow: false,
        rival: false,
        light: 0,
        buds: [],
        fruits: [],
        diameter: 0,
        potential: 0,
        weak: false,
        down: false,
        bad: false,
        subLive: 0,
        subFruit: 0,
        subCount: 0,
      };
      owner.set(q, this);
      list.push(q);
      map.set(s.id, q);
      if (par) par.kids.push(q);
    }
    for (let i = list.length - 1; i >= 0; i--) {
      const q = list[i],
        base =
          (0.0042 + 0.004 * q.s.len + 0.0012 * Math.min(9, q.age)) *
          spec.cultivar.caliper;
      q.pipe += base * base;
      q.r = Math.sqrt(q.pipe);
      if (q.par) {
        q.par.pipe += q.pipe * 0.91;
        q.par.burden += q.burden * 0.83;
      }
    }
    let height = 0,
      spread = 0;
    let xmin = 0,
      xmax = 0,
      zmin = 0,
      zmax = 0;
    for (const q of list) {
      q.a = q.par ? q.par.a.clone().lerp(q.par.b, q.s.at) : V();
      q.dir = q.rest.clone();
      if (q.par)
        q.dir.addScaledVector(V().subVectors(q.par.dir, q.par.rest), 0.57);
      const arm = Math.sqrt(Math.max(0.015, 1 - q.rest.y * q.rest.y));
      const force =
        (0.04 + 0.135 * Math.log1p(q.burden / 0.18)) *
        spec.cultivar.sag *
        arm *
        clamp(0.019 / q.r, 0.14, 1.6) *
        clamp(q.s.len / 0.45, 0.25, 1.7);
      q.dir.y -= Math.min(0.83, force);
      q.dir.normalize();
      q.b = q.a.clone().addScaledVector(q.dir, q.s.len);
      q.mid = q.a.clone().lerp(q.b, 0.56);
      height = Math.max(height, q.b.y);
      xmin = Math.min(xmin, q.b.x);
      xmax = Math.max(xmax, q.b.x);
      zmin = Math.min(zmin, q.b.z);
      zmax = Math.max(zmax, q.b.z);
      q.angle = q.par
        ? Math.acos(clamp(q.rest.dot(q.par.rest), -1, 1)) / DEG
        : 0;
      const rad = Math.hypot(q.mid.x, q.mid.z);
      q.inward =
        rad > 0.24 && q.dir.x * q.mid.x + q.dir.z * q.mid.z < -0.19 * rad;
      q.narrow = q.s.fork && q.angle < 30;
    }
    spread = Math.max(xmax - xmin, zmax - zmin);
    for (const q of list) {
      const rad = Math.hypot(q.mid.x, q.mid.z);
      q.rival =
        !q.s.dead &&
        !(spec.form.openCenter && q.s.role === 'scaffold') &&
        q.s.order > 0 &&
        q.dir.y > 0.92 &&
        q.s.len > 0.29 &&
        rad < 0.38 * height;
    }
    const lights = seasonSuns.map((s) => exposures(list, s));
    findCrossings(list);
    let fruitCount = 0,
      diam = 0,
      kg = 0,
      lightSum = 0,
      live = 0,
      lightWeight = 0,
      defect = 0,
      productive = 0,
      goodZones = 0,
      zones = 0,
      structureWeight = 0;
    for (const q of list) {
      q.light = (lights[0][q.i] + 1.3 * lights[1][q.i] + lights[2][q.i]) / 3.3;
      crop(q, t, spec);
      fruitCount += q.fruits.length;
      diam += q.diameter;
      for (const f of q.fruits)
        kg += (Math.PI / 6) * f.d ** 3 * spec.species.fruitDensity;
      q.weak = !q.s.dead && !q.kids.length && q.age >= 2 && q.light < 0.4;
      q.down = q.dir.y < -0.17;
      q.bad = q.s.dead || q.weak || q.down || q.cross || q.inward;
      const w = q.s.len * (q.s.order ? 1 : 0.42);
      structureWeight += w;
      if (!q.s.dead) {
        lightWeight += w;
        lightSum += w * q.light;
      }
      live += q.s.dead ? 0 : q.s.len;
      const flaws =
        (q.bad ? 0.87 : 0) + (q.narrow ? 0.48 : 0) + (q.rival ? 0.5 : 0);
      defect += w * Math.min(1.5, flaws);
      if (q.potential) {
        zones += q.potential;
        goodZones += q.potential * q.light;
        productive += q.potential * clamp((q.light - 0.2) / 0.58);
      }
      q.subLive = q.s.dead ? 0 : q.s.len;
      q.subFruit = q.fruits.length;
      q.subCount = 1;
    }
    for (let i = list.length - 1; i > 0; i--) {
      const q = list[i];
      q.par!.subLive += q.subLive;
      q.par!.subFruit += q.subFruit;
      q.par!.subCount += q.subCount;
    }
    const avg = lightSum / Math.max(0.01, lightWeight),
      health = zones ? goodZones / zones : avg;
    const removal = t.removed / Math.max(0.01, t.base),
      struct = clamp(1 - (2 * defect) / Math.max(0.01, structureWeight));
    const cropIndex =
      t.year < spec.species.bearingYear
        ? 0.7
        : clamp(productive / Math.max(1, live * 1.1));
    const score = Math.round(
      clamp(
        17 +
          31 * avg +
          23 * struct +
          18 * health +
          10 * cropIndex -
          115 * Math.max(0, removal - spec.species.budget),
        0,
        100,
      ),
    );
    this.list = list;
    this.map = map;
    this.height = height;
    this.spread = spread;
    this.fruitCount = fruitCount;
    this.diam = fruitCount ? (1000 * diam) / fruitCount : 0;
    this.kg = kg;
    this.avg = avg;
    this.live = live;
    this.health = health;
    this.score = score;
    this.struct = struct;
    this.productive = productive;
    this.removal = removal;
  }
}
