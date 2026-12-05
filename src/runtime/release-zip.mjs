import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as zlib from 'node:zlib';

const crc32 = zlib.crc32 ?? (bytes => {
  let checksum = 0xffffffff;
  for (const byte of bytes) {
    checksum ^= byte;
    for (let bit = 0; bit < 8; bit++) checksum = (checksum >>> 1) ^ (0xedb88320 & -(checksum & 1));
  }
  return (checksum ^ 0xffffffff) >>> 0;
});

export async function archiveRelease(directory, destination) {
  const files = await listFiles(directory);
  const content = [];
  const index = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file);
    const bytes = await readFile(join(directory, file));
    const compressed = zlib.deflateRawSync(bytes);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(33, 12);
    local.writeUInt32LE(crc32(bytes), 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(bytes.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(20, 4);
    local.copy(central, 6, 4, 28);
    central.writeUInt32LE(offset, 42);
    content.push(local, name, compressed);
    index.push(central, name);
    offset += local.length + name.length + compressed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(index.reduce((total, part) => total + part.length, 0), 12);
  end.writeUInt32LE(offset, 16);
  await writeFile(destination, Buffer.concat([...content, ...index, end]));
}

async function listFiles(directory, prefix = '') {
  const result = [];
  const entries = await readdir(join(directory, prefix), { withFileTypes: true });
  for (const entry of entries) {
    const name = prefix + entry.name;
    if (entry.isDirectory()) result.push(...await listFiles(directory, name + '/'));
    else if (entry.isFile()) result.push(name);
  }
  return result;
}
