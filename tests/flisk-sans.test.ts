import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import worker from '../src/worker';

// Flisk Sans is the one typeface of every Flisk site (flisk-sh/flisk-themes, docs/adr/0001): one shared stylesheet, no font file in this repo.
const SHEET = '<link rel="stylesheet" href="https://flisk.si/assets/fonts/flisk-sans.css?v=1">';
const db = { prepare: () => ({ bind: () => ({ first: async () => null, all: async () => ({ results: [] }), run: async () => ({}) }) }) };
const env = { DB: db, JOBS_URL: 'https://jobs.test' } as never;
const get = (path: string) => worker.fetch(new Request(`https://bot.flisk.si${path}`), env);

test('every page kind links the shared stylesheet and the policy lets it and its fonts in', async () => {
  for (const path of ['/', '/computers', '/result/missing']) {
    const res = await get(path);
    const html = await res.text();
    expect(html).toContain(SHEET);
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toMatch(/style-src [^;]*https:\/\/flisk\.si/);
    expect(csp).toMatch(/font-src [^;]*https:\/\/raw\.githubusercontent\.com/);
  }
});

test('the board names Flisk Sans, carries no Geist text font, and keeps the code font', async () => {
  const html = await (await get('/')).text();
  expect(html).toContain('--body:"Flisk Sans"');
  expect(html).not.toContain('"Geist"');
  expect(html).toContain('"Geist Mono"');
  expect((await get('/fonts/geist.woff2')).status).toBe(404);
  expect((await get('/fonts/geist-mono.woff2')).status).toBe(200);
});

test('the privacy page says Flisk Sans loads from GitHub', () => {
  for (const f of ['../PRIVACY.md', '../public/privacy/index.html']) {
    const t = readFileSync(new URL(f, import.meta.url), 'utf8');
    expect(t).toContain('Flisk Sans');
    expect(t).toContain('raw.githubusercontent.com');
    expect(t).toContain('GitHub receives your IP address');
  }
});

test('the intro above the board is Flisk Sans too, and the policy lets the shared bar draw its own fonts', async () => {
  const res = await get('/');
  const html = await res.text();
  expect(html).toContain('id="intro"');
  expect(html).toMatch(/id="intro"[^>]*font:15px\/1\.4 var\(--body,"Flisk Sans"/);
  expect(res.headers.get('content-security-policy')).toMatch(/font-src [^;]*https:\/\/flisk\.si/);
});
