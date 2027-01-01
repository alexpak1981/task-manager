import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const source = await readFile(new URL('../static/speech.js', import.meta.url), 'utf8');

// A stand-in recognizer, installed before the module looks for one.
const sessions = [];
globalThis.SpeechRecognition = class {
  constructor() { sessions.push(this); }
  start() {}
  abort() { this.aborted = true; }
  hear(...pieces) { this.onresult({ results: pieces.map((transcript) => [{ transcript }]) }); }
};
const { joinResults, listen, takeSentences } = await import(`data:text/javascript,${encodeURIComponent(source)}`);

test('joins separate results and drops repeated ones', () => {
  assert.equal(joinResults(['저는 커피를', ' 좋아해요']), '저는 커피를 좋아해요');
  assert.equal(joinResults(['저는', '저는 커피를', '저는 커피를 좋아해요']), '저는 커피를 좋아해요');
  assert.equal(joinResults(['', ' ']), '');
});

test('splits finished sentences out of a stream', () => {
  assert.deepEqual(takeSentences('안녕하세요! 오늘 뭐 했어요? 저는'), [['안녕하세요!', '오늘 뭐 했어요?'], ' 저는']);
  assert.deepEqual(takeSentences('3.5점이에요.'), [[], '3.5점이에요.']);
});

test('sends after a pause and keeps words across recognition restarts', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const done = [];
  listen({ pauseMs: 2000, onText() {}, onDone: (x) => done.push(x), onFail: assert.fail });
  const first = sessions.at(-1);
  first.hear('저는');
  t.mock.timers.tick(1000);
  first.onend();
  t.mock.timers.tick(200);
  const second = sessions.at(-1);
  assert.notEqual(second, first);
  second.hear('학생이에요');
  t.mock.timers.tick(1999);
  assert.deepEqual(done, []);
  t.mock.timers.tick(1);
  assert.deepEqual(done, ['저는 학생이에요']);
  assert.ok(second.aborted);
});

test('gives up when sessions keep dying, and reports a blocked microphone', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const failed = [];
  const start = () => listen({ pauseMs: 2000, onText() {}, onDone: assert.fail, onFail: (x) => failed.push(x) });
  start();
  for (let i = 0; i < 5; i += 1) { sessions.at(-1).onend(); t.mock.timers.tick(200); }
  start();
  sessions.at(-1).onerror({ error: 'not-allowed' });
  assert.deepEqual(failed, ['stopped', 'blocked']);
});
