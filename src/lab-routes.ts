// The HTTP side of a lab. Who is asking comes from ONE thing only: a service token from chat (ADR 0127, 0129) that names the
// person (sub) and the one action of the route. No token, a bad token, a practice token, a person who is not the owner:
// the answer is the same 404, so nobody learns which labs exist. Without `auth` the routes are closed for everyone.
import { serviceJwtOf, verifyServiceJwt } from './service-jwt.js';
import { answerQuestion, labView, log, newLab, type Lab } from './lab';
import type { Checkpoint } from './jobs';
import type { BotStore } from './stores';

export interface LabAuth {
  /** The caller list with its public keys (callersWithKeys). */
  callers: Record<string, unknown>;
  /** This service's own origin: the audience of the token. */
  aud: string;
}
export interface LabDeps {
  auth?: LabAuth;
  store: BotStore;
  queue: <T>(id: string, op: () => Promise<T>) => Promise<T>;
}

/** What chat may do here, as the caller list of this service. flisk-sh/secrets puts the public key FS1_PUB_CHAT_<time> in. */
export const LAB_CALLERS = { chat: { actions: ['lab_start', 'lab_read', 'lab_answer', 'lab_stop'], why: ['person'] } };

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const closed = () => reply(404, { error: 'not_found' });

/** null: not a lab path. */
export async function labRoute(req: Request, url: URL, d: LabDeps): Promise<Response | null> {
  const m = /^\/api\/labs\/([^/]+)(?:\/(answer|stop))?$/.exec(url.pathname);
  if (!m) return null;
  const [, id, sub] = m;
  const action = req.method === 'POST' && !sub ? 'lab_start' : req.method === 'GET' && !sub ? 'lab_read' : req.method === 'POST' && sub === 'answer' ? 'lab_answer' : req.method === 'POST' && sub === 'stop' ? 'lab_stop' : '';
  if (!action || !ID.test(id) || !d.auth) return closed();
  let who: { login: string; githubId?: number };
  try {
    const token = serviceJwtOf(req);
    if (!token) return closed();
    const v = await verifyServiceJwt(token, { callers: d.auth.callers, aud: d.auth.aud, action, now: Date.now() / 1000 });
    if (v.mode || v.iss !== 'chat') return closed(); // a practice session has no person to own a lab
    who = { login: v.login.toLowerCase(), githubId: v.githubId };
  } catch {
    return closed();
  }
  let body: any = {};
  if (req.method === 'POST') {
    try {
      const raw = await req.text();
      if (raw.length > 32_000) return reply(400, { error: 'too_large' });
      body = raw ? JSON.parse(raw) : {};
    } catch {
      return reply(400, { error: 'invalid_json' });
    }
    if (body === null || typeof body !== 'object' || Array.isArray(body)) return reply(400, { error: 'invalid_json' });
  }
  const sessionId = `lab-${id}`;
  return d.queue(sessionId, async () => {
    const c: Checkpoint = await d.store.load(sessionId);
    if (action === 'lab_start') {
      if (c.lab) return c.lab.owner === who.login ? reply(200, labView(id, c.lab)) : closed(); // the same start twice is the same lab
      const lab = newLab(who.login, who.githubId, body);
      if (typeof lab === 'string') return reply(400, { error: lab });
      c.lab = lab;
      c.title = lab.title;
      await d.store.save(c);
      return reply(201, labView(id, lab));
    }
    const lab: Lab | undefined = c.lab;
    // Not the owner is the same answer as no such lab. The id is compared too, when both sides have one: a login can pass on.
    if (!lab || lab.owner !== who.login || (lab.ownerId && who.githubId && lab.ownerId !== who.githubId)) return closed();
    if (action === 'lab_read') return reply(200, labView(id, lab));
    if (action === 'lab_answer') {
      const bad = answerQuestion(lab, String(body.question ?? ''), body);
      if (bad) return reply(bad === 'already answered' || bad === 'the lab has ended' ? 409 : 400, { error: bad });
      await d.store.save(c);
      return reply(200, labView(id, lab));
    }
    if (lab.state !== 'stopped') {
      lab.stopRequested = true;
      log(lab, 'The owner asked to stop.');
      await d.store.save(c);
    }
    return reply(202, labView(id, lab));
  });
}
