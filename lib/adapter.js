import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { BASE, json, sign } from './api.js';

import { readMatches } from './matches.js';
export { compact, selectMatches } from './matches.js';

export async function createAdapter() {
  const grants = new Map();
  let origin;
  const server = createServer(async (req, res) => {
    const abort = new AbortController();
    res.once('close', () => abort.abort());
    res.setHeader('content-type', 'application/json');
    res.setHeader('cache-control', 'no-store');
    const token = req.headers.authorization?.replace(/^Bearer /, '');
    const grant = grants.get(token);
    // Each request gets a short-lived one-use capability tied to its exact URL.
    grants.delete(token);
    if (!grant || grant.expiresAt < Date.now() || grant.path !== req.url || req.method !== 'GET') {
      res.writeHead(401).end(JSON.stringify({ error: 'Invalid KNHB request capability.' }));
      return;
    }
    try {
      const url = new URL(req.url, origin);
      const output = await readMatches(url, path => {
        const target = BASE + path;
        return json(target, { headers: sign(target, grant.credentials), signal: AbortSignal.any([abort.signal, AbortSignal.timeout(30_000)]) });
      });
      res.end(JSON.stringify(output));
    } catch (error) {
      if (error.retryAfter) res.setHeader('retry-after', error.retryAfter);
      res.writeHead(error.status ?? 502).end(JSON.stringify({ error: error.status ? error.message : 'KNHB response could not be processed. Try again or reconnect.' }));
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { server.off('error', reject); resolve(); });
  });
  server.unref();
  origin = `http://127.0.0.1:${server.address().port}`;
  const sweep = setInterval(() => { for (const [key, value] of grants) if (value.expiresAt < Date.now()) grants.delete(key); }, 30_000);
  sweep.unref();
  return {
    origin,
    grant(url, credentials) {
      if (url.origin !== origin) throw new Error('Unsupported KNHB adapter origin.');
      if (grants.size >= 1000) throw new Error('Too many pending KNHB requests. Try again later.');
      const token = randomBytes(32).toString('base64url');
      grants.set(token, { credentials, path: url.pathname + url.search, expiresAt: Date.now() + 30_000 });
      return token;
    },
    async close() {
      clearInterval(sweep);
      grants.clear();
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    },
  };
}
