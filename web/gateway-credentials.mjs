import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { link, readFile, unlink, writeFile } from 'node:fs/promises';

export function gatewayCredentials(path) {
  async function readKey() {
    const key = await readFile(path);
    if (key.length !== 32) throw new Error('The workspace gateway credential key is invalid.');
    return key;
  }

  async function ensureKey() {
    try { return await readKey(); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    const temporary = `${path}.${randomUUID()}`;
    await writeFile(temporary, randomBytes(32), { flag: 'wx', mode: 0o600 });
    try { await link(temporary, path); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    finally { await unlink(temporary); }
    return readKey();
  }

  const binding = target => JSON.stringify([target.details.id, target.url]);

  return {
    async seal(token, target) {
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', await ensureKey(), nonce);
      cipher.setAAD(Buffer.from(binding(target)));
      const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
      return [nonce, cipher.getAuthTag(), encrypted].map(part => part.toString('base64url')).join('.');
    },
    async open(sealed, target) {
      const [nonce, tag, encrypted] = sealed.split('.').map(part => Buffer.from(part, 'base64url'));
      const decipher = createDecipheriv('aes-256-gcm', await readKey(), nonce);
      decipher.setAAD(Buffer.from(binding(target)));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    }
  };
}
