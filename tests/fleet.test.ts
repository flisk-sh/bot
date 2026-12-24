import { beforeAll, expect, test } from 'bun:test';
import { fleetFrom } from '../src/brain';
import { signServiceJwt, verifyServiceJwt } from '../src/service-jwt.js';

const KID = '202612210923';
const FLEET = 'https://fleet.flisk.si';
let priv: string;
let pub: string;
beforeAll(async () => {
  const p = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
  const text = async (format: 'pkcs8' | 'raw', key: CryptoKey) => Buffer.from((await crypto.subtle.exportKey(format, key)) as ArrayBuffer).toString('base64url');
  [priv, pub] = await Promise.all([text('pkcs8', p.privateKey), text('raw', p.publicKey)]);
});
function recorder() {
  const sent: { url: string; method: string; headers: Record<string, string> }[] = [];
  return { sent, f: (async (url: string, init: any) => (sent.push({ url, ...init }), Response.json({}))) as unknown as typeof fetch };
}
// What fleet lets the bot do (src/service-callers.js in flisk-sh/fleet).
const ACTIONS = ['pod_create', 'pod_run', 'pod_write_file', 'pod_read_file', 'pod_stop'];

test('each fleet call is signed for its own action as the bot login', async () => {
  const { sent, f } = recorder();
  const c = fleetFrom({ [`FS1_KEY_${KID}`]: priv, FLEET_LOGIN: 'flisk-bot', FLEET_URL: `${FLEET}/` }, f)!;
  const calls: [() => Promise<unknown>, string, string, string][] = [
    [() => c.start(), 'pod_create', 'POST', '/v1/pods'],
    [() => c.run('a/b', 'ls'), 'pod_run', 'POST', '/v1/pods/a%2Fb/run'],
    [() => c.write('p', 'f', 'x'), 'pod_write_file', 'PUT', '/v1/pods/p/files'],
    [() => c.read('p', 'a b'), 'pod_read_file', 'GET', '/v1/pods/p/files?path=a%20b'],
    [() => c.stop('p'), 'pod_stop', 'DELETE', '/v1/pods/p'],
  ];
  const callers = { bot: { keys: { [KID]: pub }, actions: ACTIONS, why: ['person'], logins: ['flisk-bot'] } };
  for (const [go, action, method, path] of calls) {
    await go();
    const req = sent.at(-1)!;
    expect([req.method, req.url]).toEqual([method, FLEET + path]);
    const got = await verifyServiceJwt(req.headers.authorization!.replace('Bearer ', ''), { callers, aud: FLEET, action, now: Date.now() / 1000 });
    expect(got).toMatchObject({ iss: 'bot', login: 'flisk-bot', why: 'person' });
    expect(got.githubId).toBeUndefined(); // no id to send: fleet goes by the login
    expect(req.headers['x-on-behalf-of']).toBeUndefined();
  }
  expect(new Set(sent.map((r) => r.headers.authorization)).size).toBe(ACTIONS.length);
});

test('without a signing key there is no computer', () => {
  expect(fleetFrom({ FLEET_LOGIN: 'flisk-bot' }, recorder().f)).toBeNull();
});

test('the bot has no practice mark at fleet, so a practice token of its key is refused', async () => {
  const token = await signServiceJwt({ iss: 'bot', kid: KID, aud: FLEET, login: 'practice-0123456789ab', githubId: undefined, action: 'pod_run', why: 'person', mode: 'practice' }, priv, Date.now() / 1000);
  const callers = { bot: { keys: { [KID]: pub }, actions: ACTIONS, why: ['person'] } };
  const refused = await verifyServiceJwt(token, { callers, aud: FLEET, action: 'pod_run', now: Date.now() / 1000 }).catch((e: { reason: string }) => e);
  expect(refused).toMatchObject({ reason: 'practice' });
});
