import { expect, test } from 'bun:test';
import { readChatAnswer } from '../src/chat-answer';

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

test('an answer with text is posted', async () => {
  expect(await readChatAnswer(reply(200, { text: 'Four.', link: 'https://x.test' }))).toEqual({ answer: { text: 'Four.', link: 'https://x.test' } });
});

test('a busy chat, or none at all, stops the pass', async () => {
  expect(await readChatAnswer(null)).toEqual({ stopped: 'chat answered nothing' });
  expect(await readChatAnswer(reply(503, {}))).toEqual({ stopped: 'chat answered 503' });
});

test('an out-of-answers day stops the pass, a per-asker cap or an unreadable question skips the mention', async () => {
  expect(await readChatAnswer(reply(429, { kind: 'day' }))).toEqual({ stopped: 'chat is out of answers today' });
  expect(await readChatAnswer(reply(429, { kind: 'asker' }))).toEqual({ skip: true });
  expect(await readChatAnswer(reply(400, {}))).toEqual({ skip: true });
});

test('a wrong key or an empty answer is about the service: the pass stops', async () => {
  expect(await readChatAnswer(reply(401, {}))).toEqual({ stopped: 'chat answered 401' });
  expect(await readChatAnswer(reply(200, {}))).toEqual({ stopped: 'chat answered 200' });
});
