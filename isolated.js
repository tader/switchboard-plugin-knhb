import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { BASE, ISSUER, connectSession, refresh, register, sign, validateIdentity } from './lib/api.js';
import { readMatches } from './lib/matches.js';

async function personal(ctx, request, features) {
  if (!features.includes('session')) throw Error('Enable session import first.');
  const input = await ctx.secrets.read('session');
  // A connection must still supply the approved original session to read
  // rotated credentials. Neither the key nor the original session is cached.
  const key = createHash('sha256').update('session-key:').update(input).digest();
  const binding = createHash('sha256').update('session-id:').update(input).digest('hex');
  const store = ctx.storage.private;
  const previous = await store.get('lock') ?? null;
  const lock = JSON.stringify({ owner: randomUUID(), until: Date.now() + 60_000 });
  if ((previous && JSON.parse(previous).until > Date.now()) || !await store.batch([
    { op: 'check', key: 'lock', value: previous }, { op: 'set', key: 'lock', value: lock },
  ])) throw Error('Sign-in in progress. Retry shortly.');
  const check = { op: 'check', key: 'lock', value: lock };
  async function save(credentials, pending = false) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([iv, cipher.update(JSON.stringify({ credentials, pending })), cipher.final(), cipher.getAuthTag()]);
    const value = JSON.stringify({ binding, data: encrypted.toString('base64') });
    if (!await store.batch([check, { op: 'set', key: 'account', value }])) throw Error('Sign-in changed.');
  }
  try {
    const saved = JSON.parse(await store.get('account') ?? 'null');
    if (saved?.binding !== binding) {
      const { credentials } = await connectSession(input, request);
      await save(credentials);
      return credentials;
    }
    const bytes = Buffer.from(saved.data, 'base64');
    const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    cipher.setAuthTag(bytes.subarray(-16));
    const cached = JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString());
    let credentials = cached.credentials;
    if (!cached.pending && credentials.expiresAt > Date.now() + 60_000) return credentials;
    if (!cached.pending) {
      credentials = await refresh(credentials, true, request);
      await save(credentials, true);
    }
    const identity = await validateIdentity(credentials.idToken, credentials.clientId,
      () => request(`${ISSUER}/.well-known/jwks.json`));
    if (identity.account.id !== credentials.subject) throw Error('Account changed.');
    credentials.expiresAt = identity.expiresAt;
    await save(credentials);
    return credentials;
  } finally {
    await store.batch([check, { op: 'delete', key: 'lock' }]);
  }
}

export default async function isolated(ctx, args) {
  if (args.action === 'describe') return { name: 'KNHB Match Center' };
  if (args.action !== 'request' || args.method !== 'GET') throw Error('Read only.');
  const url = new URL('https://local.invalid');
  url.pathname = args.path;
  if (url.pathname !== args.path) throw Error('Invalid path.');
  url.search = new URLSearchParams(args.query).toString();
  async function request(target, { method, headers = {}, body } = {}) {
    const { 'content-type': unused, ...approved } = headers;
    const response = await ctx.http.fetch(target, { method, headers: approved, body: body?.toString() });
    return response.json();
  }
  return readMatches(url, async path => {
    let credentials;
    if (path === '/my-matches' || path === '/favorites') {
      credentials = await personal(ctx, request, args.features);
    } else {
      const device = await ctx.storage.private.get('device');
      credentials = device ? JSON.parse(device) : await register(request);
      if (!device) await ctx.storage.private.set('device', JSON.stringify(credentials));
    }
    const target = BASE + path;
    return request(target, { headers: sign(target, credentials) });
  });
}
