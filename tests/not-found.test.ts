import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { withHeader } from '../src/rma';
import worker from '../src/worker';

const db = { prepare: () => ({ bind: () => ({ first: async () => null, all: async () => ({ results: [] }), run: async () => ({}) }) }) };
const env = { DB: db, JOBS_URL: 'https://jobs.test' } as never;
const get = (path: string, accept: string) => worker.fetch(new Request(`https://bot.flisk.si${path}`, { headers: { accept } }), env);

test('a person at a wrong address gets a 404 page that leads back to the front page', async () => {
  const res = await get('/no-such-page', 'text/html,*/*;q=0.8');
  expect(res.status).toBe(404);
  expect(res.headers.get('content-type')).toContain('text/html');
  expect(await res.text()).toContain('<a href="/">');
});

test('a program at a wrong address, and a wrong API address, still get JSON', async () => {
  for (const [path, accept] of [['/no-such-page', 'application/json'], ['/api/no-such-thing', 'text/html']] as const) {
    const res = await get(path, accept);
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/json');
  }
});

test('the front page has a share image of 1200x630', () => {
  expect(withHeader('<html><head></head><body></body></html>', 'https://jobs.flisk.si')).toContain('<meta property="og:image" content="https://bot.flisk.si/og.png">');
  const png = readFileSync(new URL('../public/og.png', import.meta.url));
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
});
