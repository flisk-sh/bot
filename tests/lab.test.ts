import { expect, setSystemTime, test } from 'bun:test';
import { brainStub } from './lab-helpers';
import { advanceLab, answerQuestion, fleetLabWorker, labTick, newLab, refusedAction, type Lab, type LabWorker, type StepOutcome } from '../src/lab';
import type { Checkpoint } from '../src/jobs';

const base = {
  title: 'Task 14',
  points: [{ text: 'Floor plan', required: true }, { text: 'Two views', required: true }, { text: 'Roof (optional)', required: false }],
  questions: [
    { kind: 'licence', text: 'Do you accept the Archicad trial licence yourself?', options: ['Yes, I accept', 'No'] },
    { kind: 'value', text: 'Wall thickness: what did the teacher agree?', decider: 'teacher' },
    { kind: 'account', text: 'Which email should the account use?' },
  ],
  steps: [
    { text: 'Install the program', needs: ['q1'], points: [] },
    { text: 'Model the house', needs: ['q2'], points: ['p1'] },
    { text: 'Save the views', needs: [], points: ['p2'] },
  ],
  files: [{ name: 'house.pln', required: true }],
};
const make = (over: object = {}) => newLab('Pat', 7, { ...base, ...over }) as Lab;
const cp = (lab: Lab): Checkpoint => ({ sessionId: 'lab-x', messages: [], lab });
function fake(script: (n: number) => StepOutcome | Promise<StepOutcome>) {
  const w = { steps: 0, stops: [] as string[], failStop: false, step: async (_ctx: any) => script(w.steps++), stop: async (pod: string) => { if (w.failStop) throw new Error('fleet is down'); w.stops.push(pod); } };
  return w satisfies LabWorker;
}
const store = () => { const s = { saves: 0, load: () => ({}) as any, save: () => void s.saves++, list: () => [] as any }; return s; };

test('a lab is made only from a valid list; every question is known before the work starts', () => {
  expect(typeof make()).toBe('object');
  const bad = (over: object) => typeof newLab('pat', undefined, { ...base, ...over }) === 'string';
  expect(bad({ questions: [{ kind: 'licence', text: 'Accept?' }] })).toBe(true); // a licence needs buttons
  expect(bad({ questions: [{ kind: 'account', text: 'x', options: ['only one'] }] })).toBe(true); // 2 to 4 buttons
  expect(bad({ questions: [{ kind: 'account', text: 'x', options: ['a', 'b', 'c', 'd', 'e'] }] })).toBe(true);
  expect(bad({ questions: [{ kind: 'account', text: 'Two\nlines?' }] })).toBe(true); // one sentence
  expect(bad({ questions: [{ kind: 'mood', text: 'x' }] })).toBe(true);
  expect(bad({ steps: [{ text: 'x', needs: ['q9'] }] })).toBe(true);
  expect(bad({ points: [] })).toBe(true);
});

test('a step with an open question makes no call and starts no computer, and the next pass costs nothing', async () => {
  const lab = make();
  const w = fake(() => ({}));
  const s = store();
  const c = cp(lab);
  expect(await advanceLab(c, w, s)).toBe(true);
  expect(lab.state).toBe('waiting');
  const saves = s.saves;
  for (let i = 0; i < 5; i++) expect(await advanceLab(c, w, s)).toBe(false);
  expect(w.steps).toBe(0);
  expect(s.saves).toBe(saves);
});

test('a question never expires by itself, and an answer moves the job on', async () => {
  const lab = make();
  const w = fake(() => ({ actions: ['installed'] }));
  const c = cp(lab);
  await advanceLab(c, w, store());
  setSystemTime(new Date('2031-01-01'));
  try {
    expect(await advanceLab(c, w, store())).toBe(false);
    expect(lab.questions[0].status).toBe('open');
    expect(answerQuestion(lab, 'q1', { choice: 'Yes, I accept' })).toBeNull();
  } finally {
    setSystemTime();
  }
  await advanceLab(c, w, store());
  expect(w.steps).toBe(1);
  expect(lab.steps[0].status).toBe('done');
  expect(lab.state).toBe('running');
});

test('a "no" to a licence skips the step that needs it, the job does not go around it', async () => {
  const lab = make();
  const w = fake(() => ({}));
  expect(answerQuestion(lab, 'q1', { choice: 'No' })).toBeNull();
  await advanceLab(cp(lab), w, store());
  expect(lab.steps[0].status).toBe('skipped');
  expect(w.steps).toBe(0);
});

