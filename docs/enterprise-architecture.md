# Sprint Foundry delivery architecture

Sprint Foundry turns business requests into traceable software changes. Its enterprise delivery path starts with a confirmed project intake, uses a configured repository and execution gateway, and records what was built, verified, and deployed. The web workspace, HTTP API, and IDE bridges use the same queue and submission rules.

## Decisions before development

The requester supplies the outcome and reviews the frontend, backend, middleware, storage, hosting model, deployment environment, and expected peak application users. A technology entry can name a stack, say **None**, or delegate the choice with **Platform chooses**. The confirmed record travels with the job. Cloud work must match the configured provider and environment. Enterprise and unlimited-scale work require a repository target. Unlimited describes the absence of a fixed product cap, while the peak estimate gives the architect a planning workload. Worker capacity governs concurrent agent turns separately.

## Delivery stages

| Stage | Owner | Evidence required to proceed |
| --- | --- | --- |
| Intake | Requester | Confirmed architecture, hosting, destination, and workload |
| Requirements | Product planner | Acceptance criteria and unresolved dependencies |
| Technology selection | Architect | Stack fit, hosting and data choices, capacity and cost |
| Architecture | Architect and operations | System boundaries, integration contracts, and operational design |
| UX design | UX reviewer | User journeys, interaction states, and accessibility checks |
| Implementation | Developers | Immutable Git revision |
| Integration | Build pipeline | Revision-linked artifact digest |
| Verification and validation | Acceptance, regression, security, and release reviewers | Acceptance, regression, load, security, and stress results tied to the same artifact |
| Production readiness | Operations and release | Rollback, observability, and operational handoff of the verified artifact |
| Deployment | Deployment gateway | Artifact and environment match, deployment ID |
| Post-deployment | Operations verification | Successful health verification of the deployed release |

The gateway can keep a stage pending while a required reviewer has yet to approve. Sprint Foundry checks the resulting attestations against the [gateway contract](repository-delivery.md) before dispatching the next stage.

Lifecycle opens on the current stage after submission. Every stage has a link that preserves the selected run and can be opened directly. The run view shows recorded gateway evidence or local execution evidence. Local runs use profile validation, packaged checks, and independent tester verdicts. Local load, security, and stress checks require a repository target. A local package is downloadable after its release gate passes. Deployment and post-deployment verification require a target with a configured environment. Production readiness precedes deployment so the rollback and operational checks can gate it.

## Platform boundaries

- **Intake and delivery policy** own confirmed choices and reject incompatible targets before dispatch.
- **Workflow and evidence** own stage transitions, artifact lineage, and release gates.
- **Provider adapters** own Git, CI, workload isolation, cloud identity, and deployment within a configured gateway.
- **Workspace and IDE clients** expose the same task and evidence model while the backend retains provider credentials.

## Enterprise rollout

The first acceptance milestone is a real change to an existing repository through a configured gateway. It must produce a reviewed change, pass repository CI and browser tests where applicable, and deploy the verified artifact to staging with a health check. Provider integrations must pass this exercise before the platform claims native support.

[Team mode](team-workspaces.md) adds authenticated organizations and projects with scoped delivery, portfolio, artifact storage, and roles on one server. Production rollout still requires SSO, distributed queues and storage, verified isolated workers, audit retention, and environment approval policies. Load tests must use the confirmed workload. Use the [enterprise readiness criteria](enterprise-readiness.md) to track the evidence for production sign-off.
