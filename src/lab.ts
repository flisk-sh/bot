// A lab: a job that lives for hours or days and can WAIT FOR THE PERSON (chat ADR 0015, connectors ADR 0148).
// It is one session "lab-<id>" in the same Store as the board jobs, saved after every step. The rules of the lab are
// plain code here, so no worker, no model and no caller can get around them:
//   - only the person answers a question (answerQuestion); the worker never sees the lab, only a copy of it;
//   - a licence or terms is never accepted by the job, and a value marked "teacher" is never picked by it;
//   - "not decided" is set only when the person says so;
//   - the job is "done" only when no required file is missing, otherwise it is "partly done" and names the file.
import { runTask, type Computer, type Model } from './brain';
import type { Checkpoint, Store } from './jobs';

export type LabState = 'running' | 'waiting' | 'done' | 'partly' | 'stopped';
export const LAB_TERMINAL: LabState[] = ['done', 'partly', 'stopped'];
export const QUESTION_KINDS = ['account', 'licence', 'value', 'action'] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

export interface Question {
  id: string;
  kind: QuestionKind;
  /** One sentence. */
  text: string;
  /** 2 to 4 buttons. The first one is the "yes". No options: free text. */
  options: string[];
  /** For a value: who has to decide it. "teacher" values are never picked by the AI. */
  decider?: 'person' | 'teacher';
  status: 'open' | 'answered' | 'not_decided';
  answer?: { choice?: string; text?: string; at: string };
}
export interface Point {
  id: string;
  text: string;
  required: boolean;
}
export interface LabStep {
  id: string;
  text: string;
  /** Question ids that must be answered before this step starts. */
  needs: string[];
  /** Points this step finishes when it works. */
  points: string[];
  status?: 'done' | 'skipped' | 'failed';
  tries: number;
}
export interface LabFile {
  name: string;
  required: boolean;
  /** A link, set when the worker has handed the file over. */
  url?: string;
}
export interface Lab {
  title: string;
  owner: string;
  ownerId?: number;
  state: LabState;
  points: Point[];
  questions: Question[];
  steps: LabStep[];
  files: LabFile[];
  /** What the AI decided on its own, by point. */
  decided: { point: string; what: string }[];
  done: string[];
  log: { at: string; text: string }[];
  /** The computer of this lab, only while a step runs. */
  pod?: string;
  stopRequested?: boolean;
  check?: { point: string; status: 'done' | 'not done' | 'decided by the AI'; note?: string }[];
  missing?: string[];
  note?: string;
}

export interface StartInput {
  title?: unknown;
  points?: unknown;
  questions?: unknown;
  steps?: unknown;
  files?: unknown;
}

export interface StepContext {
  /** A copy: changing it changes nothing. */
  lab: Readonly<Lab>;
  step: LabStep;
  /** Called at once when a computer starts (id) or is gone (null), so a crash leaves a record to clean up. */
  setPod(id: string | null): Promise<void>;
}
export interface StepOutcome {
  /** What was done, one line each. Shown in the log and checked against the hard rules. */
  actions?: string[];
  files?: { name: string; url: string }[];
  /** Things the AI decided by itself, for the note. */
  decided?: { point?: string; what: string }[];
  /** The step needs the person: a new question. */
  ask?: Omit<Question, 'id' | 'status' | 'answer'>;
  /** The step did not work. */
  fail?: string;
}
/** Does the work of one step. The real one is below; the tests use a fake. */
export interface LabWorker {
  step(ctx: StepContext): Promise<StepOutcome>;
  /** Deletes the computer. Throws when it could not. */
  stop(pod: string): Promise<void>;
}

const now = () => new Date().toISOString();
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim().length > 0 && v.length <= max ? v.trim() : null);
const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) && v.length <= max ? v : []);
const MAX_LOG = 400;

export const log = (lab: Lab, text: string) => {
  lab.log.push({ at: now(), text: text.slice(0, 500) });
  if (lab.log.length > MAX_LOG) lab.log.splice(0, lab.log.length - MAX_LOG);
};

