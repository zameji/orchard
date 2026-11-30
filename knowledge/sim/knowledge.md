# Sim — facts and patterns

## Applying the repair patch (2026-11-30)

- `patched.html` carries a three-block repair script for `src/js/sim`. The
  blocks share one `files` dict and `edit`/`section` helpers, so they must run
  in a **single** python process (concatenate in order). Running them as three
  separate `python3` calls loses state and fails; a partial `repair.py`
  left on disk only ever contained block 1.
- The JSON-script sources inside `original-sim.html` were byte-identical to
  `src/js/sim/*` at patch time, so decoded output could be copied straight
  back into the module directory (imports like `../util.js` keep resolving).

## Provenance contracts (post-patch)

- Every derived `Canopy` carries `stamp` (JSON of the cloned, checked state)
  plus its `spec`. `Tree.forkCut`/`advance` refuse a model whose stamp no
  longer matches the live tree; `Grader.assess` additionally requires the
  branch, tree and preview to come from that same canopy and spec. Grade a
  branch under another form only by deriving that form's canopy fresh.
- Replacing `spec` (form switch) or practice invalidates every held
  `Canopy`: the host must re-derive immediately (`Studio.afterSpecChange`),
  or `CutPlanner.plan` and `Tree.advance` refuse the next interaction with
  'preview/spec mismatch' / 'tree or specification changed'.
- `Tree.undo` is LIFO within one session and year: `#history` records each
  confirmed cut's key and is cleared by `advance`. `Tree.restore` validates
  through `checked()` and starts an empty history, so a persisted
  `UndoEntry[]` is rejected by design — the host drops it on load.
- The rooted stem (`p === 0`) refuses cuts (`RangeError`); the cut domain is
  `at === 0` (thinning) or `0 < at < 1` (shortening), never `1`.

## Budgets and determinism

- `sim/limits.ts` holds the teaching-model bounds: `MAX_EDGES = 20000`,
  `MAX_INCREMENT_M = 8`, `NO_EVENT = -10`. Growth budgets read these — never
  `caps.*.max`, which only bounds render quality. Verified: the same seed and
  spec produce identical edge JSON under `low` and `ultra`.
- Fruiting sites are laid out on `fullLen` (pre-cut increment) and clipped at
  the cut plane; `setLight` freezes the induction light at cut time; the
  annual set draw mixes the year into the seed
  (`noise(seed ^ imul(year, 16777619), edgeId, k)`).
- Sweet cherry `shootPlacement` is `firstAt 0.23`, not `tip`: short laterals
  bear near their base.

## Grader shape (post-patch)

- Parts are `[light, structure, balance, flagged-removed]`; base score 50.
- `leaderCutPenalty` (18 for the leader form) applies in **every** practice;
  renovation instead adds −4 to balance when the cut exceeds the species
  budget. `headingStructurePenalty` is 0.
- `partNames[3]` is "Flagged wood removed" — flagged means
  dead/crossing/weak/narrow, not disease.
