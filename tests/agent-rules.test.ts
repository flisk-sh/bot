// The mail rules of the agents (ADR 0001). The domain also has rules of its owner: they must survive everything.
import { expect, test } from 'bun:test';
import { DATABASE, plan, report, type Rule, run, WORKER } from '../scripts/agent-rules';
import { AGENTS } from '../src/agents';

const mara = AGENTS[0];
const hex = (n: number) => n.toString(16).padStart(32, '0');
const rule = (value: string, worker = WORKER, id = 1): Rule => ({ id: hex(id), enabled: true, matchers: [{ type: 'literal', field: 'to', value }], actions: [{ type: 'worker', value: [worker] }] });
const OTHERS: Rule[] = [
  { id: hex(90), enabled: true, matchers: [{ type: 'literal', field: 'to', value: 'hello@flisk.si' }], actions: [{ type: 'forward', value: ['owner@example.com'] }] },
  rule('abcdefghijklmnopqrstuvwxyz@mail.flisk.si', 'flisk-connectors', 91),
  rule('something@flisk.si', WORKER, 92),
  { id: hex(93), enabled: true, matchers: [{ type: 'all' }], actions: [{ type: 'worker', value: [WORKER] }] },
];

function cloudflare(rules: Rule[]) {
  let next = 100;
  const f = (async (url: string, init: RequestInit) => {
    const u = new URL(url);
    const ok = (result: unknown) => Response.json({ success: true, result });
    if (u.pathname.endsWith('/zones')) return ok([{ id: hex(5) }]);
    if (init.method === 'POST') { rules.push({ id: hex(next++), ...JSON.parse(String(init.body)) }); return ok({}); }
    if (init.method === 'DELETE') { rules.splice(rules.findIndex((r) => r.id === u.pathname.split('/').at(-1)), 1); return ok({}); }
    const page = Number(u.searchParams.get('page'));
    return ok(rules.slice((page - 1) * 50, page * 50));
  }) as unknown as typeof fetch;
  return { rules, go: (agents = AGENTS) => run({ token: 'test', f, say: () => {}, agents }) };
}

test('the first run makes the rule, the second changes nothing, and an agent that is switched off loses it', async () => {
  // 60 rules, so the second page is read too
  const cf = cloudflare([...OTHERS, ...Array.from({ length: 60 }, (_, i) => rule(`x${i}@flisk.si`, 'other', 200 + i))]);
  const before = [...cf.rules];
  await cf.go();
  expect(cf.rules.slice(before.length).map((r) => r.matchers![0].value)).toEqual(AGENTS.map((a) => a.address));
  const after = structuredClone(cf.rules);
  await cf.go();
  expect(cf.rules).toEqual(after);
  await cf.go(AGENTS.map((a) => ({ ...a, enabled: false })));
  expect(cf.rules).toEqual(before);
});

test('the report has counts only, and a report that fails does not fail the deploy', async () => {
  expect(report([])).toBe('agent mail: none yet');
  const said = report([{ k: 'agent-mail:2026-12-26:all', v: '2' }, { k: 'agent-mail:2026-12-26:ended:answered', v: '1' }, { k: 'agent-mail:2026-12-26:from:abc123', v: '2' }]);
  expect(said).toBe('agent mail 2026-12-26: people 1, asked the model 2, answered 1');
  expect(report([{ k: 'agent-mail:2026-12-26:ended:reply-refused:E_FIELD_MISSING', v: '1' }])).toBe('agent mail 2026-12-26: people 0, reply-refused 1 (E_FIELD_MISSING)');
  const lines: string[] = [];
  const f = (async (url: string) => (url.includes('/d1/') ? new Response('no', { status: 403 }) : Response.json({ success: true, result: url.includes('/zones?') ? [{ id: hex(5), account: { id: hex(6) } }] : [] }))) as unknown as typeof fetch;
  await run({ token: 'test', f, say: (l) => lines.push(l), agents: [] });
  expect(lines[1]).toContain('could not be read');
});

test("somebody else's rule with an agent's address stops the run and is not touched", async () => {
  const cf = cloudflare([rule(mara.address, 'other')]);
  await expect(cf.go()).rejects.toThrow('already has');
  expect(cf.rules).toHaveLength(1);
});

test('a rule somebody switched off is made again', () => {
  const p = plan([{ ...rule(mara.address), enabled: false }], [mara]);
  expect([p.add, p.drop.length]).toEqual([[mara.address], 1]);
});

test('a refusal of Cloudflare is an error, so the deploy turns red', async () => {
  const f = (async () => Response.json({ success: false, errors: [{ message: 'Authentication error' }] }, { status: 403 })) as unknown as typeof fetch;
  await expect(run({ token: 'test', f, say: () => {} })).rejects.toThrow('Authentication error');
});

test('the deploy runs it, for the Worker of wrangler.toml, and leaves the rules out of Wrangler', async () => {
  const read = (p: string) => Bun.file(new URL(p, import.meta.url)).text();
  expect(await read('../.github/workflows/deploy.yml')).toContain('after_deploy: bun scripts/agent-rules.ts');
  const toml = Bun.TOML.parse(await read('../wrangler.toml')) as { name: string; addresses?: unknown; d1_databases: { database_id: string }[] };
  expect(toml.d1_databases[0].database_id).toBe(DATABASE);
  expect(toml.name).toBe(WORKER);
  expect(toml.addresses).toBeUndefined();
});
