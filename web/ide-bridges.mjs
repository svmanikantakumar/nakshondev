import { randomUUID } from 'node:crypto';
import { access, link, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const serverName = 'sprintFoundry';
const tools = ['submit_task', 'get_task', 'list_tasks', 'list_targets'];
const workspaceBridge = fileURLToPath(new URL('../integrations/mcp.mjs', import.meta.url));

async function exists(path) {
  try { await access(path); return true; }
  catch { return false; }
}

export function localIdeCandidates(env = process.env, home = homedir()) {
  const windows = process.platform === 'win32';
  const paths = (env.PATH ?? '').split(delimiter).filter(Boolean);
  const fromPath = names => paths.flatMap(directory => names.map(name => join(directory, name)));
  const programFolders = [env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs'), env.ProgramFiles].filter(Boolean);
  const vscode = windows ? [
    ...fromPath(['code.cmd', 'code.exe', 'copilot.exe']),
    ...programFolders.map(path => join(path, 'Microsoft VS Code', 'Code.exe'))
  ] : [...fromPath(['code', 'copilot']), '/Applications/Visual Studio Code.app'];
  const antigravity = windows ? [
    ...fromPath(['agy.exe', 'agy.cmd', 'antigravity.exe', 'antigravity.cmd']),
    ...programFolders.map(path => join(path, 'Antigravity', 'Antigravity.exe'))
  ] : [...fromPath(['agy', 'antigravity']), '/Applications/Antigravity.app'];
  return {
    copilot: { executables: vscode, path: join(env.COPILOT_HOME || join(home, '.copilot'), 'mcp-config.json') },
    antigravity: { executables: antigravity, path: join(home, '.gemini', 'config', 'mcp_config.json') }
  };
}

async function readConfig(path) {
  let raw;
  try { raw = await readFile(path, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return { raw: null, config: {} }; throw error; }
  let config;
  try { config = JSON.parse(raw.replace(/^\ufeff/u, '')); }
  catch { throw new Error('The editor config uses an unsupported format. Use Copy config to preserve it.'); }
  if (!config || typeof config !== 'object' || Array.isArray(config)
    || (config.mcpServers !== undefined && (!config.mcpServers
      || typeof config.mcpServers !== 'object' || Array.isArray(config.mcpServers)))) {
    throw new Error('The editor config has an invalid MCP settings object.');
  }
  return { raw, config };
}

export function createIdeBridges({ candidates = localIdeCandidates(), bridgePath = workspaceBridge,
  nodePath = process.execPath, detect = exists } = {}) {
  let pending = Promise.resolve();

  function configuration(id, origin) {
    const spec = { command: nodePath, args: [bridgePath], env: { SPRINT_FOUNDRY_API_URL: origin } };
    return id === 'copilot' ? { type: 'stdio', ...spec, tools } : spec;
  }

  async function installed(entry) {
    for (const path of entry.executables) if (await detect(path)) return true;
    return false;
  }

  return {
    async list(origin) {
      return Promise.all(Object.entries(candidates).map(async ([id, entry]) => {
        const available = await installed(entry);
        if (!available) return { id, available, configured: false };
        try {
          const { config } = await readConfig(entry.path);
          return { id, available, configured: isDeepStrictEqual(config.mcpServers?.[serverName], configuration(id, origin)) };
        } catch (error) {
          return { id, available, configured: false, error: error.code
            ? 'The editor configuration could not be read.' : error.message };
        }
      }));
    },
    provision(id, origin) {
      const operation = pending.then(async () => {
        const entry = Object.hasOwn(candidates, id) ? candidates[id] : undefined;
        if (!entry || !await installed(entry)) throw new Error('This editor was not detected on the workspace host.');
        const { raw, config } = await readConfig(entry.path);
        const before = config.mcpServers?.[serverName];
        const after = configuration(id, origin);
        if (isDeepStrictEqual(before, after)) return { id, available: true, configured: true };
        if (before && !(before.command === nodePath && isDeepStrictEqual(before.args, [bridgePath]))) {
          throw new Error('An existing Sprint Foundry bridge points elsewhere. Keep it or update it in the editor.');
        }
        const updated = { ...config, mcpServers: { ...config.mcpServers, [serverName]: after } };
        await mkdir(dirname(entry.path), { recursive: true });
        const temporary = entry.path + '.' + randomUUID() + '.tmp';
        try {
          await writeFile(temporary, JSON.stringify(updated, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
          if (raw === null) await link(temporary, entry.path);
          else {
            if (raw !== (await readConfig(entry.path)).raw) throw new Error('The editor configuration changed. Retry connection.');
            await rename(temporary, entry.path);
          }
        } finally {
          await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
        }
        const saved = await readConfig(entry.path);
        if (!isDeepStrictEqual(saved.config.mcpServers?.[serverName], after)) {
          throw new Error('The bridge configuration could not be verified.');
        }
        return { id, available: true, configured: true };
      });
      pending = operation.catch(() => {});
      return operation;
    }
  };
}
