import { Voice, canListen, koreanVoices, listen, onVoices, takeSentences, unlockVoice } from './speech.js';

const { levels, styles, scenes } = window.CONFIG;
const $ = (id) => document.getElementById(id);
const voice = new Voice();

/* ---------- Saved on this device ---------- */

const KEY = 'korean-call';
const saved = { level: 'beginner', style: 'polite', scene: 'chat', voice: '', english: true, notes: [], calls: [] };
try { Object.assign(saved, JSON.parse(localStorage.getItem(KEY)) || {}); } catch { /* start fresh */ }
if (!levels[saved.level]) saved.level = 'beginner';
if (!styles[saved.style]) saved.style = 'polite';
if (!scenes[saved.scene]) saved.scene = 'chat';
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private mode or full */ }
}

/* ---------- Small helpers ---------- */

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const ko = (tag, text, props = {}) => el(tag, { textContent: text, lang: 'ko', ...props });
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
const show = (screen) => { document.body.dataset.screen = screen; window.scrollTo(0, 0); };

async function post(path, data, signal) {
  let response;
  try {
    response = await fetch(path, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error('The app server is not responding. Check that it is running.');
  }
  if (!response.ok) {
    const details = await response.json().catch(() => ({}));
    throw new Error(details.error || 'Something went wrong. Try again.');
  }
  return response;
}

function problem(id, message, retry) {
  const box = $(id);
  box.hidden = !message;
  box.querySelector('span').textContent = message || '';
  box.querySelector('button').hidden = !retry;
  box.querySelector('button').onclick = retry || null;
}

/* ---------- Home ---------- */

function choices(id, name, options, label) {
  for (const [key, option] of Object.entries(options)) {
    const input = el('input', { type: 'radio', name, value: key, checked: saved[name] === key });
    input.onchange = () => { saved[name] = key; save(); };
    $(id).append(el('label', {}, input, ...label(option)));
  }
}
choices('scenes', 'scene', scenes, (s) => [ko('b', s.ko), el('small', { textContent: `${s.en}. ${s.goal}.` })]);
choices('levels', 'level', levels, (l) => [el('b', { textContent: l.name }), el('small', { textContent: l.blurb })]);
choices('styles', 'style', styles, (s) => [ko('b', s.name), el('small', { textContent: s.blurb })]);

function drawSupport() {
  const voices = koreanVoices();
  const gaps = [];
  if (!canListen) gaps.push('This browser cannot recognize speech, so you type your replies. Use Chrome, Edge, or Safari to speak.');
  if (!voices.length) gaps.push('No Korean voice found, so Kkami is silent. Add one in your system’s text-to-speech settings, or use Chrome.');
  $('support').textContent = gaps.join(' ');
  $('support').hidden = !gaps.length;
  $('voice-row').hidden = voices.length < 2;
  $('voice').replaceChildren(...voices.map((v) => el('option', { value: v.name, textContent: v.name })));
  if (voices.some((v) => v.name === saved.voice)) $('voice').value = saved.voice;
  voice.name = $('voice').value;
}
$('voice').onchange = () => {
  saved.voice = voice.name = $('voice').value;
  save();
  voice.cancel();
  voice.say('안녕하세요? 저는 까미예요.');
};
onVoices(drawSupport);
setTimeout(drawSupport, 600); // The voice list often arrives after load.

function drawHome() {
  $('notes-box').hidden = !saved.notes.length;
  $('notes').replaceChildren(...saved.notes.map((note) => {
    const forget = el('button', { type: 'button', textContent: 'Forget', ariaLabel: `Forget: ${note}` });
    forget.onclick = () => { saved.notes = saved.notes.filter((n) => n !== note); save(); drawHome(); };
    return el('li', {}, el('div', { textContent: note }), forget);
  }));
  $('past-box').hidden = !saved.calls.length;
  $('past').replaceChildren(...saved.calls.map((past) => {
    const open = el('button', { type: 'button', textContent: 'Review' });
    open.onclick = () => openReview(past);
    const when = new Date(past.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    return el('li', {}, el('div', {}, scenes[past.scene]?.en || 'Call',
      el('small', { textContent: `${when}, ${clock(past.seconds)}` })), open);
  }));
  show('home');
}

/* ---------- Call ---------- */

let call = null;

const STATUS = {
  thinking: 'Kkami is thinking…',
  speaking: 'Kkami is talking. Tap the microphone to cut in.',
  listening: 'Your turn. Kkami replies when you pause.',
  typing: 'Your turn. Type your reply.',
  paused: 'Microphone off. Tap it to talk.',
};
function setState(state) {
  document.body.dataset.state = state;
  $('status').textContent = STATUS[state] || '';
}
const state = () => document.body.dataset.state;
const context = () => ({ level: call.level, style: call.style, scene: call.scene, turns: call.turns.map(({ who, text }) => ({ who, text })) });
const rate = () => levels[call.level].rate;

async function startCall() {
  const mine = {
    level: saved.level, style: saved.style, scene: saved.scene, turns: [],
    at: Date.now(), seconds: 0, typing: !canListen, ears: null, reply: null,
  };
  call = mine;
  unlockVoice();
  show('call');
  $('timer').textContent = '0:00';
  $('mic').hidden = !canListen;
  clearCaption();
  setTyping(mine.typing);
  setState('thinking');
  mine.ticker = setInterval(() => {
    mine.seconds = Math.round((Date.now() - mine.at) / 1000);
    $('timer').textContent = clock(mine.seconds);
  }, 1000);
  // Ask for the microphone now, while the tap is fresh, rather than in the middle of the chat.
  if (canListen && navigator.mediaDevices) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
    } catch {
      if (call === mine) { setTyping(true); problem('problem', HEARING.blocked); }
    }
  }
  if (call === mine) partnerTurn(Boolean(mine.typing && canListen));
}

