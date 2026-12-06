# Repository delivery gateways

Sprint Foundry runs repository delivery through a gateway. A target combines one Git repository and ref with an optional deployment environment. Select that target on the New task form or pass its ID through HTTP or MCP.

Open **Integrations → Repositories and cloud → New target**. Enter the repository, gateway URL, and the **Gateway token** issued by that gateway. Save the target, then select **Test connection**. This checks the saved gateway's `GET /health` with the token. In team mode, project owners manage targets in their assigned projects. Return to **Review setup** and select the target when it is ready.

To rotate a token, select the target, enter the replacement token, and save. Leaving the field blank keeps the existing token for the saved URL. Changing the URL of a target with an existing credential requires entering a token for the new gateway. Tokens are encrypted in the local settings store with a key file in that workspace directory. Restrict access to the directory and keep both files out of Git. The UI never receives the saved token back.

Existing targets using `SPRINT_FOUNDRY_GATEWAY_TOKEN_` environment variables continue to work. Operators can import legacy targets with `--targets` in personal mode or `targets` in the team configuration. Once targets are saved in the UI, the saved settings take precedence upon restart.

Declare supported technology in the target form under **Supported technology**. The optional `capabilities` object accepts arbitrary technology names under `frontend`, `backend`, `middleware`, and `data`. Values are arrays. Use `"*"` as the only value in a layer when the executor accepts any technology in that layer. Omitted layers still require the gateway to confirm fit during Technology selection. Existing targets without a capability declaration keep their original gateway behavior.

For a Windows Forms request, register a repository gateway backed by a Windows worker with the required .NET SDK and Desktop runtime. Choose standalone hosting and leave the target's cloud deployment unset. A capability declaration for the intake can be `{"frontend":["Windows Forms"],"backend":["C#"],"middleware":["None"],"data":["None"]}`. Use **Review setup** to check the workspace host and the selected gateway. The gateway must build and verify the application on its executor before release. [Windows Forms SDK project configuration](https://learn.microsoft.com/en-us/dotnet/core/project-sdk/msbuild-props-desktop)

```json
[
  {
    "id": "team-staging",
    "label": "Team staging",
    "repository": { "provider": "azure-devops", "id": "organization/project/repo", "ref": "main" },
    "deployment": { "provider": "aws", "environment": "staging" },
    "gateway": { "url": "https://your-gateway.example/delivery", "tokenEnv": "SPRINT_FOUNDRY_GATEWAY_TOKEN_STAGING" }
  }
]
```

Repository labels include Azure DevOps, GitHub, and generic Git. Deployment labels include AWS, Google Cloud, Azure Government, GCC, and custom environments. These labels select a configured gateway route. The gateway implements repository access, editing in isolated workspaces, CI, approvals, and the cloud provider operations. Sprint Foundry ships the gateway client and stage gates.

## Gateway contract

The backend sends a bearer-authenticated `POST /stages` with the job ID, stage ID, description, confirmed `intake`, worker limit, target, accepted backlog, revision and artifact identifiers when available, and the required `gate.subStages` and `gate.approvals`. The gateway must reuse the result or pending operation for the same `Idempotency-Key`, which identifies the job and stage. Return HTTP 202 with `operationId` while checks or approvals are pending. `GET /operations/{operationId}` returns HTTP 202 until it has a terminal result. A restarted workspace resumes queued repository runs, skips saved completed stages, and polls a saved pending operation.

A successful result includes `status: "succeeded"`, a short `evidence` reference, and both gate objects. For each requested sub-stage, supply `subStages[id] = { status: "passed", evidence }`. For each approval role, supply `approvals[role] = { decision: "approved", reviewer, evidence }`. These are gateway attestations. Open **Lifecycle** from **Runs** to see the evidence and decisions for the selected run.

A `202` response may include `progress` with partial `subStages` and `approvals` objects using the same fields. Lifecycle surfaces that progress on the selected delivery. Once it has passing evidence for every check, it shows **Awaiting approval** while any required approval is pending. An optional failed check or rejected approval can carry its evidence for review. Only a passing terminal result advances the workflow.

| Stage ID | Required result beyond success and evidence |
| --- | --- |
| `requirements` | A `backlog` of linked features, stories, tasks, and test cases |
| `technology-selection` | Stack fit, hosting, storage, and capacity records |
| `architecture` | System, interface, and operations design records |
| `ux-design` | An evidence reference to the design or architecture record |
| `implementation` | Immutable Git commit SHA in `revision` |
| `integration` | Matching `revision` and an `artifact` digest in `sha256:<64 lowercase hex characters>` form |
| `verification` | Matching revision and artifact, positive `testsPassed`, zero `testsFailed`, `passedCaseKeys` covering the planned cases, and `verifiedPeakUsers` at or above the intake estimate. If an external testing platform was selected, return it in `testPlatform`. Load, security, and stress evidence are required |
| `production-readiness` | Matching revision and artifact with rollback, observability, and operational handoff reviewed before deployment |
| `deployment` | Matching revision, artifact, configured `environment`, and a `deploymentId` |
| `post-deployment` | Matching deployment ID and `healthy: true` |

Targets without a deployment environment finish after production readiness. A failed or inconsistent stage blocks downstream stages. The browser, direct HTTP API, and MCP bridge all submit to the same queue.

Return the accepted backlog in the requirements response. Titles are required and descriptions are optional. Every story has at least one implementation task and one test case. Later calls receive the normalized entries with stable `key` and `parentKey` values, which the gateway uses to reference and attest planned work.

```json
{
  "title": "Household ledger",
  "features": [{
    "title": "Transaction entry",
    "stories": [{
      "title": "Record an expense",
      "tasks": [{ "title": "Persist the amount and category" }],
      "cases": [{
        "title": "Save and reload an expense",
        "steps": [{ "action": "Save a 250 INR grocery entry and reload", "expected": "The ledger shows a 250 INR grocery expense" }]
      }]
    }]
  }]
}
```

A gateway polling deadline blocks further stages in Sprint Foundry. It does not cancel a remote operation. Gateway operators must reconcile remote state before retrying a timed-out deployment.
