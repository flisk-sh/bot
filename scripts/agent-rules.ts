// Keeps one Cloudflare mail rule for each agent of src/agents.ts (ADR 0001). The deploy workflow runs it after each deploy.
// It uses the zone's own rules, so the deploy token needs only "Email Routing Rules Write" and "Zone Read" for flisk.si. Wrangler's
// `addresses` line does the same through a call for the whole account, which that token may not make (tried on 2026-12-26).
//
// The domain has rules of its owner and of flisk-connectors. This never changes one: it adds a missing rule, takes away only a
// rule that sends one address of mail.flisk.si to this Worker, and stops when somebody else's rule already has an agent's address.
import { PREFIX } from '../src/agent-mail';
import { AGENTS, type Agent } from '../src/agents';

export const WORKER = 'flisk-bot';
const ZONE = 'flisk.si';
const DOMAIN = '@mail.flisk.si';
export const DATABASE = 'ca854300-719e-4fc3-a0d9-11f7b9c11e73'; // of wrangler.toml; a test keeps the two the same

export interface Rule {
  id?: string;
  enabled?: boolean;
  matchers?: { type: string; field?: string; value?: string }[];
  actions?: { type: string; value?: string[] }[];
}

const addressOf = (r: Rule) => (r.matchers?.length === 1 && r.matchers[0].type === 'literal' && r.matchers[0].field === 'to' ? (r.matchers[0].value ?? '').toLowerCase() : null);
const isOurs = (r: Rule) => r.actions?.length === 1 && r.actions[0].type === 'worker' && r.actions[0].value?.length === 1 && r.actions[0].value[0] === WORKER && !!addressOf(r)?.endsWith(DOMAIN);

export function plan(rules: Rule[], agents: readonly Agent[] = AGENTS): { add: string[]; drop: Rule[] } {
  const want = agents.filter((a) => a.enabled).map((a) => a.address);
  const taken = rules.filter((r) => !isOurs(r) && want.includes(addressOf(r) ?? ''));
  if (taken.length) throw new Error(`somebody else's mail rule already has ${taken.map(addressOf).join(', ')}`);
  const ours = rules.filter(isOurs);
  // A rule that was switched off by hand is made again.
  const live = ours.filter((r) => r.enabled !== false && want.includes(addressOf(r)!));
  return { add: want.filter((w) => !live.some((r) => addressOf(r) === w)), drop: ours.filter((r) => !live.includes(r)) };
}

const idOf = (v: unknown) => {
  if (typeof v !== 'string' || !/^[0-9a-f]{32}$/.test(v)) throw new Error('Cloudflare answered with something that is not an id');
  return v;
};

/** The counters of the agents' mail in words. Counts only: this log is public, and the key of a person's counter is left out. */
export function report(rows: { k: string; v: string }[]): string {
  const days = new Map<string, { people: number; parts: string[] }>();
  for (const { k, v } of rows) {
    const [day, kind, what, why] = k.slice(PREFIX.length).split(':');
    const d = days.get(day) ?? { people: 0, parts: [] };
    days.set(day, d);
    if (kind === 'from') d.people++;
    else if (kind === 'all') d.parts.push(`asked the model ${Number(v)}`);
    else if (kind === 'ended' && /^[a-z-]+$/.test(what ?? '')) d.parts.push(`${what} ${Number(v)}${/^[A-Za-z0-9_ ]{1,170}$/.test(why ?? '') ? ` (${why})` : ''}`);
  }
  return [...days].map(([day, d]) => `agent mail ${day}: people ${d.people}${d.parts.map((p) => `, ${p}`).join('')}`).join('\n') || 'agent mail: none yet';
}

export async function run(o: { token: string; f?: typeof fetch; say?: (s: string) => void; agents?: readonly Agent[] }) {
  const api = async (method: string, path: string, body?: unknown): Promise<any> => {
    const res = await (o.f ?? fetch)(`https://api.cloudflare.com/client/v4${path}`, {
      method,
      headers: { authorization: `Bearer ${o.token}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    if (!res.ok || data.success === false) throw new Error(`${method} mail rules: ${res.status} ${(data.errors ?? []).map((e: { message?: string }) => e.message).join('; ')}`);
    return data.result;
  };
  const zone = (await api('GET', `/zones?name=${ZONE}`))?.[0];
  if (!zone) throw new Error(`the token does not see ${ZONE}`);
  const path = `/zones/${idOf(zone.id)}/email/routing/rules`;
  const rules: Rule[] = [];
  for (let page = 1; ; page++) {
    const got = (await api('GET', `${path}?per_page=50&page=${page}`)) as Rule[];
    rules.push(...got);
    if (got.length < 50) break;
  }
  const { add, drop } = plan(rules, o.agents);
  for (const r of drop) await api('DELETE', `${path}/${idOf(r.id)}`);
  for (const value of add) {
    await api('POST', path, { name: 'Flisk agent (flisk-sh/bot ADR 0001)', enabled: true, matchers: [{ type: 'literal', field: 'to', value }], actions: [{ type: 'worker', value: [WORKER] }] });
  }
  const say = o.say ?? console.log;
  say(`agent mail rules: ${add.length} made, ${drop.length} removed, ${rules.length} on the domain before`);
  // The rules are what the deploy needs; a report that fails is said and does not turn it red.
  try {
    const answer = await api('POST', `/accounts/${idOf(zone.account?.id)}/d1/database/${DATABASE}/query`, { sql: 'SELECT k, v FROM state WHERE k >= ? AND k < ? ORDER BY k', params: [PREFIX, `${PREFIX}~`] });
    say(report(answer[0].results));
  } catch {
    say('::warning::agent mail: the counts could not be read');
  }
}

if (import.meta.main) {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error('No CLOUDFLARE_API_TOKEN');
  await run({ token });
}
