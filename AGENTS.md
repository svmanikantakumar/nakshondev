# Sprint Foundry

- Keep the orchestrator dependency-free and runnable on Node.js 22 or newer.
- Preserve the six role boundaries in `src/core/roles.mjs`. Agents propose structured artifacts. The orchestrator validates and records decisions.
- Keep product acceptance examples independent of generated developer and tester artifacts.
- A release requires passing executable checks and approval from all three tester roles.
- Label fixture runs separately from Codex runs. Record requested models and reasoning effort, usage where available, and stage outcomes. Keep private project data and raw run reports out of Git.
- Run `npm test` and `npm run demo` before proposing a release.
