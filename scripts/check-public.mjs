// Explicit live smoke test. Registers a temporary public device. Never uses an account.
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

if (!process.argv[2] || process.argv[3] !== '--live') throw Error('Supply a core checkout and --live');
const dir = mkdtempSync(join(tmpdir(), 'public-test-'));
process.env.SWITCHBOARD_DATA_DIR = dir;
const load = name => import(pathToFileURL(resolve(process.argv[2], 'server/plugins/sandbox', name + '.ts')));
try {
  const { isolatedPackage } = await load('approval');
  const { runIsolated } = await load('run');
  const { workerNetwork } = await load('worker-network');
  const { storageFor } = await load('storage');
  const pkg = isolatedPackage(process.cwd(), JSON.parse(readFileSync('plugin.json')), undefined, () => undefined);
  const storage = storageFor(dir, pkg.identity, 'public', 'sample');
  for (const path of ['/clubs', '/favorites/defaults/matches']) {
    const network = workerNetwork(pkg.declaration.required);
    const result = await runIsolated({ source: pkg.code, bundle: pkg.bundle, storage,
      args: { action: 'request', method: 'GET', path, features: [], query: [] },
      async handlerRequest(message, signal) {
        const response = await network(message, signal);
        console.log(new URL(message.url).pathname, response.status, response.headers.get('content-length'));
        let size = 0;
        const body = response.body.pipeThrough(new TransformStream({
          transform(chunk, controller) { size += chunk.length; controller.enqueue(chunk); },
          flush() { console.log('Response bytes', size); },
        }));
        return new Response(body, { status: response.status });
      } });
    assert.ok(Array.isArray(result.data));
    console.log(path, 'returned', result.data.length, 'items');
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
