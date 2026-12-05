import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { configureRepositoryTargets } from '../src/delivery/repository-delivery.mjs';

export async function createIntegrationSettings({ path, entries, env = process.env, request = fetch }) {
  let saved;
  try { saved = JSON.parse(await readFile(path, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const options = { allowMissingToken: true };
  const targets = configureRepositoryTargets(saved ?? entries, env, options);
  const config = ({ details, url, tokenEnv }) => ({
    ...details, gateway: { url, tokenEnv }
  });
  let pending = Promise.resolve();
  return {
    targets,
    list: () => [...targets.values()].map(target => ({ ...config(target), credentialReady: Boolean(target.token) })),
    save(entry) {
      const operation = pending.then(async () => {
        if (!/^SPRINT_FOUNDRY_GATEWAY_TOKEN_[A-Z0-9_]+$/u.test(entry?.gateway?.tokenEnv ?? '')) {
          throw new Error('Use a credential variable starting with SPRINT_FOUNDRY_GATEWAY_TOKEN_.');
        }
        const validated = configureRepositoryTargets([entry], env, options);
        const [id, target] = [...validated][0];
        const next = new Map(targets).set(id, target);
        await mkdir(dirname(path), { recursive: true });
        const temporary = path + '.tmp';
        await writeFile(temporary, JSON.stringify([...next.values()].map(config), null, 2) + '\n', { mode: 0o600 });
        await rename(temporary, path);
        targets.set(id, target);
        return { ...config(target), credentialReady: Boolean(target.token) };
      });
      pending = operation.catch(() => {});
      return operation;
    },
    async test(id) {
      const target = targets.get(id);
      if (!target?.token) throw new Error('Save a target and configure its gateway credential first.');
      let response;
      try {
        response = await request(target.url + '/health', {
          headers: { Authorization: `Bearer ${target.token}` },
          redirect: 'error', signal: AbortSignal.timeout(5000)
        });
      } catch {
        throw new Error('The configured gateway could not be reached.');
      }
      await response.body?.cancel();
      if (!response.ok) throw new Error(`Gateway health check returned HTTP ${response.status}.`);
      return { connected: true };
    }
  };
}