/** A question of the rules: one sentence, 2 to 4 buttons or free text, buttons required for a licence or an action. */
export function checkQuestion(q: any): string | null {
  if (!QUESTION_KINDS.includes(q?.kind)) return 'a question needs a kind: account, licence, value or action';
  const text = str(q.text, 200);
  if (!text || /[\r\n]/.test(text)) return 'a question is one sentence of up to 200 characters';
  const options = q.options === undefined ? [] : q.options;
  if (!Array.isArray(options) || options.some((o) => !str(o, 60))) return 'buttons are short texts';
  if (options.length === 1 || options.length > 4) return 'a question has 2 to 4 buttons, or none for free text';
  if ((q.kind === 'licence' || q.kind === 'action') && options.length < 2) return 'a licence or an action is a yes/no question with buttons';
  if (q.kind === 'value' && q.decider !== undefined && q.decider !== 'person' && q.decider !== 'teacher') return 'decider is person or teacher';
  return null;
}

const cleanQuestion = (q: any, id: string): Question => ({ id, kind: q.kind, text: q.text.trim(), options: (q.options ?? []).map((o: string) => o.trim()), ...(q.kind === 'value' ? { decider: q.decider ?? 'person' } : {}), status: 'open' });

/** Makes a lab from what chat sent. Every question is known here, before any work. Returns an error text when it is not valid. */
export function newLab(owner: string, ownerId: number | undefined, input: StartInput): Lab | string {
  const title = str(input.title, 120);
  if (!title) return 'title is required';
  const points = list(input.points, 40).map((p: any, i) => ({ id: `p${i + 1}`, text: str(p?.text, 300), required: p?.required !== false }));
  if (!points.length || points.some((p) => !p.text)) return 'points: 1 to 40, each with text';
  const questions: Question[] = [];
  for (const [i, q] of list(input.questions, 30).entries()) {
    const bad = checkQuestion(q);
    if (bad) return `question ${i + 1}: ${bad}`;
    questions.push(cleanQuestion(q, `q${i + 1}`));
  }
  const steps: LabStep[] = [];
  for (const [i, s] of list(input.steps, 60).entries() as Iterable<[number, any]>) {
    const text = str(s?.text, 300);
    const needs = list(s?.needs, 10) as string[];
    const covers = list(s?.points, 40) as string[];
    if (!text) return `step ${i + 1}: text is required`;
    if (needs.some((n) => !questions.some((q) => q.id === n))) return `step ${i + 1}: needs a question that does not exist`;
    if (covers.some((p) => !points.some((x) => x.id === p))) return `step ${i + 1}: names a point that does not exist`;
    steps.push({ id: `s${i + 1}`, text, needs, points: covers, tries: 0 });
  }
  if (!steps.length) return 'steps: 1 to 60, each with text';
  const files = list(input.files, 30).map((f: any) => ({ name: str(f?.name, 120), required: f?.required !== false }));
  if (files.some((f) => !f.name)) return 'files: each needs a name';
  const lab: Lab = { title, owner: owner.toLowerCase(), ...(ownerId ? { ownerId } : {}), state: 'running', points: points as Point[], questions, steps, files: files as LabFile[], decided: [], done: [], log: [] };
  log(lab, `Lab started for ${lab.owner}: ${points.length} points, ${questions.length} questions, ${steps.length} steps.`);
  return lab;
}

const POSITIVE = (q: Question) => q.status === 'answered' && (q.kind === 'account' || q.kind === 'value' || q.answer?.choice === q.options[0]);

/**
 * The ONLY place a question is answered, and only the person's own request reaches it. "Not decided" is for a value and
 * only here. Returns an error text, or null when the answer was taken.
 */
