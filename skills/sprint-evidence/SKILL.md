---
name: sprint-evidence
description: Generate and verify a judge-facing Codex Evidence Pack from Sprint Foundry run records. Use when packaging a sprint for judging or comparing two live profiles on the same brief.
---

# Sprint evidence

1. Locate the completed run directory and confirm the recorded run mode, terminal status, and all role outcomes in `evidence.json`. Select a fixture record only for a demonstration of the rework loop.
2. From the Sprint Foundry checkout, run `node src/evidence.mjs <run>/evidence.json`. For a comparison, append the second live run's `evidence.json` path. Keep both original `brief.json` files beside their records so the generator can verify that they match.
3. For a released sample, run `node <run>/release/run.mjs examples/input.json` from the repository root and compare the result with the sample acceptance contract. For a different brief, use one of that brief's acceptance inputs.
4. Save the generated Markdown where the user requested it. Keep raw run records private unless the user has reviewed and approved their publication. Link verified review or release artifacts separately. Treat provider failures, requested configuration, and missing usage as recorded outcomes.