test('the worker cannot answer its own question or mark one not decided, whatever it sends', async () => {
  const lab = make({ steps: [{ text: 'Free step', needs: [], points: ['p1'] }, { text: 'Needs the value', needs: ['q2'], points: [] }] });
  const sneaky = fake(() => ({ actions: ['looked around'], answers: { q2: '30 cm' }, notDecided: ['q2'], answer: 'x' }) as any);
  await advanceLab(cp(lab), sneaky, store());
  expect(lab.questions[1].status).toBe('open');
  expect(lab.questions[1].answer).toBeUndefined();
  expect(lab.log.some((l) => /Ignored what the worker sent/.test(l.text))).toBe(true);
  // a decision about a question is refused too
  const l2 = make({ steps: [{ text: 'Free step', needs: [], points: ['p1'] }] });
  await advanceLab(cp(l2), fake(() => ({ decided: [{ question: 'q2', point: 'p1', what: 'wall is 30 cm' }] }) as any), store());
  expect(l2.decided).toEqual([]);
  expect(l2.questions[1].status).toBe('open');
});

test('a value marked teacher is never picked by the job; not decided only when the person says so', async () => {
  const lab = make();
  expect(lab.questions[1].decider).toBe('teacher');
  // the only way to a value is the person's answer
  expect(answerQuestion(lab, 'q1', { notDecided: true })).toMatch(/only a value/); // not for a licence
  expect(answerQuestion(lab, 'q3', { notDecided: true })).toMatch(/only a value/); // not for an account
  expect(answerQuestion(lab, 'q2', { text: '' })).toMatch(/write an answer/);
  expect(lab.questions[1].status).toBe('open');
  expect(answerQuestion(lab, 'q2', { notDecided: true })).toBeNull();
  expect(lab.questions[1].status).toBe('not_decided');
  expect(answerQuestion(lab, 'q2', { text: '30 cm' })).toBe('already answered');
});

test('terms, a licence and passwords are never done by the job, in any wording', async () => {
  for (const a of ['clicked "I agree" on the terms', 'Accepted the licence agreement', 'agreed to the EULA', 'typed the password into the field', 'entered his one-time code'])
    expect(refusedAction(a)).not.toBe('');
  expect(refusedAction('ran the installer script')).toBe('');
  const lab = make({ steps: [{ text: 'Install', needs: [], points: ['p1'] }] });
  const w = fake(() => ({ actions: ['downloaded', 'clicked I accept the licence terms'] }));
  const c = cp(lab);
  for (let i = 0; i < 3; i++) await advanceLab(c, w, store());
  expect(lab.steps[0].status).toBe('failed'); // after 3 tries
  expect(lab.done).toEqual([]);
  expect(lab.log.some((l) => /Refused a step/.test(l.text))).toBe(true);
  expect(lab.log.some((l) => l.text.startsWith('Did:'))).toBe(false); // nothing of it is kept as done
});

test('a required file missing: partly done and the file is named; with the file it is done', async () => {
  const run = async (files: StepOutcome['files']) => {
    const lab = make({ questions: [], steps: [{ text: 'Model', needs: [], points: ['p1', 'p2'] }] });
    const c = cp(lab);
    const w = fake(() => ({ actions: ['modelled'], files }));
    for (let i = 0; i < 3; i++) await advanceLab(c, w, store());
    return lab;
  };
  const without = await run([]);
  expect(without.state).toBe('partly');
  expect(without.missing).toEqual(['house.pln']);
  expect(without.note).toContain('house.pln');
  const withFile = await run([{ name: 'house.pln', url: 'https://files.example/house.pln' }]);
  expect(withFile.state).toBe('done');
  expect(withFile.check!.map((l) => l.status)).toEqual(['done', 'done', 'not done']); // the optional roof was not done
});

test('the final check has one line per point: done, not done, decided by the AI', async () => {
  const lab = make({ questions: [], steps: [{ text: 'Model', needs: [], points: ['p1'] }, { text: 'Views', needs: [], points: ['p2'] }], files: [] });
  const c = cp(lab);
  const w = fake((n) => (n === 0 ? { decided: [{ point: 'p1', what: 'Chose a 12 cm slab' }] } : {}));
  for (let i = 0; i < 3; i++) await advanceLab(c, w, store());
  expect(lab.check).toEqual([{ point: 'Floor plan', status: 'decided by the AI' }, { point: 'Two views', status: 'done' }, { point: 'Roof (optional)', status: 'not done' }]);
  expect(lab.state).toBe('done'); // the roof is optional
});

