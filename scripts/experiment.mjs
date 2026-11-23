import { createServer } from 'vite';

const [mode,...args] = process.argv.slice(2);
const demo = mode === 'rehearse';
const server = await createServer({ logLevel: 'error', server: demo ? { host:'localhost', port:5184, watch:null, hmr:false } : { middlewareMode:true, hmr:false, ws:false }, appType: demo ? 'spa' : 'custom' });
try {
  if (demo) {
    await server.listen();
    const { rehearse } = await server.ssrLoadModule('/backend/experiment/rehearse.ts');
    await rehearse(server.resolvedUrls.local[0], args[0]);
  } else {
    const { report } = await server.ssrLoadModule('/backend/experiment/report.ts');
    await report(...args);
  }
} finally { await server.close(); }
