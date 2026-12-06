# Enterprise readiness criteria

Sprint Foundry is a prerelease for autonomous delivery orchestration. Enterprise sign-off requires observed results in a real staging environment. The criteria below use Azure DevOps capabilities as a reference for the operating model.

| Area | Sprint Foundry today | Required evidence for enterprise sign-off |
| --- | --- | --- |
| Organizations, projects, and identity | Project-scoped roles and data isolation with operator-issued membership keys | SSO with an organization identity provider, multiple organization memberships, managed groups, and immediate verified access revocation |
| Agile planning | Generated hierarchy of epics, features, stories, tasks, and test cases, with optional Azure DevOps publication | Real team board, sprint planning and issue workflows, and live work-item changes reconciled across providers |
| Repositories and environments | Provider gateway contract, recorded checks, required approvals, artifact lineage, and restart recovery | A reviewed change to a protected branch passes CI, deploys the same verified digest to staging, and exercises rollback and recovery |
| Quality | Native executable acceptance and regression, with repository gates for load, security, and stress evidence | Results for a representative workload, durable test history, and traces linking cases and defects to the deployed revision |
| Audit and operations | Local durable activity and evidence on one server | Admin and member changes recorded in exportable audit logs, shared storage and queue, isolated workers, restore test, incident runbook, and operational monitoring |

Azure DevOps references cover project organization, permission scopes, Agile work, test management, protected pipeline resources, and audit events. [Projects](https://learn.microsoft.com/en-us/azure/devops/organizations/projects/about-projects) · [Permissions](https://learn.microsoft.com/en-us/azure/devops/organizations/security/about-permissions) · [Agile workflow](https://learn.microsoft.com/en-us/azure/devops/boards/work-items/guidance/agile-process-workflow) · [Test Plans](https://learn.microsoft.com/en-us/azure/devops/test/test-objects-overview) · [Pipeline approvals](https://learn.microsoft.com/en-us/azure/devops/pipelines/process/approvals) · [Auditing](https://learn.microsoft.com/en-us/azure/devops/organizations/audit/azure-devops-auditing)

Use two organizations with the same project ID and two projects inside one organization to verify access. Exercise a user with different roles per project and a user assigned to only one project. Verify run history, work items, target configuration, lifecycle evidence, and downloads through both browser and direct API requests. [Team workspaces](team-workspaces.md)
