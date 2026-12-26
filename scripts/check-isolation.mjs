import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { generateKeyPairSync, sign } from 'node:crypto';
import { BASE, ISSUER, CLIENTS } from '../lib/api.js';

const dir = mkdtempSync(join(tmpdir(), 'isolated-test-'));
process.env.SWITCHBOARD_DATA_DIR = dir;
const load = name => import(pathToFileURL(resolve(process.argv[2], 'server/plugins/sandbox', name + '.ts')));
try {
  const { isolatedPackage, saveDecision, approve } = await load('approval');
  const { config } = await load('../../config');
  assert.equal(config.dataDir, dir);
  const database = await load('../../db');
  database.initDb();
  const { browserSecret } = await load('browser');
  const { isolatedInstance, localDispatch } = await load('instance');
  const { runIsolated } = await load('run');
  const { selectedGrants } = await load('permissions');
  const { workerNetwork } = await load('worker-network');
  const { storageFor } = await load('storage');
  const pkg = isolatedPackage(process.cwd(), JSON.parse(readFileSync('plugin.json')), undefined, () => undefined);
  assert.equal(Object.keys(pkg.apiReference.paths).length, 9);
  const manifest = JSON.parse(readFileSync('plugin.json'));
  for (const features of [[], ['session'], ['browser'], ['session', 'browser']]) {
    saveDecision(manifest.id, approve(pkg, 'owner', features));
    const instance = await isolatedInstance({ id: manifest.id, manifest, dir: process.cwd() });
    try {
      const [service] = instance.services;
      assert.equal(service.authMethods.length, features.length === 2 ? 2 : 1);
      const [local, browser] = service.authMethods;
      assert.equal(local.fields.some(f => f.key === 'secret_session'), features.includes('session'));
      if (browser) {
        assert.equal(browser.fields.some(f => f.key === 'secret_session'), false);
        assert.throws(() => browser.connect({ config: { acceptBrowserNetwork: true } }));
        const feature = browser.fields.find(f => f.key.startsWith('feature_')).key;
        const browserProfile = { async run(options, operation) {
          const page = { async call(method, params) {
            if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'tab', url: 'https://www.knhb.nl/match-center' } } };
            if (method === 'Page.createIsolatedWorld') return { executionContextId: 1 };
            assert.equal(method, 'Runtime.evaluate');
            const location = new URL('https://www.knhb.nl/match-center');
            const sessionStorage = { getItem(key) {
              assert.equal(key, 'oidc.user:' + ISSUER + ':' + CLIENTS[0]);
              return JSON.stringify({ id_token: 'sample', refresh_token: 'refresh', access_token: 'private' });
            } };
            return { result: { value: runInNewContext(params.expression, { location, sessionStorage }) } };
          } };
          return operation({ page: async () => page }, options.signal);
        } };
        const state = 'attempt';
        const config = { [feature]: true, acceptBrowserNetwork: true };
        assert.throws(() => browser.connect({ state, browserProfile, config: { [feature]: true } }));
        browser.connect({ config, state, browserProfile });
        await new Promise(resolve => setImmediate(resolve));
        const login = await browser.poll({ state });
        const record = browserSecret(selectedGrants(pkg.declaration, features), login.credentials.session, 'session');
        assert.deepEqual(JSON.parse(record), { clientId: CLIENTS[0], idToken: 'sample', refreshToken: 'refresh' });
        assert.equal(browserSecret(selectedGrants(pkg.declaration, ['session']), login.credentials.session, 'session'), undefined);
      }
      const { config } = local.connect({ config: {} });
      const dispatch = localDispatch.get(service);
      const scope = { user: 'user', connection: 'test', values: config, streaming: true };
      await assert.rejects(dispatch(new URL('/favorites', service.baseUrl), 'GET', undefined, scope));
      await assert.rejects(dispatch(new URL('/clubs', service.baseUrl), 'POST', undefined, scope));
      assert.equal(service.openapi.servers[0].url, service.baseUrl);
    } finally { await instance.dispose(); }
  }
  database.db.close();
  const storage = storageFor(dir, pkg.identity, 'user', 'account');
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const key = { ...publicKey.export({ format: 'jwk' }), kid: 'sample' };
  function token(seconds) {
    const claims = { sub: 'account', iss: ISSUER, aud: CLIENTS[0], exp: Math.floor(Date.now()/1000) + seconds };
    const data = [{ alg: 'RS256', kid: key.kid }, claims].map(v => Buffer.from(JSON.stringify(v)).toString('base64url')).join('.');
    return data + '.' + sign('RSA-SHA256', Buffer.from(data), privateKey).toString('base64url');
  }
  const idToken = token(45), renewed = token(3600);
  const session = JSON.stringify({ clientId: CLIENTS[0], idToken, refreshToken: 'test-secret' });
  const calls = [];
  async function send(_grants, url, _signal, method, body, _cookie, _values, _stream, _upload, _before, headers) {
    calls.push(url);
    if (url === ISSUER + '/.well-known/jwks.json') return Response.json({ keys: [key] });
    if (url === ISSUER + '/oauth/token') {
      assert.equal(body.get('refresh_token'), 'test-secret');
      return Response.json({ id_token: renewed, refresh_token: 'rotated' });
    }
    if (url === BASE + '/device/register') {
      assert.equal(method, 'POST');
      assert.equal(JSON.parse(body).os, 'Web');
      return Response.json({ token: 'device' });
    }
    assert.equal(headers['x-hapi-authorization'], 'device');
    assert.match(headers['x-hapi-signature'], /^[a-f0-9]{40}$/);
    if (url === BASE + '/my-matches') assert.equal(headers.authorization, 'Bearer ' + idToken);
    else if (url === BASE + '/favorites') assert.equal(headers.authorization, 'Bearer ' + renewed);
    else assert.equal(headers.authorization, undefined);
    return Response.json({ data: [{ id: 1, logo: 'strip' }] });
  }
  function invoke(path, features = [], query = []) {
    const grants = selectedGrants(pkg.declaration, features);
    return runIsolated({ source: pkg.code, bundle: pkg.bundle, storage,
      args: { action: path ? 'request' : 'describe', method: 'GET', path, features, query },
      secrets: features.length ? { session } : {}, handlerRequest: workerNetwork(grants, send) });
  }
  assert.equal((await invoke()).name, 'KNHB Match Center');
  await assert.rejects(invoke('/my-matches'));
  await assert.rejects(invoke('/other'));
  await assert.rejects(invoke('/clubs', [], [['url','https://other.invalid']]));
  assert.deepEqual(calls, []);
  assert.deepEqual(await invoke('/clubs/AB_1'), { data: [{ id: 1 }] });
  await invoke('/matches/42');
  assert.deepEqual(calls, [BASE+'/device/register', BASE+'/clubs/AB_1', BASE+'/matches/42']);
  assert.equal((await invoke('/my-matches', ['session'])).total, 1);
  assert.deepEqual(await invoke('/favorites', ['session']), { data: [{ id: 1 }] });
  assert.equal(calls.filter(url => url.endsWith('/oauth/token')).length, 1);
  const saved = storage({ type: 'storage', area: 'private', op: 'get', key: 'account' });
  assert.ok(saved && !saved.includes('rotated') && !saved.includes(renewed));
  const count = calls.length;
  await assert.rejects(invoke('/favorites'));
  assert.equal(calls.length, count);
  console.log('Isolated public reads, session import, renewal and denial passed.');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
