import { expect, test } from 'bun:test';
import worker from '../src/worker';

const db = { prepare: () => ({ bind: () => ({ first: async () => null, all: async () => ({ results: [] }), run: async () => ({}) }) }) };
const env = { DB: db, JOBS_URL: 'https://jobs.test' } as never;
const call = (path: string, body?: string) => worker.fetch(new Request(`https://bot.flisk.si${path}`, body === undefined ? undefined : { method: 'POST', body }), env);

test('a board page call with an odd body is a 400, not a crash', async () => {
  for (const path of ['/api/send', '/api/new', '/api/delete']) {
    for (const body of ['', '{', 'null', '1', '[]']) {
      expect([path, body, (await call(path, body)).status]).toEqual([path, body, 400]);
    }
  }
});

test('a value that cannot be turned into text does not crash a board page call', async () => {
  for (const path of ['/api/send', '/api/new', '/api/delete']) {
    expect((await call(path, '{"text":{"toString":1},"id":{"toString":1}}')).status).toBeLessThan(500);
  }
});

test('a font name that every object has is a 404', async () => {
  for (const name of ['constructor', 'toString', '__proto__']) expect((await call(`/fonts/${name}`)).status).toBe(404);
});
