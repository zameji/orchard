import type { Edge, Role, TreeState } from './types.js';

import { MAX_EDGES, MAX_INCREMENT_M, NO_EVENT } from './limits.js';

const ROLES: readonly Role[] = ['leader', 'scaffold', 'side', 'sprout'];

export const isNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);
export const isInt = (v: unknown): v is number => Number.isSafeInteger(v);
export const isBool = (v: unknown): v is boolean => typeof v === 'boolean';

/**
 * Deep copy of a tree state: edge objects and direction tuples are detached,
 * field order matches the Tree class so `JSON.stringify` round-trips.
 */
export function cloneState(t: TreeState): TreeState {
  return {
    seed: t.seed,
    year: t.year,
    nextId: t.nextId,
    edges: t.edges.map((s) => ({ ...s, d: [s.d[0], s.d[1], s.d[2]] })),
    removed: t.removed,
    base: t.base,
    stress: t.stress,
  };
}

/**
 * Lift known legacy shapes before validation: the pre-patch constructor
 * left `base` at 1 metre for an uncut first-year whip, and pre-patch
 * mortality (no rooted-stem guard) could kill the last remaining edge.
 */
export function normalizeTreeState(t: TreeState): TreeState {
  let out = t;
  if (
    out?.year === 1 &&
    out.base === 1 &&
    out.removed === 0 &&
    Array.isArray(out.edges) &&
    out.edges.length === 1 &&
    out.edges[0]
  )
    out = { ...out, base: out.edges[0].len };
  // A dead root implies a single edge: mortality required a childless
  // branch, and a dead tree grows no children. Revive the stem and
  // re-anchor the base ledger — after the death-year rollover `base`
  // had collapsed to zero, which validation rejects outright.
  if (
    Array.isArray(out.edges) &&
    out.edges.length === 1 &&
    out.edges[0]?.dead === true
  ) {
    const e = out.edges[0];
    out = { ...out, edges: [{ ...e, dead: false }], base: out.removed + e.len };
  }
  return out;
}

export function edgeErrors(
  e: unknown,
  label: string,
  seen?: Set<number>,
): string[] {
  if (!e || typeof e !== 'object') return [`${label}: expected an edge`];
  const s = e as Partial<Edge>,
    errors: string[] = [];
  const bad = (key: string) => errors.push(`${label}.${key}: invalid`);
  if (!isInt(s.id) || s.id < 1 || seen?.has(s.id)) bad('id');
  if (!isInt(s.p) || s.p < 0 || (s.p && seen && !seen.has(s.p))) bad('p');
  if (!isNum(s.len) || s.len <= 0 || s.len > MAX_INCREMENT_M) bad('len');
  if (!isNum(s.at) || s.at <= 0 || s.at > 1) bad('at');
  if (
    !Array.isArray(s.d) ||
    s.d.length !== 3 ||
    ![s.d[0], s.d[1], s.d[2]].every(isNum) ||
    Math.abs(Math.hypot(...s.d) - 1) > 1e-5
  )
    bad('d');
  if (!ROLES.includes(s.role as Role)) bad('role');
  if (!isInt(s.order) || s.order < 0) bad('order');
  if (!isInt(s.born) || s.born < 1) bad('born');
  for (const k of ['head', 'release'] as const) {
    const v = s[k];
    if (!isInt(v) || (v !== NO_EVENT && v < (s.born ?? 1))) bad(k);
  }
  for (const k of ['fork', 'dead'] as const) if (!isBool(s[k])) bad(k);
  if (!isNum(s.load) || s.load < 0) bad('load');
  if (s.loadKg !== undefined && (!isNum(s.loadKg) || s.loadKg < 0))
    bad('loadKg');
  if (s.spent !== undefined && !isBool(s.spent)) bad('spent');
  if (
    s.setLight !== undefined &&
    (!isNum(s.setLight) || s.setLight < 0 || s.setLight > 1)
  )
    bad('setLight');
  if (
    s.fullLen !== undefined &&
    (!isNum(s.fullLen) ||
      s.fullLen < (s.len ?? 0) ||
      s.fullLen > MAX_INCREMENT_M)
  )
    bad('fullLen');
  if (!errors.length) seen?.add(s.id!);
  return errors;
}

export function treeErrors(t: unknown): string[] {
  if (!t || typeof t !== 'object') return ['expected a tree object'];
  const s = t as Partial<TreeState>,
    err: string[] = [];
  if (!isInt(s.seed) || s.seed < 0 || s.seed > 0xffffffff)
    err.push('invalid uint32 seed');
  if (!isInt(s.year) || s.year < 1) err.push('invalid year');
  if (!isInt(s.nextId) || s.nextId < 1) err.push('invalid nextId');
  if (!isNum(s.stress) || s.stress < 0 || s.stress > 1)
    err.push('invalid stress');
  if (!isNum(s.base) || s.base <= 0) err.push('base must be positive');
  if (!isNum(s.removed) || s.removed < 0) err.push('invalid removal');
  if (!Array.isArray(s.edges) || !s.edges.length || s.edges.length > MAX_EDGES)
    return [...err, 'expected one nonempty bounded tree'];

  let prev = 0,
    live = 0;
  const seen = new Set<number>(),
    parents = new Map<number, Edge>();
  for (let i = 0; i < s.edges.length; i++) {
    const e = s.edges[i],
      label = `edges[${i}]`;
    const local = edgeErrors(e, label, seen);
    if (local.length) {
      err.push(...local);
      continue;
    }
    if (e.id <= prev) err.push(`${label}: ids must increase`);
    prev = e.id;
    if (e.born > s.year! || e.head > s.year! || e.release > s.year!)
      err.push(`${label}: event in the future`);
    if (!i) {
      if (e.p || e.fork || e.order || e.dead || e.role !== 'leader')
        err.push(`${label}: expected live rooted stem`);
    } else {
      const par = parents.get(e.p);
      if (
        !par ||
        par.born >= e.born ||
        (par.dead && !e.dead) ||
        e.order !== par.order + Number(e.fork) ||
        (!e.fork && (e.role !== par.role || e.at !== 1))
      )
        err.push(`${label}: inconsistent parent, date, order or extension`);
    }
    parents.set(e.id, e);
    if (!e.dead) live += e.len;
  }
  if (s.nextId! <= prev) err.push('nextId must exceed every id');
  if (Math.abs(s.base! - s.removed! - live) > 1e-7 * Math.max(1, s.base!))
    err.push('base != remaining live length + seasonal live removal');
  return err;
}

export function checked(t: TreeState): TreeState {
  const errors = treeErrors(t);
  if (errors.length) throw new Error(errors.slice(0, 5).join('; '));
  return t;
}