export function answerQuestion(lab: Lab, qid: string, body: { choice?: unknown; text?: unknown; notDecided?: unknown }): string | null {
  const q = lab.questions.find((x) => x.id === qid);
  if (!q) return 'no such question';
  if (q.status !== 'open') return 'already answered';
  if (LAB_TERMINAL.includes(lab.state)) return 'the lab has ended';
  if (body.notDecided === true) {
    if (q.kind !== 'value') return 'only a value can be left not decided';
    q.status = 'not_decided';
    q.answer = { at: now() };
    log(lab, `The person left "${q.text}" not decided.`);
    return null;
  }
  if (q.options.length) {
    if (typeof body.choice !== 'string' || !q.options.includes(body.choice)) return 'choose one of the buttons';
    q.answer = { choice: body.choice, at: now() };
  } else {
    const text = str(body.text, 500);
    if (!text) return 'write an answer (up to 500 characters)';
    q.answer = { text, at: now() };
  }
  q.status = 'answered';
  log(lab, `The person answered "${q.text}": ${q.answer.choice ?? 'a text (kept in the lab)'}`);
  return null;
}

// What the job never does, whoever asks. The worker lists what it did; one such line drops the whole step.
const TERMS = /\b(accept(ed|s|ing)?|agree(d|s)?|click(ed)? (on )?(accept|agree|i agree)|check(ed)? the box)\b[^.]{0,60}\b(terms|licen[cs]e|eula|conditions|policy)\b|\b(terms|licen[cs]e|eula)\b[^.]{0,40}\b(accepted|agreed)\b/i;
const SECRET = /\b(type|typed|enter|entered|fill|filled|paste|pasted)\b[^.]{0,40}\b(password|passcode|one-time code|2fa)\b/i;
export const refusedAction = (a: string) => (TERMS.test(a) ? 'accepting terms or a licence is for the person' : SECRET.test(a) ? 'passwords are for the person' : '');

const OUTCOME_KEYS = ['actions', 'files', 'decided', 'ask', 'fail'];

