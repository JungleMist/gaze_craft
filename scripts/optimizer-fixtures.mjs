// Writes synthetic, explicitly test-only sessions (source=test-double) for checking the optimizer
// pipeline. Never participant data. Usage: npm run optimize:fixtures [-- <out-dir>]
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const out = resolve(process.argv[2] ?? 'optimizer-runs/input');
// Module loading only: no HTTP or HMR listener is opened.
const server = await createServer({ logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
try {
  const { optimizerSession } = await server.ssrLoadModule('/tests/optimizerFixture.ts');
  await mkdir(out, { recursive: true });
  for (const page of ['event', 'course']) for (const index of [0, 1, 2]) {
    const file = join(out, `TEST_ONLY_${page}_${index}.json`);
    await writeFile(file, JSON.stringify(optimizerSession(page, index), null, 2));
    console.log(file);
  }
} finally {
  await server.close();
}
