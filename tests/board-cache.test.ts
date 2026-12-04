import { expect, test } from 'bun:test';
import worker from '../src/worker';

const db = { prepare: () => ({ bind: () => ({ first: async () => null, all: async () => ({ results: [] }), run: async () => ({}) }) }) };
const envFor = (jobsUrl = 'https://jobs.test') => ({ DB: db, JOBS_URL: jobsUrl }) as never;

test('GET / sends an etag and no-cache instead of no-store', async () => {
  const res = await worker.fetch(new Request('https://bot.flisk.si/'), envFor());
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('no-cache');
  expect(res.headers.get('etag')).toMatch(/^"[0-9a-f]+"$/);
});

test('GET / with matching If-None-Match returns 304 and empty body', async () => {
  const env = envFor();
  const first = await worker.fetch(new Request('https://bot.flisk.si/'), env);
  const etag = first.headers.get('etag')!;
  const second = await worker.fetch(new Request('https://bot.flisk.si/', { headers: { 'if-none-match': etag } }), env);
  expect(second.status).toBe(304);
  expect(await second.text()).toBe('');
});

test('different boardUrl produces a different etag', async () => {
  const a = await worker.fetch(new Request('https://bot.flisk.si/'), envFor('https://jobs.a.test'));
  const b = await worker.fetch(new Request('https://bot.flisk.si/'), envFor('https://jobs.b.test'));
  expect(a.headers.get('etag')).not.toBe(b.headers.get('etag'));
});

test('job result pages keep cache-control: no-store', async () => {
  const res = await worker.fetch(new Request('https://bot.flisk.si/result/missing'), envFor());
  expect(res.headers.get('cache-control')).toBe('no-store');
});
