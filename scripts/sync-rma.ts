// Copies the real Run My Agents board page into the bot, so bot.flisk.si is that board (animated faces, feed, the lot)
// and not a lookalike. Nothing is duplicated by hand: this writes one generated file from the run-my-agents checkout.
//   bun scripts/sync-rma.ts [path to run-my-agents]     default: ../run-my-agents
// Re-run it after the board page changes in run-my-agents, then commit src/rma.generated.ts.
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fliskSansPage } from './flisk-sans';

const root = resolve(process.argv[2] || join(import.meta.dir, '..', '..', 'run-my-agents'));
const app = join(root, 'services', 'app');
const { PAGE: SOURCE_PAGE } = await import(join(app, 'board', 'src', 'page.ts'));
// three.js (MIT) is served from public/vendor/three, not from cdnjs, so the board page asks no other host for it.
const PAGE = fliskSansPage((SOURCE_PAGE as string)
  .replaceAll('https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js', '/vendor/three/three-r128.min.js')
  .replace('from cdnjs the first', 'from this site the first'));
const { GEIST_MONO } = await import(join(app, 'board', 'src', 'fonts.generated.ts'));
const { AGENTS } = await import(join(app, 'web', 'src', 'avatars.ts'));

const faces = Object.fromEntries(AGENTS.map((a: any) => [a.role, { shape: a.shape, eyes: a.eyes, color: a.color, extra: a.extra }]));
const sha = (await Bun.$`git -C ${root} rev-parse --short HEAD`.text()).trim();
const out = join(import.meta.dir, '..', 'src', 'rma.generated.ts');
writeFileSync(
  out,
  `// Written by scripts/sync-rma.ts from flisk-sh/run-my-agents@${sha}. Do not edit.\n` +
    `export const PAGE = ${JSON.stringify(PAGE)};\n` +
    `export const FONTS: Record<string, string> = ${JSON.stringify({ 'geist-mono.woff2': GEIST_MONO })};\n` +
    `export const FACES: Record<string, { shape: string; eyes: string; color: string; extra?: string }> = ${JSON.stringify(faces)};\n`,
);
console.log('wrote', out, `(${Math.round(PAGE.length / 1024)} KB page, run-my-agents@${sha})`);
