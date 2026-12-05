import { resolve } from 'node:path';
import { createAzureDevOps } from '../src/integrations/azure-devops.mjs';
import { configureRepositoryTargets } from '../src/delivery/repository-delivery.mjs';

export async function createTeamWorkspaces(auth, { runsRoot, makeWorkspace, env = process.env, mode }) {
  const owners = new Map();
  function credentials(names, prefix, tenant) {
    const scoped = Object.create(null);
    for (const name of names) {
      if (typeof name !== 'string' || !name.startsWith(prefix) || !/^[A-Z][A-Z0-9_]*$/u.test(name)
        || typeof env[name] !== 'string' || !env[name].trim() || (owners.has(name) && owners.get(name) !== tenant)) {
        throw new Error(`Configure a dedicated ${prefix} credential for ${tenant}.`);
      }
      owners.set(name, tenant);
      scoped[name] = env[name];
    }
    return scoped;
  }

  const entries = [];
  for (const [id, tenant] of auth.tenants) {
    const targets = tenant.targets ?? [];
    if (!Array.isArray(targets)) throw new Error(`Configure an array of repository targets for ${id}.`);
    const envForTargets = credentials(targets.map(target => target?.gateway?.tokenEnv), 'SPRINT_FOUNDRY_GATEWAY_TOKEN_', id);
    const configured = configureRepositoryTargets(targets, envForTargets);
    const ado = tenant.azureDevOps;
    const adoEnv = ado ? credentials([ado.tokenEnv], 'SPRINT_FOUNDRY_ADO_TOKEN_', id) : {};
    const azureDevOps = ado && mode !== 'fixture' ? createAzureDevOps({ ...ado, token: adoEnv[ado.tokenEnv] }) : undefined;
    if (mode === 'fixture' && (configured.size || ado)) throw new Error('Team fixture mode requires isolated fixture tenants without provider integrations.');
    const directory = resolve(runsRoot, mode === 'fixture' ? 'tenant-fixtures' : 'tenants', id);
    const workspace = await makeWorkspace({ directory, configured, azureDevOps,
      autoPublish: Boolean(ado?.autoPublish), repositoryOnly: mode !== 'fixture' });
    const publicTargets = [...configured.values()].map(({ details, version }) => ({ ...details, version }));
    entries.push([id, { ...workspace, runsRoot: directory, targets: publicTargets }]);
  }
  return new Map(entries);
}