/** One step of the lab: at most one worker call. True when something changed (the caller saves). */
export async function advanceLab(c: Checkpoint, worker: LabWorker, store: Store): Promise<boolean> {
  const lab = c.lab;
  if (!lab || LAB_TERMINAL.includes(lab.state)) return false;
  const save = async () => void (await store.save(c));
  const release = async (): Promise<boolean> => {
    if (!lab.pod) return true;
    try {
      await worker.stop(lab.pod);
      lab.pod = undefined;
      return true;
    } catch (e) {
      log(lab, `Could not delete the computer yet, I will try again: ${(e as Error).message}`);
      return false;
    }
  };
  const finish = async (state: LabState) => {
    lab.state = state;
    lab.note = buildNote(lab);
    await save();
    return true;
  };

  if (lab.stopRequested) {
    if (!(await release())) return save().then(() => true);
    log(lab, 'Stopped by the owner. The computer is deleted.');
    return finish('stopped');
  }

  const step = lab.steps.find((s) => !s.status);
  if (!step) {
    if (!(await release())) return save().then(() => true);
    lab.check = finalCheck(lab);
    lab.missing = lab.files.filter((f) => f.required && !f.url).map((f) => f.name);
    const partly = !!lab.missing.length || lab.check.some((l, i) => lab.points[i].required && l.status === 'not done');
    log(lab, partly ? `Partly done.${lab.missing.length ? ` Missing required file: ${lab.missing.join(', ')}.` : ''}` : 'Done.');
    return finish(partly ? 'partly' : 'done');
  }

  const open = step.needs.map((n) => lab.questions.find((q) => q.id === n)!).filter((q) => q.status === 'open');
  if (open.length) {
    // Waiting costs nothing: no model call, no computer. Nothing changes on the next pass either.
    if (lab.state === 'waiting' && !lab.pod) return false;
    if (!(await release())) return save().then(() => true);
    lab.state = 'waiting';
    log(lab, `Waiting for the person: ${open.map((q) => q.text).join(' | ')}`);
    await save();
    return true;
  }
  const blocked = step.needs.map((n) => lab.questions.find((q) => q.id === n)!).find((q) => !POSITIVE(q) && !(q.kind === 'value' && q.status === 'not_decided'));
  if (blocked) {
    step.status = 'skipped';
    log(lab, `Skipped step "${step.text}": the answer to "${blocked.text}" does not allow it.`);
    await save();
    return true;
  }

  // A computer that is still written here belongs to a step that broke off. It goes first, or the next one would be written over it.
  if (!(await release())) return save().then(() => true);
  lab.state = 'running';
  const copy = structuredClone(lab);
  let out: StepOutcome;
  try {
    out = (await worker.step({ lab: copy, step: structuredClone(step), setPod: async (id) => { lab.pod = id ?? undefined; await save(); } })) ?? {};
  } catch (e) {
    out = { fail: (e as Error).message };
  }
  const extra = Object.keys(out).filter((k) => !OUTCOME_KEYS.includes(k));
  if (extra.length) log(lab, `Ignored what the worker sent outside its job: ${extra.join(', ')}. Only the person answers a question.`);
  const bad = (out.actions ?? []).map(refusedAction).find(Boolean);
  if (bad) {
    out = { fail: `refused: ${bad}` };
    log(lab, `Refused a step of the worker: ${bad}. The step's result is dropped.`);
  }
  for (const a of out.actions ?? []) log(lab, `Did: ${a}`);

  if (out.ask && !bad) {
    const why = checkQuestion(out.ask);
    if (why) out = { fail: `the worker asked a bad question: ${why}` };
    else {
      const q = cleanQuestion(out.ask, `q${lab.questions.length + 1}`);
      lab.questions.push(q);
      step.needs.push(q.id);
      log(lab, `New question for the person: ${q.text}`);
      return finish2(lab, save);
    }
  }
  if (out.fail) {
    step.tries++;
    log(lab, `Step "${step.text}" did not work (try ${step.tries} of 3): ${out.fail}`);
    if (step.tries >= 3) {
      step.status = 'failed';
      log(lab, `Gave up on step "${step.text}".`);
    }
    return finish2(lab, save);
  }
  for (const f of out.files ?? []) {
    const spec = lab.files.find((x) => x.name === f?.name);
    if (spec && typeof f.url === 'string' && /^https:\/\/\S{1,500}$/.test(f.url)) {
      spec.url = f.url;
      log(lab, `File handed over: ${spec.name}`);
    }
  }
  for (const d of out.decided ?? []) {
    if (typeof d?.what !== 'string' || (d as any).question !== undefined) {
      log(lab, 'Refused a decision that touched a question: the person answers questions, not the AI.');
      continue;
    }
    lab.decided.push({ point: d.point ?? '', what: d.what.slice(0, 300) });
    log(lab, `Decided by the AI: ${d.what.slice(0, 200)}`);
  }
  step.status = 'done';
  for (const p of step.points) if (!lab.done.includes(p)) lab.done.push(p);
  log(lab, `Step done: ${step.text}`);
  return finish2(lab, save);
}
const finish2 = async (_lab: Lab, save: () => Promise<void>) => (await save(), true);

/** One line per point. A point behind a teacher value that is not decided is never "done". */
export function finalCheck(lab: Lab): NonNullable<Lab['check']> {
  return lab.points.map((p) => {
    const steps = lab.steps.filter((s) => s.points.includes(p.id));
    const undecided = steps.some((s) => s.needs.some((n) => lab.questions.find((q) => q.id === n)?.status === 'not_decided'));
    if (!lab.done.includes(p.id)) return { point: p.text, status: 'not done' as const, ...(undecided ? { note: 'a value is not decided' } : {}) };
    if (undecided) return { point: p.text, status: 'not done' as const, note: 'a value is not decided' };
    if (lab.decided.some((d) => d.point === p.id)) return { point: p.text, status: 'decided by the AI' as const };
    return { point: p.text, status: 'done' as const };
  });
}

