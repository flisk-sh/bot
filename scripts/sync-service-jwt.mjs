// src/service-jwt.js is an exact copy of worker/src/service-jwt.js in flisk-sh/connectors (its ADR 0129). Never edit it here.
//   bun scripts/sync-service-jwt.mjs           takes the current version
//   bun scripts/sync-service-jwt.mjs --check   fails when the copy differs (CI)
import { readFileSync, writeFileSync } from 'node:fs';

const SOURCE = 'https://raw.githubusercontent.com/flisk-sh/connectors/main/worker/src/service-jwt.js';
const COPY = new URL('../src/service-jwt.js', import.meta.url);

// GitHub sometimes answers 503 for a moment: three tries before the check fails
let res;
for (let left = 2; ; left--) {
  res = await fetch(SOURCE, { signal: AbortSignal.timeout(20_000) }).catch((e) => { if (!left) throw e; });
  if (res?.ok) break;
  if (!left || (res && res.status < 500)) throw new Error(`flisk-sh/connectors answered ${res.status}`);
  await new Promise((r) => setTimeout(r, 3_000));
}
const source = await res.text();
if (!process.argv.includes('--check')) {
  writeFileSync(COPY, source);
  console.log('src/service-jwt.js is up to date');
} else if (readFileSync(COPY, 'utf8') !== source) {
  console.error('src/service-jwt.js differs from flisk-sh/connectors. Run: bun scripts/sync-service-jwt.mjs');
  process.exit(1);
} else {
  console.log('src/service-jwt.js matches flisk-sh/connectors');
}
