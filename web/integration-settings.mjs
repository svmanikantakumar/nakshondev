import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { configureRepositoryTargets } from '../src/delivery/repository-delivery.mjs';
import { checkGatewayHealth } from '../src/integrations/gateway-health.mjs';
import { gatewayCredentials } from './gateway-credentials.mjs';

export async function createIntegrationSettings({ path, entries, env = process.env, request = fetch, scoped = false }) {
  let saved;
  try { saved = JSON.parse(await readFile(path, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const credentials = gatewayCredentials(path + '.key');
  const options = { allowMissingToken: true };
  const targets = configureRepositoryTargets(saved ?? entries, env, options);
  for (const entry of saved ?? []) {
    if (typeof entry.gateway.credential !== 'string') continue;
    const target = targets.get(entry.id);
    target.sealed = entry.gateway.credential;
    target.token = await credentials.open(target.sealed, target).catch(() => undefined);
  }
  const config = ({ details, url, tokenEnv }) => ({
    ...details, gateway: { url, ...(tokenEnv && { tokenEnv }) }
  });
  const describe = target => ({ ...config(target), credentialReady: Boolean(target.token) });
  function stored(target) {
    const entry = config(target);
    if (target.sealed) entry.gateway.credential = target.sealed;
    return entry;
  }
  let pending = Promise.resolve();
  return {
    targets,
    list: () => [...targets.values()].map(describe),
    save(entry, token) {
      const operation = pending.then(async () => {
        const existing = targets.get(entry?.id);
        const reference = entry?.gateway?.tokenEnv;
        if (reference !== undefined && (typeof reference !== 'string'
          || !/^SPRINT_FOUNDRY_GATEWAY_TOKEN_[A-Z0-9_]+$/u.test(reference))) {
          throw new Error('Use a credential variable starting with SPRINT_FOUNDRY_GATEWAY_TOKEN_.');
        }
        if (scoped && reference !== undefined && reference !== existing?.tokenEnv) {
          throw new Error('Enter a gateway token for this project.');
        }
        if (token !== undefined && (typeof token !== 'string' || !/^[\x21-\x7e]{1,4096}$/u.test(token))) {
          throw new Error('Enter a gateway token without spaces or line breaks.');
        }
        const target = configureRepositoryTargets([{
          ...entry, gateway: { ...entry?.gateway, tokenEnv: reference ?? existing?.tokenEnv }
        }], env, options).get(entry?.id);
        if (existing?.url !== target.url && (existing?.tokenEnv || existing?.sealed) && !token) {
          throw new Error('Enter a token for the new gateway URL.');
        }
        const { id } = target.details;
        await mkdir(dirname(path), { recursive: true });
        if (token) {
          target.sealed = await credentials.seal(token, target);
          target.token = token;
        } else if (existing?.sealed) {
          target.sealed = existing.sealed;
          target.token = existing.token;
        }
        const next = new Map(targets).set(id, target);
        const temporary = path + '.tmp';
        await writeFile(temporary, JSON.stringify([...next.values()].map(stored), null, 2) + '\n', { mode: 0o600 });
        await rename(temporary, path);
        targets.set(id, target);
        return describe(target);
      });
      pending = operation.catch(() => {});
      return operation;
    },
    test: id => checkGatewayHealth(targets.get(id), request)
  };
}