/** "What the AI did and what it decided", built from the log and the lab. No model. */
export function buildNote(lab: Lab): string {
  const lines = [`What the AI did and what it decided: ${lab.title}`, `Result: ${lab.state === 'done' ? 'done' : lab.state === 'partly' ? 'partly done' : lab.state}.`, ''];
  lines.push('Done by the AI:', ...lab.log.filter((l) => l.text.startsWith('Did:') || l.text.startsWith('Step done:') || l.text.startsWith('File handed')).map((l) => `- ${l.text}`), '');
  lines.push('Decided by the AI:', ...(lab.decided.length ? lab.decided.map((d) => `- ${d.what}`) : ['- nothing']), '');
  lines.push('Answered by the person:', ...lab.questions.filter((q) => q.status === 'answered').map((q) => `- ${q.text} ${q.answer?.choice ?? '(a written answer)'}`), '');
  const nd = lab.questions.filter((q) => q.status === 'not_decided');
  lines.push('Left not decided (the person said so):', ...(nd.length ? nd.map((q) => `- ${q.text}`) : ['- nothing']), '');
  const refused = lab.log.filter((l) => l.text.startsWith('Refused') || l.text.startsWith('Skipped') || l.text.startsWith('Gave up'));
  if (refused.length) lines.push('Refused or not done:', ...refused.map((l) => `- ${l.text}`), '');
  if (lab.check) lines.push('Points:', ...lab.check.map((l) => `- ${l.status}: ${l.point}${l.note ? ` (${l.note})` : ''}`));
  if (lab.missing?.length) lines.push('', `Missing required files: ${lab.missing.join(', ')}`);
  return lines.join('\n');
}

/** What the person (and chat) may see. */
export function labView(id: string, lab: Lab) {
  const { owner: _o, ownerId: _i, pod: _p, ...rest } = lab;
  return { id, ...rest, note: lab.note ?? buildNote(lab), open: lab.questions.filter((q) => q.status === 'open') };
}

/**
 * One pass over the labs. A waiting or ended lab costs one read and no call. At most `max` labs do a step.
 */
export async function labTick(store: Store, worker: LabWorker, queue: (id: string, op: () => Promise<void>) => Promise<void>, max = 2): Promise<number> {
  let worked = 0;
  for (const { sessionId } of await store.list()) {
    if (!sessionId.startsWith('lab-') || worked >= max) continue;
    await queue(sessionId, async () => {
      const c = await store.load(sessionId);
      if (!c.lab || LAB_TERMINAL.includes(c.lab.state)) return;
      if (await advanceLab(c, worker, store)) worked++;
    });
  }
  return worked;
}

/**
 * The real worker: one step is one small task for the model on a fresh computer from fleet (what brain.ts already has).
 * The computer is deleted when the task ends. First version: it does not collect files yet, so a lab that needs a
 * required file ends as "partly done" and says which one.
 */
export function fleetLabWorker(model: Model, computer: Computer): LabWorker {
  return {
    async step(ctx) {
      const answered = ctx.lab.questions.filter((q) => q.status !== 'open').map((q) => `- ${q.text} ${q.answer?.choice ?? q.answer?.text ?? 'not decided'}`);
      const task = [
        `Lab: ${ctx.lab.title}`,
        `Do only this step: ${ctx.step.text}`,
        answered.length ? `The person has answered:\n${answered.join('\n')}` : '',
        'Never accept terms or a licence, never type a password, never choose a value the teacher must agree. If you cannot do the step without that, give it back.',
      ].filter(Boolean).join('\n');
      const r = await runTask({ task, model, computer, job: true, maxActions: 5, onPod: ctx.setPod });
      if (r.cannot) return { fail: r.cannot };
      if (r.error) return { fail: r.text };
      return { actions: r.steps.map((s) => `${s.kind} ${s.what}`.slice(0, 200)) };
    },
    async stop(pod) {
      const r = await computer.stop(pod);
      if (r.error && r.status !== 404) throw new Error(r.error);
    },
  };
}