function clearCaption() {
  for (const id of ['line', 'english', 'heard']) $(id).textContent = '';
  $('words').replaceChildren();
  $('hints').hidden = true;
  problem('problem');
}

/** Get the partner's next line, speaking each sentence as soon as it arrives. */
async function partnerTurn(keepNotice = false) {
  const mine = call;
  const reply = { text: '', abort: new AbortController(), complete: false };
  mine.reply = reply;
  const notice = keepNotice ? $('problem').querySelector('span').textContent : '';
  const heard = $('heard').textContent;
  clearCaption();
  $('heard').textContent = heard;
  if (notice) problem('problem', notice);
  setState('thinking');
  const live = () => call === mine && mine.reply === reply;
  const say = (sentence) => {
    setState('speaking');
    voice.say(sentence, rate());
  };
  let unspoken = '';
  try {
    const response = await post('/api/reply', { ...context(), notes: saved.notes }, reply.abort.signal);
    await readLines(response, (event) => {
      if (!live()) return;
      if (event.error) throw new Error(event.error);
      if (event.done) { reply.complete = true; return; }
      reply.text += event.text;
      unspoken += event.text;
      $('line').textContent = reply.text.trim();
      const [sentences, rest] = takeSentences(unspoken);
      sentences.forEach(say);
      unspoken = rest;
    });
    if (!live()) return;
    if (!reply.complete) throw new Error('The connection dropped. Try again.');
  } catch (error) {
    if (!live()) return;
    voice.cancel();
    mine.reply = null;
    setState('paused');
    $('status').textContent = '';
    problem('problem', error.message, () => partnerTurn());
    return;
  }
  if (unspoken.trim()) say(unspoken.trim());
  const turn = { who: 'partner', text: reply.text.trim() };
  mine.turns.push(turn);
  if (saved.english) translate(turn);
  await voice.chain;
  if (!live()) return;
  mine.reply = null;
  learnerTurn();
}

async function readLines(response, onEvent) {
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split('\n');
    buffer = lines.pop();
    lines.filter(Boolean).forEach((l) => onEvent(JSON.parse(l)));
  }
}

const HEARING = {
  blocked: 'The microphone is blocked. Type your replies, or allow the microphone in your browser’s site settings and call again.',
  'no-mic': 'No microphone found. Connect one, or type your replies.',
  network: 'Speech recognition cannot reach its service. Check your connection, or type your replies.',
  'no-korean': 'This browser cannot recognize Korean. Type your replies, or use Chrome.',
  stopped: 'Speech recognition keeps stopping. Tap the microphone to try again, or type your replies.',
};

