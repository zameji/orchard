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

## Sun slider and exposure (post-patch)

- `sunDir` is a pure trig curve with no elevation floor: its y component
  (`0.94 sin a`) is exactly 0 at 06:00 and 18:00, and `exposures` returns
  all zeros once `s.y <= 1e-8`. The slider ends reading 0% direct light is
  deliberate — the patch's review table calls light reported below the
  horizon a defect and asks to "handle overhead/night explicitly"; main
  floored elevation at 0.075 instead, so its dawn/dusk never went dark.
- Per-edge `q.light` never sees the slider hour: `Canopy` averages
  `seasonSuns` (08:30 / 12:00 / 15:30), all well above the horizon, so
  the 0.075 floor in the model holds at every slider position.
