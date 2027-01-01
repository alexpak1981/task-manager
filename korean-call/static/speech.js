// Browser speech recognition and speech synthesis, wrapped for turn-by-turn conversation.

const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
const synth = globalThis.speechSynthesis;

export const canListen = Boolean(Recognition);
export const canSpeak = Boolean(synth);

/** Join recognition results. Chrome on Android repeats earlier words in each result; drop the repeats. */
export function joinResults(pieces) {
  let text = '';
  for (const piece of pieces) {
    const next = piece.trim();
    if (!next) continue;
    text = !text || next.startsWith(text) ? next : `${text} ${next}`;
  }
  return text;
}

/** Split off the complete sentences in streamed text. Returns [sentences, remainder]. */
export function takeSentences(buffer) {
  const sentences = [];
  let start = 0;
  for (const match of buffer.matchAll(/[.?!…~]+["'”’]?(?=\s)|\n/g)) {
    const end = match.index + match[0].length;
    const sentence = buffer.slice(start, end).trim();
    if (sentence) sentences.push(sentence);
    start = end;
  }
  return [sentences, buffer.slice(start)];
}

/**
 * Listen until the speaker pauses. Recognition sessions end on their own after a while, so this
 * restarts them and carries the text over. Returns {stop, finish}.
 */
export function listen({ pauseMs, onText, onDone, onFail }) {
  let active = true;
  let session = null;
  let carried = '';
  let text = '';
  let silence = 0;
  let quickEnds = 0;

  const stop = () => {
    active = false;
    clearTimeout(silence);
    try { session?.abort(); } catch { /* already stopped */ }
  };
  const finish = () => {
    if (!active) return;
    stop();
    onDone(text);
  };
  const fail = (reason) => {
    if (!active) return;
    stop();
    onFail(reason);
  };

  const open = () => {
    if (!active) return;
    const mine = new Recognition();
    const openedAt = Date.now();
    session = mine;
    mine.lang = 'ko-KR';
    mine.continuous = true;
    mine.interimResults = true;
    mine.onresult = (event) => {
      if (!active || session !== mine) return;
      const heard = joinResults(Array.from(event.results, (r) => r[0].transcript));
      text = [carried, heard].filter(Boolean).join(' ');
      onText(text);
      clearTimeout(silence);
      if (text) silence = setTimeout(finish, pauseMs);
    };
    mine.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') fail('blocked');
      else if (event.error === 'audio-capture') fail('no-mic');
      else if (event.error === 'network') fail('network');
      else if (event.error === 'language-not-supported') fail('no-korean');
    };
    mine.onend = () => {
      if (!active || session !== mine) return;
      carried = text;
      quickEnds = Date.now() - openedAt < 500 ? quickEnds + 1 : 0;
      if (quickEnds >= 5) fail('stopped');
      else setTimeout(open, 200);
    };
    try { mine.start(); } catch { fail('stopped'); }
  };
  open();
  return { stop, finish };
}

/** Korean voices, best first. Browsers load the list late, so call this again on voiceschanged. */
export function koreanVoices() {
  if (!synth) return [];
  const score = (v) => (/natural|premium|enhanced|neural/i.test(v.name) ? 2 : 0) + (/google|yuna|유나/i.test(v.name) ? 1 : 0);
  return synth.getVoices().filter((v) => /^ko([-_]|$)/i.test(v.lang)).sort((a, b) => score(b) - score(a));
}

export const onVoices = (callback) => synth?.addEventListener?.('voiceschanged', callback);

/** Call from a tap: iOS refuses to speak later unless the first utterance starts in one. */
export function unlockVoice() {
  if (synth) synth.speak(new SpeechSynthesisUtterance(' '));
}

export class Voice {
  constructor() {
    this.name = '';
    this.chain = Promise.resolve();
    this.run = 0;
  }

  /** Queue a sentence. Resolves when it has been spoken or cancelled. */
  say(text, rate = 1) {
    const run = this.run;
    this.chain = this.chain.then(() => (run === this.run ? this.#utter(text, rate) : undefined));
    return this.chain;
  }

  #utter(text, rate) {
    const voices = koreanVoices();
    if (!synth || (!voices.length && synth.getVoices().length)) return Promise.resolve();
    return new Promise((resolve) => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'ko-KR';
      utterance.voice = voices.find((v) => v.name === this.name) || voices[0] || null;
      utterance.rate = rate;
      this.current = utterance; // Chrome drops events for utterances that get garbage collected.
      const done = () => { clearTimeout(guard); this.release = null; resolve(); };
      const guard = setTimeout(() => { synth.cancel(); done(); }, 5000 + (text.length * 450) / rate);
      this.release = done;
      utterance.onend = done;
      utterance.onerror = done;
      synth.speak(utterance);
    });
  }

  cancel() {
    this.run += 1;
    synth?.cancel();
    this.release?.();
    this.chain = Promise.resolve();
  }
}
