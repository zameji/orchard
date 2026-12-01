# Persistence — facts and patterns

## Tree state round-trips

- `TreeState` is the serialization unit: seed, year, nextId, edges, removed,
  base, stress. The edge list encodes the whole cut history — seed and year
  cannot reconstruct a pruned tree — so persist it whole, not a recipe.
- Growth is a pure function of `TreeState` plus spec (per-year mulberry32
  streams, `noise(seed, edgeId, channel)`). Restore the state and the tree
  grows identically; nothing else needs storing.
- `Canopy` is not serializable (circular `par` refs) and never should be:
  derived state is rebuilt from the snapshot on load.

## Undo log semantics

- `UndoEntry.originals` are kept-but-modified edges — their ids stay in the
  live tree. `UndoEntry.lost` are removed-subtree edges — absent from it.
- Cross-validation therefore needs a `gone` set: lost ids must be absent from
  the tree and pairwise disjoint across entries; originals must not reference
  an id an _earlier_ entry lost (they may reference ids a _later_ cut removed).
- Since the 2026-11 sim repair patch, `Tree.restore` starts an empty undo
  history and `Tree.undo` rejects entries it did not record (LIFO, one
  session and year). `Studio.restore` therefore adopts the persisted
  `undoLog` as `[]` — the log is still validated at decode and written on
  save, but it never crosses a reload.

## Decode boundary

- Validate once, at decode (`treeErrors`/`edgeErrors`/`sessionErrors`); past
  that line the data is trusted. Corrupt input warns and falls back to a
  fresh start — an untrusted session is worse than none.
- Known legacy shapes are lifted _before_ validation (`normalizeTreeState`):
  a year-1 whip saved with `base 1` gets `base = edges[0].len`. The lift
  must run at the decode boundary — a validator that rejects the old shape
  makes a migration inside `Tree.restore` unreachable.
- Pre-patch mortality had no rooted-stem guard, so a legacy save can carry
  a dead stem: dying required a childless branch, so a dead root is always
  the single remaining edge (dead trees grow no children). The lift revives
  it and sets `base = removed + edge.len` — the only value validation
  accepts, equal to the recorded base except after the death-year rollover
  collapsed it to 0.
- `Tree.restore` infers `spent` only from a living tip child, because main
  never recorded the field. A save whose tip continuation was _removed_
  (thinned or headed) is not reconstructable: `release` is set by cutting
  any child, so "tip gone" and "apical never extended + lateral cut"
  collapse to the same state. Accepted divergence — such a shoot may
  classify terminal after reload where a post-patch live session carries
  `spent`; fresh saves round-trip exactly.
- Registry lookups keyed by decoded ids must use `Object.hasOwn`:
  `forms['constructor']` and `caps['__proto__']` are truthy prototype values.
- In `edgeErrors`, the edge's id must join `seen` only _after_ its `p` check,
  or a self-parent (`p` = own id) passes as a forward reference.
- Edge ids must stay sorted-by-id; `Tree.undo` re-sorts when restoring lost
  edges, so the validator should enforce what the mutator guarantees.

## Browser storage

- One implicit slot, semver envelope (`{ version, session }`): same major
  reads forward with unknown fields ignored; anything else warns and starts
  fresh. No migration code until a schema change earns it.
- Trailing debounce (300 ms) collapses bursts (slider drags) into one write;
  a `pagehide` flush covers the close-mid-drag case.
- `localStorage` failures (quota, private mode) must never break the app:
  every read/write is try/catch, save failures warn and continue.
- Two tabs share the slot with last-writer-wins semantics.

## Testing this layer

- Vitest `toContain` on a string array is exact-element, not substring — join
  error arrays into one string before asserting.
- Compare growth continuation via derived aggregates (`score`, `live`,
  `fruitCount`), not `JSON.stringify` of the model.
