// Flisk Traces keeps the first string of a logged error, so the error's message has to be in it.
import { test, expect } from 'bun:test';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileStore } from '../src/file-store';

test('a checkpoint that cannot be deleted is logged with the message of the error', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bot-log-'));
  mkdirSync(join(dir, 's1.json')); // a folder where the file should be, so the delete fails
  const lines: unknown[][] = [];
  const write = console.error;
  console.error = (...args: unknown[]) => void lines.push(args);
  try {
    fileStore(dir).delete('s1');
  } finally {
    console.error = write;
    rmSync(dir, { recursive: true, force: true });
  }
  expect(String(lines[0]?.[0])).toMatch(/^\[agent\] delete checkpoint failed: Error: E\w+/);
});