function learnerTurn() {
  const mine = call;
  mine.ears?.stop();
  mine.ears = null;
  $('heard').textContent = '';
  if (mine.typing) {
    setState('typing');
    $('typed-text').focus();
    return;
  }
  setState('listening');
  mine.ears = listen({
    pauseMs: levels[mine.level].pause_ms,
    onText: (text) => { $('heard').textContent = text; },
    onDone: (text) => { mine.ears = null; if (call === mine) send(text); },
    onFail: (reason) => {
      if (call !== mine) return;
      mine.ears = null;
      problem('problem', HEARING[reason]);
      setTyping(true);
      setState('typing');
    },
  });
}

function send(text) {
  const words = text.trim();
  if (!words) { setState('paused'); return; }
  $('heard').textContent = words;
  call.turns.push({ who: 'me', text: words });
  partnerTurn();
}

/** Stop the partner mid-line. Keep what was already said so the conversation stays consistent. */
function interrupt() {
  const { reply } = call;
  call.reply = null;
  voice.cancel();
  if (reply && !reply.complete) {
    reply.abort.abort();
    if (reply.text.trim()) call.turns.push({ who: 'partner', text: reply.text.trim() });
  }
}

const lastLine = () => call?.turns.findLast((t) => t.who === 'partner');
const myTurn = () => call && !call.reply && lastLine() && call.turns.at(-1).who === 'partner';

/** Say something outside the conversation, with the microphone off so it does not hear itself. */
async function aside(text, speed) {
  const mine = call;
  if (mine.reply?.complete) interrupt();
  if (!myTurn()) return;
  mine.ears?.stop();
  mine.ears = null;
  voice.cancel();
  const token = (mine.aside = {});
  setState('speaking');
  await voice.say(text, speed);
  if (call === mine && mine.aside === token && !mine.reply && state() === 'speaking') learnerTurn();
}

async function translate(turn) {
  const mine = call;
  const isLatest = () => call === mine && lastLine() === turn && saved.english && $('line').textContent === turn.text;
  if (!turn.translation) {
    if (isLatest()) $('english').textContent = 'Translating…';
    try {
      turn.translation = await (await post('/api/translate', { text: turn.text })).json();
    } catch (error) {
      if (isLatest()) $('english').textContent = error.message;
      return;
    }
  }
  if (!isLatest()) return;
  $('english').textContent = turn.translation.english;
  $('words').replaceChildren(...turn.translation.words.map((w) => el('li', {},
    ko('b', w.korean), el('span', { textContent: w.romanization }), el('span', { textContent: w.english }))));
}

async function getHints() {
  if (!myTurn()) return;
  const mine = call;
  const turn = lastLine();
  const box = $('hints');
  box.hidden = false;
  box.replaceChildren(el('li', { textContent: 'Finding something to say…' }));
  try {
    const { suggestions } = await (await post('/api/hint', context())).json();
    if (call !== mine || lastLine() !== turn) return;
    box.replaceChildren(...suggestions.map((s) => {
      const play = el('button', { type: 'button', textContent: 'Listen', ariaLabel: `Listen to ${s.korean}` });
      play.onclick = () => aside(s.korean, 0.8);
      return el('li', {}, el('div', {}, ko('b', s.korean),
        el('small', { textContent: s.romanization }), el('small', { textContent: s.english })), play);
    }));
    box.scrollIntoView({ block: 'nearest' });
  } catch (error) {
    if (call === mine) box.replaceChildren(el('li', { textContent: error.message }));
  }
}

function setTyping(on) {
  call.typing = on;
  $('typed').hidden = !on;
  $('keys').setAttribute('aria-pressed', on);
  $('keys').hidden = !canListen;
}

function hangUp() {
  const mine = call;
  interrupt();
  mine.ears?.stop();
  clearInterval(mine.ticker);
  call = null;
  setState('idle');
  if (!mine.turns.some((t) => t.who === 'me')) { drawHome(); return; }
  const record = {
    at: mine.at, seconds: mine.seconds, level: mine.level, style: mine.style, scene: mine.scene,
    turns: mine.turns.map(({ who, text }) => ({ who, text })), review: null,
  };
  saved.calls = [record, ...saved.calls].slice(0, 30);
  save();
  openReview(record);
}