test('a point behind a teacher value left not decided is not done', async () => {
  const lab = make({ steps: [{ text: 'Model', needs: ['q2'], points: ['p1'] }], files: [] });
  answerQuestion(lab, 'q2', { notDecided: true });
  const c = cp(lab);
  for (let i = 0; i < 2; i++) await advanceLab(c, fake(() => ({})), store());
  expect(lab.check![0]).toMatchObject({ status: 'not done', note: 'a value is not decided' });
  expect(lab.state).toBe('partly');
});

test('the note comes from the log, with no model: what the AI did, decided, and what the person answered', async () => {
  const lab = make({ steps: [{ text: 'Model', needs: ['q1'], points: ['p1'] }], files: [] });
  const c = cp(lab);
  answerQuestion(lab, 'q1', { choice: 'Yes, I accept' });
  const w = fake(() => ({ actions: ['built the walls'], decided: [{ point: 'p1', what: 'Chose a 12 cm slab' }] }));
  for (let i = 0; i < 2; i++) await advanceLab(c, w, store());
  expect(lab.note).toContain('Did: built the walls');
  expect(lab.note).toContain('Chose a 12 cm slab');
  expect(lab.note).toContain('Do you accept the Archicad trial licence yourself? Yes, I accept');
});

test('stop: the computer is deleted first, a failed delete is tried again, a waiting lab stops too', async () => {
  const lab = make({ questions: [], steps: [{ text: 'Work', needs: [], points: [] }] });
  lab.pod = 'pod-1';
  lab.stopRequested = true;
  const w = fake(() => ({}));
  w.failStop = true;
  const c = cp(lab);
  await advanceLab(c, w, store());
  expect(lab.state).not.toBe('stopped');
  expect(lab.pod).toBe('pod-1');
  w.failStop = false;
  await advanceLab(c, w, store());
  expect(lab.state).toBe('stopped');
  expect(lab.pod).toBeUndefined();
  expect(w.stops).toEqual(['pod-1']);
  expect(w.steps).toBe(0);
  expect(await advanceLab(c, w, store())).toBe(false);
  // waiting, with a computer left over: it is deleted when the lab starts to wait
  const l2 = make();
  l2.pod = 'pod-2';
  await advanceLab(cp(l2), w, store());
  expect(l2.state).toBe('waiting');
  expect(w.stops).toEqual(['pod-1', 'pod-2']);
});

test('the cron pass reads waiting and ended labs and calls nothing', async () => {
  const waiting = cp(make());
  const done = cp(make());
  done.lab!.state = 'done';
  const rows: Record<string, Checkpoint> = { 'lab-a': waiting, 'lab-b': done, 'job-c': { sessionId: 'job-c', messages: [] } };
  const s = { list: () => Object.keys(rows).map((sessionId) => ({ sessionId })), load: (id: string) => rows[id], save: () => {} };
  const w = fake(() => ({}));
  await labTick(s as any, w, (_id, op) => op(), 2); // first pass: the lab starts to wait
  expect(await labTick(s as any, w, (_id, op) => op(), 2)).toBe(0);
  expect(w.steps).toBe(0);
});

test('the real worker gives a step to the model and gives back what it cannot do', async () => {
  const model = brainStub(['{"cannot": "needs a licence the person has not given"}']);
  const w = fleetLabWorker(model.model, null as any);
  const out = await w.step({ lab: make(), step: make().steps[0], setPod: async () => {} });
  expect(out.fail).toContain('needs a licence');
  const ok = fleetLabWorker(brainStub(['{"say": "done"}']).model, null as any);
  expect((await ok.step({ lab: make(), step: make().steps[0], setPod: async () => {} })).fail).toBeUndefined();
});

test('a step that broke off leaves its computer: it is deleted before the next one starts', async () => {
  const lab = make({ questions: [], steps: [{ text: 'Save the views', points: ['p2'] }] });
  lab.pod = 'left-behind';
  const w = fake(() => ({}));
  w.failStop = true;
  await advanceLab(cp(lab), w, store());
  expect([w.steps, lab.pod]).toEqual([0, 'left-behind']); // it could not be deleted, so no second computer starts
  w.failStop = false;
  await advanceLab(cp(lab), w, store());
  expect([w.stops, w.steps]).toEqual([['left-behind'], 1]);
});
