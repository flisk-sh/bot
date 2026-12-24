import { beforeAll, expect, test } from 'bun:test';
import { createBot } from '../src/app';
import { LAB_CALLERS } from '../src/lab-routes';
import { d1Store, type BotStore } from '../src/stores';
import { callersWithKeys, signServiceJwt } from '../src/service-jwt.js';
import type { Checkpoint } from '../src/jobs';

const KID = '202612240900';
const AUD = 'https://bot.flisk.si';
let priv: string;
let pub: string;
beforeAll(async () => {
  const p = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
  const text = async (format: 'pkcs8' | 'raw', key: CryptoKey) => Buffer.from((await crypto.subtle.exportKey(format, key)) as ArrayBuffer).toString('base64url');
  [priv, pub] = await Promise.all([text('pkcs8', p.privateKey), text('raw', p.publicKey)]);
});

function mem(): BotStore & { rows: Map<string, Checkpoint> } {
  const rows = new Map<string, Checkpoint>();
  const sum = (id: string) => ({ sessionId: id, lastActivity: new Date().toISOString(), checkpointBytes: 1 });
  return {
    rows,
    ready: () => true,
    load: (id) => structuredClone(rows.get(id) ?? { sessionId: id, messages: [] }),
    save: (c) => void rows.set(c.sessionId, structuredClone(c)),
    delete: (id) => void rows.delete(id),
    list: () => [...rows.keys()].map(sum),
    recent: () => [...rows].map(([id, c]) => ({ ...sum(id), c })),
    sweep: () => 0,
    readKey: () => null,
    writeKey: () => {},
    readUsage: () => null,
    writeUsage: () => {},
  };
}
const bot = (store = mem(), withAuth = true) => ({ store, b: createBot({ name: 'Bot', boardUrl: AUD, jobsUrl: '', lab: withAuth ? { callers: callersWithKeys(LAB_CALLERS, { [`FS1_PUB_CHAT_${KID}`]: pub }), aud: AUD } : undefined }, store) });
const token = (login: string, action: string, over: Record<string, unknown> = {}) => signServiceJwt({ iss: 'chat', kid: KID, aud: AUD, login, githubId: null, action, why: 'person', ...over }, priv, Date.now() / 1000);
async function call(b: ReturnType<typeof bot>['b'], method: string, path: string, who: string | null, action: string, body?: unknown, over: Record<string, unknown> = {}) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (who) headers.authorization = `Bearer ${await token(who, action, over)}`;
  return b.handle(new Request(`${AUD}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
}
const start = {
  title: 'Task 14',
  points: [{ text: 'Plan' }],
  questions: [{ kind: 'licence', text: 'Do you accept the licence yourself?', options: ['Yes', 'No'] }],
  steps: [{ text: 'Install', needs: ['q1'], points: ['p1'] }],
  files: [{ name: 'house.pln' }],
};

test('the routes are closed (404) without the auth setting, even with a good token', async () => {
  const { b } = bot(mem(), false);
  expect((await call(b, 'POST', '/api/labs/a1', 'pat', 'lab_start', start)).status).toBe(404);
});

test('closed for no token, a token for another action, another audience, or a wrong caller', async () => {
  const { b } = bot();
  expect((await call(b, 'POST', '/api/labs/a1', null, '', start)).status).toBe(404);
  expect((await call(b, 'POST', '/api/labs/a1', 'pat', 'lab_read', start)).status).toBe(404); // a read token cannot start
  expect((await call(b, 'POST', '/api/labs/a1', 'pat', 'lab_start', start, { aud: 'https://evil.example' })).status).toBe(404);
  expect((await call(b, 'POST', '/api/labs/a1', 'pat', 'lab_start', start, { iss: 'ship' })).status).toBe(404);
  const bearerOnly = await b.handle(new Request(`${AUD}/api/labs/a1`, { headers: { authorization: 'Bearer not-a-token' } }));
  expect(bearerOnly.status).toBe(404);
  expect((await call(b, 'GET', '/api/labs/a1', 'pat', 'lab_read')).status).toBe(404); // nothing was ever made
});

test('the signed-in person starts, reads, answers and stops; nobody else can even tell it exists', async () => {
  const { b, store } = bot();
  const made = await call(b, 'POST', '/api/labs/a1', 'Pat', 'lab_start', start);
  expect(made.status).toBe(201);
  expect((await call(b, 'POST', '/api/labs/a1', 'pat', 'lab_start', start)).status).toBe(200); // the same start twice: the same lab
  expect((await call(b, 'POST', '/api/labs/a1', 'sam', 'lab_start', start)).status).toBe(404);
  const view: any = await (await call(b, 'GET', '/api/labs/a1', 'pat', 'lab_read')).json();
  expect(view.state).toBe('running');
  expect(view.open).toHaveLength(1);
  expect(view.owner).toBeUndefined();
  expect(view.pod).toBeUndefined();
  for (const [m, p, a, body] of [['GET', '/api/labs/a1', 'lab_read'], ['POST', '/api/labs/a1/answer', 'lab_answer', { question: 'q1', choice: 'Yes' }], ['POST', '/api/labs/a1/stop', 'lab_stop']] as const)
    expect((await call(b, m, p, 'sam', a, body)).status).toBe(404);
  expect(store.rows.get('lab-a1')!.lab!.questions[0].status).toBe('open');
  expect((await call(b, 'POST', '/api/labs/a1/answer', 'pat', 'lab_answer', { question: 'q1', choice: 'Maybe' })).status).toBe(400);
  expect((await call(b, 'POST', '/api/labs/a1/answer', 'pat', 'lab_answer', { question: 'q1', choice: 'Yes' })).status).toBe(200);
  expect((await call(b, 'POST', '/api/labs/a1/answer', 'pat', 'lab_answer', { question: 'q1', choice: 'No' })).status).toBe(409); // once
  expect((await call(b, 'POST', '/api/labs/a1/stop', 'pat', 'lab_stop')).status).toBe(202);
  expect(store.rows.get('lab-a1')!.lab!.stopRequested).toBe(true);
});

test('the same login with a different GitHub id is not the owner', async () => {
  const { b } = bot();
  await call(b, 'POST', '/api/labs/a2', 'pat', 'lab_start', start, { githubId: 11 });
  expect((await call(b, 'GET', '/api/labs/a2', 'pat', 'lab_read', undefined, { githubId: 12 })).status).toBe(404);
  expect((await call(b, 'GET', '/api/labs/a2', 'pat', 'lab_read', undefined, { githubId: 11 })).status).toBe(200);
});

test('a lab never shows on the public routes, and they cannot touch it', async () => {
  const { b, store } = bot();
  await call(b, 'POST', '/api/labs/a3', 'pat', 'lab_start', start);
  const get = (p: string, init?: RequestInit) => b.handle(new Request(`${AUD}${p}`, init));
  expect((await get('/session?id=lab-a3')).status).toBe(404);
  expect((await get('/session', { method: 'DELETE', headers: { 'x-session-id': 'lab-a3' } })).status).toBe(404);
  expect((await get('/turn', { method: 'POST', headers: { 'x-session-id': 'lab-a3' }, body: '{"input":"hi"}' })).status).toBe(404);
  expect((await get('/api/delete', { method: 'POST', body: '{"id":"lab-a3"}' })).status).toBe(404);
  expect((await get('/api/send', { method: 'POST', body: '{"id":"lab-a3","text":"hi"}' })).status).toBe(400);
  expect(JSON.stringify(await (await get('/sessions')).json())).not.toContain('lab-a3');
  expect(JSON.stringify(await (await get('/api/sessions')).json())).not.toContain('Task 14');
  expect(store.rows.has('lab-a3')).toBe(true);
});

test('the idle sweep of the database never removes a lab', async () => {
  const sql: string[] = [];
  const db = { prepare: (s: string) => (sql.push(s), { bind: () => ({ first: async () => null, all: async () => ({ results: [] }), run: async () => ({ meta: {} }) }) }) };
  await d1Store(db as any).sweep(Date.now(), () => false);
  expect(sql.find((s) => s.includes('SELECT id FROM sessions'))).toContain("NOT LIKE 'lab-%'");
});
