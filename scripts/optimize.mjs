// Serves the app with Vite (for the /render route) and runs the TypeScript optimizer CLI through
// the same server's module loader, so no extra TypeScript runner is needed.
import { createServer } from 'vite';

const server = await createServer({ logLevel: 'warn', server: { host: 'localhost', port: 5174, strictPort: false, watch: null, hmr: false } });
try {
  await server.listen();
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error('Vite did not report a local URL');
  const { main } = await server.ssrLoadModule('/backend/optimizer/cli.ts');
  process.exitCode = await main(process.argv.slice(2), url);
} finally {
  await server.close();
}
