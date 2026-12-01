# Sim — rules (confirmed, apply by default)

- Read size limits from `sim/limits.ts` (`MAX_EDGES`, `MAX_INCREMENT_M`);
  never from `caps` — quality tiers bound display only, and growth must be
  identical across tiers.
- Never plan, grade or advance against a canopy derived from a different
  tree, revision or spec; derive a fresh `Canopy` after any state or form
  change and let the stamp checks catch violations.
- On session restore, start a new undo session: drop the persisted
  `UndoEntry[]` rather than offering an undo that will throw.
- Cut through `CutPlanner.plan` + `Grader.assess` only; the rooted stem and
  the `at` domain are enforced in `Tree.forkCut`, not in UI code.
- Behavior changes move characterization goldens and advice pins in the same
  commit, with the new values taken from a probe run, never guessed.
