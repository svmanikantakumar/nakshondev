import { resolve } from 'node:path';
import { createAzureDevOps } from '../src/integrations/azure-devops.mjs';
import { projectKey } from './team-projects.mjs';
import { createIntegrationSettings } from './integration-settings.mjs';

export async function createTeamWorkspaces(auth, { runsRoot, makeWorkspace, env = process.env, mode }) {
  const owners = new Map();
  const secretOwners = new Map();
  function credentials(names, prefix, workspace, { allowMissing = false } = {}) {
    const scoped = Object.create(null);
    for (const name of names) {
      const secret = typeof env[name] === 'string' ? env[name].trim() : '';
      if (typeof name !== 'string' || !name.startsWith(prefix) || !/^[A-Z][A-Z0-9_]*$/u.test(name) || (!secret && !allowMissing)
        || (owners.has(name) && owners.get(name) !== workspace)
        || (secret && secretOwners.has(secret) && secretOwners.get(secret) !== workspace)) {
        throw new Error(`Configure a dedicated ${prefix} credential for ${workspace}.`);
      }
      owners.set(name, workspace);
      if (secret) {
        secretOwners.set(secret, workspace);
        scoped[name] = secret;
      }
    }
    return scoped;
  }

  const entries = [];
  for (const [tenantId, { tenant, projects }] of auth.tenants) {
    const root = resolve(runsRoot, mode === 'fixture' ? 'tenant-fixtures' : 'tenants', tenantId);
    for (const [projectId, config] of projects ?? [[undefined, tenant]]) {
      const key = projectKey(tenantId, projectId);
      const directory = projectId ? resolve(root, 'projects', projectId) : root;
      entries.push([key, await initializeWorkspace(config, key, directory, projectId)]);
    }
  }
  return new Map(entries);

  async function initializeWorkspace(config, key, directory, projectId) {
    const targets = config.targets ?? [];
    if (!Array.isArray(targets)) throw new Error(`Configure an array of repository targets for ${key}.`);
    const envForTargets = credentials(targets.map(target => target?.gateway?.tokenEnv), 'SPRINT_FOUNDRY_GATEWAY_TOKEN_', key,
      { allowMissing: true });
    const ado = config.azureDevOps;
    const adoEnv = ado ? credentials([ado.tokenEnv], 'SPRINT_FOUNDRY_ADO_TOKEN_', key) : {};
    const azureDevOps = ado && mode !== 'fixture' ? createAzureDevOps({ ...ado, token: adoEnv[ado.tokenEnv] }) : undefined;
    if (mode === 'fixture' && (targets.length || ado)) throw new Error('Team fixture mode requires isolated fixture tenants without provider integrations.');
    const settings = mode === 'fixture' ? undefined : await createIntegrationSettings({
      path: resolve(directory, 'integration-targets.json'), entries: targets, env: envForTargets, scoped: true
    });
    const workspace = await makeWorkspace({ directory, configured: settings?.targets, azureDevOps,
      autoPublish: Boolean(ado?.autoPublish), repositoryOnly: mode !== 'fixture' });
    return { ...workspace, runsRoot: directory, settings, projectId };
  }
}
