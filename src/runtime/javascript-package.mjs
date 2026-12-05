import { chmod, copyFile, mkdir, readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

async function locatePackage(name, from) {
  const resolve = createRequire(from).resolve;
  let directory = dirname(resolve(name));
  while (true) {
    const manifest = join(directory, 'package.json');
    try {
      const metadata = JSON.parse(await readFile(manifest, 'utf8'));
      if (metadata.name === name) return { directory, manifest, metadata };
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const parent = dirname(directory);
    if (parent === directory) throw new Error(`Package metadata missing for ${name}.`);
    directory = parent;
  }
}

async function copyPackage(source, destination) {
  await mkdir(destination, { recursive: true });
  for (const entry of await readdir(source, { withFileTypes: true })) {
    const from = join(source, entry.name);
    const to = join(destination, entry.name);
    if (entry.isDirectory()) await copyPackage(from, to);
    else if (entry.isFile()) {
      await copyFile(from, to);
      await chmod(to, 0o644);
    }
  }
}

export async function stageJavascriptDependencies(destination) {
  const versions = new Map();
  async function stage(name, from) {
    const { directory, manifest, metadata } = await locatePackage(name, from);
    if (versions.has(name)) {
      if (versions.get(name) !== metadata.version) {
        throw new Error(`Incompatible runtime versions of ${name}.`);
      }
      return;
    }
    versions.set(name, metadata.version);
    await copyPackage(directory, join(destination, 'node_modules', name));
    for (const dependency of Object.keys(metadata.dependencies ?? {})) await stage(dependency, manifest);
  }
  await stage('quickjs-emscripten', import.meta.url);
}
