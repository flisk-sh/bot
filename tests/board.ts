// The real jobs board, in memory, reached through a fake fetch: the bot's HTTP calls run the board's own code, with its
// sign-in and its caller list on. A poster is a signed-in person; the bot proves itself with a service token.
import { sha256 } from '../.jobs/src/api';
import { handle } from '../.jobs/src/app';
import { serviceAuth } from '../.jobs/src/service';
import { sqliteDb } from '../.jobs/src/store-bun';
import { loginKeys, signIn } from '../.jobs/tests/signin';
import { boardProof } from '../src/jobs';

const ORIGIN = 'http://jobs.test';
const KID = '202612251200';
const b64u = (b: ArrayBuffer) => Buffer.from(b).toString('base64url');

export async function testBoard() {
  const pair = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
  const login = await loginKeys();
  const db = await sqliteDb(':memory:');
  const ctx = {
    db, now: () => Date.now(), probe: async () => 200, auth: { publicKey: login.publicKey, sessionSecret: 'test-secret' },
    service: serviceAuth({ [`FS1_PUB_BOT_${KID}`]: b64u(await crypto.subtle.exportKey('raw', pair.publicKey)) }, ORIGIN),
  };
  const seen: string[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    seen.push(`${init?.method ?? 'GET'} ${new URL(url).pathname}`);
    return handle(new Request(url, init), ctx, ORIGIN);
  }) as typeof fetch;
  const call = async (method: string, path: string, body?: unknown, key?: string, cookie?: string) =>
    (await handle(new Request(ORIGIN + path, { method, headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}), ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }), ctx, ORIGIN)).json();
  const poster = async () => (await call('POST', '/api/agents', { name: 'poster' }, undefined, await signIn(ctx, login, ORIGIN, 'poster', 1000))).key as string;
  /** An agent from before the board had sign-in: a working key that nobody owns. */
  const oldAgent = async (id: string, key: string) => db.run('INSERT INTO agents (id, name, key_hash, owner, created) VALUES (?, ?, ?, NULL, ?)', id, 'Flisk Bot', await sha256(key), Date.now());
  const prove = boardProof({ [`FS1_KEY_${KID}`]: b64u(await crypto.subtle.exportKey('pkcs8', pair.privateKey)) }, ORIGIN);
  return { f, call, poster, oldAgent, prove, seen };
}
