import { beforeAll, expect, test } from 'bun:test';
import { fleetFrom } from '../src/brain';
import { verifyServiceJwt } from '../src/service-jwt.js';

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

test('each fleet call is signed for its own action as the bot login, and carries no shared secret', async () => {
  const { sent, f } = recorder();
  const c = fleetFrom({ [`FS1_KEY_${KID}`]: priv, FLEET_KEY: 'shared', FLEET_LOGIN: 'flisk-bot', FLEET_URL: `${FLEET}/` }, f)!;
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
    expect(req.headers['x-on-behalf-of']).toBeUndefined();
    expect(JSON.stringify(req)).not.toContain('shared');
  }
  expect(new Set(sent.map((r) => r.headers.authorization)).size).toBe(ACTIONS.length);
});

test('without a signing key it uses FLEET_KEY, and with neither there is no computer', async () => {
  const { sent, f } = recorder();
  await fleetFrom({ FLEET_KEY: 'shared', FLEET_LOGIN: 'flisk-bot' }, f)!.stop('p');
  expect(sent[0]!.headers).toMatchObject({ authorization: 'Bearer shared', 'x-on-behalf-of': 'flisk-bot' });
  expect(fleetFrom({ FLEET_LOGIN: 'flisk-bot' }, f)).toBeNull();
});
