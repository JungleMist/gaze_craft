import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import spec from '../configs/saliency-model.json' with { type: 'json' };

async function verify(file) {
  if (createHash('sha256').update(await readFile(file)).digest('hex') !== spec.sha256) throw new Error('模型 SHA-256 不匹配');
}
try { await verify(spec.file); }
catch {
  await mkdir(dirname(spec.file), { recursive: true });
  const temp = spec.file + '.' + randomUUID();
  try {
    execFileSync('curl', ['--fail', '--location', '--retry', '2', '--output', temp, spec.url], { stdio: 'inherit' });
    await verify(temp);
    await rename(temp, spec.file);
  } finally { await rm(temp, { force: true }); }
}
console.log(spec.file, spec.sha256);