$('setup').onsubmit = (event) => { event.preventDefault(); voice.cancel(); startCall(); };
$('hangup').onclick = hangUp;
$('again').onclick = () => lastLine() && aside(lastLine().text, rate());
$('slow').onclick = () => lastLine() && aside(lastLine().text, 0.6);
$('hint').onclick = getHints;
$('show-en').onclick = () => {
  saved.english = !saved.english;
  save();
  drawEnglishToggle();
  $('english').textContent = '';
  $('words').replaceChildren();
  if (saved.english && lastLine() && $('line').textContent === lastLine().text) translate(lastLine());
};
const drawEnglishToggle = () => $('show-en').setAttribute('aria-pressed', saved.english);
drawEnglishToggle();

$('mic').onclick = () => {
  if (state() === 'listening') {
    if ($('heard').textContent) call.ears.finish();
    else { call.ears.stop(); call.ears = null; setState('paused'); }
    return;
  }
  if (state() === 'thinking') return;
  if (!call.turns.length && !call.reply?.text) return; // The opening line failed; only a retry helps.
  if (!call.reply && call.turns.at(-1)?.who === 'me') return;
  interrupt();
  problem('problem');
  setTyping(false);
  learnerTurn();
};
$('keys').onclick = () => {
  setTyping(!call.typing);
  if (myTurn()) { voice.cancel(); learnerTurn(); }
};
$('typed-text').onkeydown = (event) => {
  // Enter also confirms a syllable in Korean input methods.
  if (event.key === 'Enter' && (event.isComposing || event.keyCode === 229)) event.preventDefault();
};
$('typed').onsubmit = (event) => {
  event.preventDefault();
  const text = $('typed-text').value;
  if (!text.trim() || state() === 'thinking') return;
  if (call.reply) interrupt();
  if (!myTurn()) return;
  voice.cancel();
  $('typed-text').value = '';
  send(text);
};

/* ---------- Review ---------- */

let shown = null;

function listenButton(text) {
  const button = el('button', { type: 'button', textContent: 'Listen', ariaLabel: `Listen to ${text}` });
  button.onclick = () => { voice.cancel(); voice.say(text, 0.85); };
  return button;
}

async function openReview(record) {
  shown = record;
  show('review');
  $('review-title').textContent = 'How your call went';
  $('review-meta').textContent = `${scenes[record.scene]?.en || 'Call'}, ${clock(record.seconds)}`;
  $('script').replaceChildren(...record.turns.map((t) => el('li', { className: t.who },
    el('b', { textContent: t.who === 'me' ? 'You' : 'Kkami' }), ko('span', t.text))));
  problem('review-problem');
  if (!record.review) {
    $('review').replaceChildren(el('p', { textContent: 'Reading through your call…' }));
    try {
      const { level, style, scene, turns } = record;
      record.review = await (await post('/api/review', { level, style, scene, turns })).json();
    } catch (error) {
      if (shown !== record) return;
      $('review').replaceChildren();
      problem('review-problem', error.message, () => openReview(record));
      return;
    }
    saved.notes = [...new Set([...saved.notes, ...record.review.remember])].slice(-12);
    save();
    if (shown !== record) return;
  }
  const { summary, corrections, phrases, remember } = record.review;
  const parts = [el('p', { textContent: summary }), el('h2', { textContent: 'Say it better' })];
  if (!corrections.length) parts.push(el('p', { textContent: 'Nothing to fix this time.' }));
  for (const c of corrections) {
    parts.push(el('div', { className: 'fix' },
      el('p', {}, ko('s', c.said)),
      el('p', { className: 'better' }, ko('span', c.better), listenButton(c.better)),
      el('p', { textContent: c.why })));
  }
  if (phrases.length) {
    parts.push(el('h2', { textContent: 'Say these again' }), el('ul', { className: 'rows' }, ...phrases.map((p) =>
      el('li', {}, el('div', {}, ko('b', p.korean), el('small', { textContent: p.english })), listenButton(p.korean)))));
  }
  if (remember.length) {
    parts.push(el('h2', { textContent: 'Kkami will remember' }),
      el('ul', { className: 'rows' }, ...remember.map((r) => el('li', { textContent: r }))));
  }
  $('review').replaceChildren(...parts);
}

$('home').onclick = () => { shown = null; voice.cancel(); drawHome(); };
$('call-again').onclick = () => {
  Object.assign(saved, { scene: shown.scene, level: shown.level, style: shown.style });
  save();
  for (const name of ['scene', 'level', 'style']) {
    const input = document.querySelector(`input[name=${name}][value=${saved[name]}]`);
    if (input) input.checked = true;
  }
  shown = null;
  voice.cancel();
  startCall();
};

drawHome();
