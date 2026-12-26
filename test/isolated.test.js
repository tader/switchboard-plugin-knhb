import { test } from 'node:test';
import assert from 'node:assert/strict';
import isolated from '../isolated.js';
import manifest from '../plugin.json' with { type: 'json' };
import { BASE } from '../lib/api.js';

test('public team filters stay local and reuse only the public device', async () => {
  const values = new Map(), calls = [];
  const ctx = {
    storage: { private: { get: key => values.get(key), set: (key, value) => values.set(key, value) } },
    http: { fetch(url, { headers }) {
      calls.push(url);
      assert.equal(headers.authorization, undefined);
      if (url === BASE + '/device/register') return Response.json({ token: 'test' });
      assert.equal(headers['x-hapi-authorization'], 'test');
      return Response.json({ data: { poules: [{ matches: [{ id: 1, home: { id: 13 } }, { id: 2, away: { id: 7 } }] }] } });
    } },
  };
  const args = { action: 'request', method: 'GET', path: '/teams/7/poules/8/matches', features: ['session'], query: [['limit', '1']] };
  for (let i = 0; i < 2; i++) assert.equal((await isolated(ctx, args)).data[0].id, 2);
  assert.deepEqual(calls, [BASE + '/device/register', BASE + '/poules/8/teams/7', BASE + '/poules/8/teams/7']);
});

test('public access excludes account endpoints, browser and raw secrets', async () => {
  assert.deepEqual(manifest.permissions.required.map(g => g.type), ['storage', 'network.http']);
  for (const rule of manifest.permissions.required[1].rules) {
    assert.equal(rule.origin, BASE);
    assert.equal(rule.headers.includes('authorization'), false);
  }
  for (const path of ['/favorites', '/my-matches']) {
    await assert.rejects(isolated({}, { action: 'request', method: 'GET', path, features: [] }), /session import/);
  }
  await assert.rejects(isolated({}, { action: 'request', method: 'POST', path: '/device/register' }), /Read only/);
});
