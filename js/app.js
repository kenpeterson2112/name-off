// Screens, clock and saved settings. The rules live in game.js.
import { buildIndex, findAnswers, normalize } from './match.js';
import * as game from './game.js';
import { createVoice } from './voice.js';

const $ = id => document.getElementById(id);
const el = (tag, text, cls) => {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (cls) n.className = cls;
  return n;
};
function face(happy) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 26 26');
  svg.setAttribute('class', 'face');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', `M13 2a11 11 0 1 0 0 22a11 11 0 1 0 0-22M9.5 10.5h.01M16.5 10.5h.01${happy ? 'M8.5 15q4.5 4.5 9 0' : 'M9 16.5h8'}`);
  svg.append(path);
  return svg;
}
const pill = (label, happy = true, cls) => {
  const li = el('li', null, cls);
  li.append(face(happy), el('span', label));
  return li;
};
function strikes(player) {
  const row = el('span', null, 'strikes');
  for (let i = 0; i < state.startLives; i++) row.append(el('i', null, i < state.startLives - player.lives ? 'hit' : ''));
  row.append(el('span', player.lives ? `${plural(player.lives, 'life').replace('lifes', 'lives')} left` : 'Out', 'sr'));
  return row;
}
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---------- Saved on this device ----------
const KEY = 'name-off-v1';
const saved = { turnSecs: 10, soloSecs: 60, lives: 3, voice: 'on', players: ['', ''], best: {}, added: {} };
try { Object.assign(saved, JSON.parse(localStorage.getItem(KEY)) || {}); } catch { /* start fresh */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private mode */ } };

// ---------- Names ----------
const dbs = new Map(); // first name -> { db, index }, once loaded
const loading = new Map(); // first name -> promise
let names = [];
async function getJson(path) {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
}
function load(name) {
  if (!loading.has(name)) {
    const job = getJson(`data/${name.toLowerCase()}.json`).then(db => {
      dbs.set(name, { db, index: null });
      reindex(name);
    });
    job.catch(() => loading.delete(name)); // allow another try
    loading.set(name, job);
  }
  return loading.get(name);
}
function reindex(name) {
  const entry = dbs.get(name);
  const extra = (saved.added[name] || []).map(n => ({ name: n, aliases: [], note: 'Added by you' }));
  entry.index = buildIndex({ ...entry.db, people: [...entry.db.people, ...extra] });
}
function remember(label) {
  const name = state.firstName, list = saved.added[name] ||= [];
  if (!list.includes(label)) list.push(label);
  save();
  reindex(name);
}
function forget(label) {
  const name = state.firstName;
  saved.added[name] = (saved.added[name] || []).filter(n => n !== label);
  if (!saved.added[name].length) delete saved.added[name];
  save();
  reindex(name);
}
const personItem = p => ({ id: normalize(p.name), label: p.name });

// ---------- Screens ----------
let state = null;
function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
  document.body.classList.toggle('playing', id === 'play');
  scrollTo(0, 0);
  if (id !== 'play') drain(1);
}
function drain(part, hot = false) {
  $('drain').style.transform = `scaleY(${part})`;
  $('drain').classList.toggle('hot', hot);
}
function goHome() {
  stopTurn();
  closeSheet();
  state = null;
  drawSettings();
  show('home');
}
document.querySelectorAll('[data-home]').forEach(b => b.addEventListener('click', goHome));

// The visible height shrinks when a phone keyboard opens.
const vv = window.visualViewport;
function fit() {
  const h = vv ? vv.height : innerHeight;
  document.documentElement.style.setProperty('--vh', `${h}px`);
  document.documentElement.classList.toggle('short', h < 520);
  if (!$('play').hidden) scrollTo(0, 0);
}
vv?.addEventListener('resize', fit);
addEventListener('resize', fit);
fit();

// ---------- Settings ----------
function drawSettings() {
  for (const seg of document.querySelectorAll('.seg')) {
    const { key, values, unit } = seg.dataset;
    if (!seg.children.length) {
      for (const v of values.split(',')) {
        const b = el('button', v[0].toUpperCase() + v.slice(1) + unit);
        b.type = 'button';
        b.addEventListener('click', () => {
          saved[key] = isNaN(v) ? v : +v;
          if (key === 'voice') voice.reset();
          save();
          drawSettings();
        });
        b.dataset.value = v;
        seg.append(b);
      }
    }
    for (const b of seg.children) b.setAttribute('aria-pressed', String(saved[key]) === b.dataset.value);
  }
  $('voiceNote').textContent = voice.supported
    ? 'Your browser may send what it hears to its own speech service. Typing always works too.'
    : 'This browser has no voice input, so type your answers. Chrome and Safari have it.';
  const count = Object.values(saved.added).flat().length;
  $('addedBox').hidden = !count;
  $('addedCount').textContent = `You have added ${plural(count, 'name')} that we did not know.`;
  $('addedText').hidden = true;
  $('copyAdded').textContent = 'Copy added names';
}
$('copyAdded').addEventListener('click', async () => {
  const text = JSON.stringify(saved.added, null, 2);
  try {
    await navigator.clipboard.writeText(text);
    $('copyAdded').textContent = 'Copied';
  } catch {
    $('addedText').hidden = false;
    $('addedText').value = text;
    $('addedText').select();
  }
});

// ---------- Player setup ----------
const MIN = 2, MAX = 8;
function drawPlayers() {
  $('playerList').replaceChildren(...saved.players.map((name, i) => {
    const li = el('li'), input = el('input');
    input.value = name;
    input.maxLength = 16;
    input.placeholder = `Player ${i + 1}`;
    input.setAttribute('aria-label', `Player ${i + 1}`);
    input.addEventListener('input', () => { saved.players[i] = input.value; save(); });
    li.append(input);
    if (saved.players.length > MIN) {
      const b = el('button', 'Remove', 'plain');
      b.setAttribute('aria-label', `Remove player ${i + 1}`);
      b.addEventListener('click', () => { saved.players.splice(i, 1); save(); drawPlayers(); });
      li.append(b);
    }
    return li;
  }));
  $('addPlayer').disabled = saved.players.length >= MAX;
  $('addPlayer').hidden = saved.players.length >= MAX;
}
$('goGroup').addEventListener('click', () => { drawPlayers(); show('setup'); });
$('addPlayer').addEventListener('click', () => {
  saved.players.push('');
  save();
  drawPlayers();
  $('playerList').lastChild.querySelector('input').focus();
});
function startGroup() {
  state = game.createGroup({
    players: saved.players.map((n, i) => n.trim() || `Player ${i + 1}`),
    lives: saved.lives,
    names,
  });
  showReady();
}
$('startGroup').addEventListener('click', startGroup);

// ---------- Solo setup ----------
$('goSolo').addEventListener('click', () => {
  $('nameGrid').replaceChildren(...names.map(name => {
    const b = el('button');
    b.append(el('b', name), el('span', saved.best[name] ? `Best: ${saved.best[name]}` : 'Not played yet'));
    b.addEventListener('click', () => startSolo(name));
    return b;
  }));
  show('pick');
});
let surprise = false;
function startSolo(name) {
  surprise = !name;
  if (!name) {
    const others = names.filter(n => n !== state?.firstName);
    name = others[Math.floor(Math.random() * others.length)];
  }
  state = game.createSolo({ firstName: name });
  showReady();
}
$('surprise').addEventListener('click', () => startSolo(null));

// ---------- Between turns ----------
function showReady() {
  const p = state.players[state.turn], solo = state.mode === 'solo', o = state.outcome;
  $('outcome').textContent = !o ? '' : {
    safe: `${state.players[o.player].name} is safe.`,
    lost: `Time! ${state.players[o.player].name} had no ${o.firstName} and loses a life.`,
    out: `Time! ${state.players[o.player].name} had no ${o.firstName} and is out.`,
  }[o.result];
  $('readyWho').textContent = solo ? 'Ready?' : `Pass to ${p.name}`;
  $('readyName').textContent = solo
    ? (surprise ? `Your name appears when you tap Start. You get ${saved.soloSecs} seconds.` : `Name every ${state.firstName} you can in ${saved.soloSecs} seconds.`)
    : state.freshName ? 'A new first name appears when you tap Start.' : `The name is still ${state.firstName}. No repeats.`;
  $('lifeList').hidden = solo;
  $('lifeList').replaceChildren(...(solo ? [] : state.players.map((q, i) => {
    const li = el('li', null, !q.lives ? 'out' : i === state.turn ? 'now' : '');
    li.append(el('span', q.name), strikes(q));
    return li;
  })));
  document.querySelectorAll('.quit').forEach(b => { b.textContent = 'Quit game'; });
  show('ready');
  prepare(state.firstName);
}
// Start opens once the list for this first name is here.
async function prepare(name) {
  const button = $('startTurn');
  const current = () => state?.firstName === name && state.phase === 'pass';
  button.disabled = !dbs.has(name);
  button.textContent = dbs.has(name) ? 'Start' : 'Loading names';
  try {
    await load(name);
    if (current()) { button.disabled = false; button.textContent = 'Start'; }
    if (state?.deck?.length) load(state.deck[0]).catch(() => {}); // the next round's list
  } catch {
    if (current()) { button.disabled = false; button.textContent = 'Could not load. Try again'; }
  }
}

// ---------- The clock ----------
let left = 0, deadline = 0, ticking = false, total = 1, closing = false, turnId = 0;
function runClock() {
  if (ticking || left <= 0) return;
  ticking = true;
  deadline = performance.now() + left;
  requestAnimationFrame(tick);
}
function stopClock() {
  if (!ticking) return;
  left = Math.max(0, deadline - performance.now());
  ticking = false;
}
function drawClock(ms) {
  const s = Math.ceil(ms / 1000);
  $('secs').textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  drain(ms / total, ms <= 3000);
}
function tick() {
  if (!ticking) return;
  const ms = Math.max(0, deadline - performance.now());
  drawClock(ms);
  if (ms > 0) return requestAnimationFrame(tick);
  ticking = false;
  left = 0;
  timeUp();
}

// ---------- A turn ----------
let spoken = new Set(), queue = [];
$('startTurn').addEventListener('click', () => {
  if (state?.phase !== 'pass') return;
  if (!dbs.has(state.firstName)) return prepare(state.firstName);
  state = game.startTurn(state);
  turnId++;
  closing = false;
  queue = [];
  spoken = new Set();
  total = left = 1000 * (state.mode === 'solo' ? saved.soloSecs : saved.turnSecs);
  $('playName').textContent = state.firstName;
  $('playWho').textContent = state.mode === 'solo' ? '' : state.players[state.turn].name;
  $('pass').hidden = state.mode === 'solo';
  $('feed').replaceChildren();
  $('typed').value = '';
  say('');
  drawTurn();
  drawClock(left);
  show('play');
  drawMic('off');
  listen();
  if (!voice.active) $('typed').focus(); // inside the tap, so phones open the keyboard
  runClock();
});
function listen() {
  if (saved.voice === 'on') voice.start();
}
function stopTurn() {
  turnId++;
  stopClock();
  voice.cancel();
}
function drawTurn() {
  $('pass').disabled = !state.turnCount;
  $('pass').textContent = state.turnCount ? 'Pass' : 'Name one to pass';
  if (state.mode === 'solo') $('playWho').textContent = plural(state.answers.length, 'name');
}
const say = text => { $('say').textContent = text; };
function addToFeed(label, maybe) {
  $('feed').prepend(pill(label, !maybe, maybe ? 'maybe' : ''));
}

function takeKnown(person, byVoice) {
  const item = personItem(person);
  // Speech reports the same words several times while it settles.
  if (byVoice && spoken.has(item.id)) return;
  const r = game.answer(state, item);
  state = r.state;
  if (r.result === 'ignored') return;
  spoken.add(item.id);
  if (r.result === 'ok') { addToFeed(item.label); say(''); }
  else say(`${item.label} is taken`);
  drawTurn();
}
function takeUnknown(item, byVoice) {
  if (byVoice && spoken.has(item.id)) return;
  spoken.add(item.id);
  const r = game.answerUnknown(state, item);
  state = r.state;
  if (r.result === 'repeat') say(`${item.label} is taken`);
  else if (r.result === 'rejected') say(`${item.label} was turned down`);
  else if (r.result === 'pending') { addToFeed(item.label, true); say('We will check that one at the end'); }
  else if (r.result === 'judge') askGroup(item);
}
// Answers wait here while the group votes on an earlier one.
function flush() {
  while (queue.length && state?.phase === 'turn') queue.shift()();
}
function take({ matches, unknown }, byVoice) {
  for (const m of matches) queue.push(() => takeKnown(m.person, byVoice));
  for (const u of unknown) queue.push(() => takeUnknown(u, byVoice));
  flush();
}
const read = (text, opts) => findAnswers(dbs.get(state.firstName).index, text, opts);

$('typeForm').addEventListener('submit', e => {
  e.preventDefault();
  if (state?.phase !== 'turn' || closing) return;
  const text = $('typed').value;
  $('typed').value = '';
  $('typed').focus();
  if (!text.trim()) return;
  const found = read(text, { typed: true });
  if (!found.matches.length && !found.unknown.length) say('Add a last name too');
  else take(found, false);
});
$('pass').addEventListener('click', () => {
  if (closing || !state?.turnCount || state.phase !== 'turn') return;
  stopTurn();
  state = game.pass(state);
  showReady();
});

async function timeUp() {
  closing = true;
  const id = turnId;
  // Finish a name that was already on its way when the clock ended.
  const typed = $('typed').value;
  if (typed.trim()) take({ matches: read(typed, { typed: true }).matches, unknown: [] }, false);
  await voice.finish(1000);
  if (id !== turnId) return;
  if (state.phase === 'turn') endTurn(); // otherwise a vote is open and ends the turn itself
}
function endTurn() {
  stopTurn();
  $('typed').blur();
  state = game.expire(state);
  if (state.phase === 'over') showResults();
  else showReady();
}

// ---------- Voice ----------
const voice = createVoice({
  onInterim(text) {
    if (state?.phase !== 'turn') return;
    drawMic('listening', text);
    take({ matches: read(text).matches.filter(m => !m.partial), unknown: [] }, true);
  },
  onFinal(options) {
    if (state?.phase !== 'turn') return;
    drawMic('listening', options[0].trim());
    // Use whichever hearing of the phrase contains the most real answers.
    const readings = options.map(text => read(text));
    let best = readings[0];
    for (const r of readings) if (r.matches.length > best.matches.length) best = r;
    take(best, true);
  },
  onStatus: (status, reason) => drawMic(status, reason),
});
function drawMic(status, text) {
  $('mic').classList.toggle('on', status === 'listening');
  $('mic').lastChild.textContent =
    status === 'listening' ? text || 'Listening. Say a name.'
    : status === 'blocked' ? `${text} Type instead.`
    : voice.blocked ? `${voice.blocked} Type instead.`
    : saved.voice === 'on' && voice.supported ? 'Starting the microphone'
    : 'Type your answers';
}

// ---------- Votes and pauses ----------
let sheetDone = null;
function openSheet({ title, text, yes, no, done }) {
  stopClock();
  voice.cancel();
  $('sheetTitle').textContent = title;
  $('sheetText').textContent = text;
  $('sheetYes').textContent = yes;
  $('sheetNo').textContent = no;
  sheetDone = done;
  $('typed').blur();
  $('sheet').hidden = false;
  $('sheetYes').focus({ preventScroll: true });
}
function closeSheet() { $('sheet').hidden = true; sheetDone = null; }
function answerSheet(yes) {
  const done = sheetDone;
  closeSheet();
  done?.(yes);
}
$('sheetYes').addEventListener('click', () => answerSheet(true));
$('sheetNo').addEventListener('click', () => answerSheet(false));

function resume() {
  if (left <= 0) return endTurn();
  listen();
  if (!voice.active) $('typed').focus();
  runClock();
}
function askGroup(item) {
  openSheet({
    title: item.label,
    text: 'Not in our list. Is this a famous person or character? The clock is paused.',
    yes: 'Count it', no: 'Nope',
    done(yes) {
      state = game.judge(state, yes);
      if (yes) { remember(item.label); addToFeed(item.label); }
      say(yes ? '' : `${item.label} was turned down`);
      drawTurn();
      flush();
      if (state.phase === 'turn') resume();
    },
  });
}
// Locking the phone or switching apps pauses the turn.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden || $('play').hidden || !$('sheet').hidden || closing) return;
  openSheet({
    title: 'Paused', text: 'The clock is stopped.', yes: 'Keep going', no: 'Quit game',
    done: yes => (yes ? resume() : goHome()),
  });
});
// Quit needs a second tap.
document.querySelectorAll('.quit').forEach(b => b.addEventListener('click', () => {
  if (b.textContent !== 'Quit game') return goHome();
  b.textContent = 'Sure? Quit';
  setTimeout(() => { b.textContent = 'Quit game'; }, 2500);
}));

// ---------- Results ----------
function showResults() {
  const solo = state.mode === 'solo', name = state.firstName;
  $('resScores').hidden = solo;
  if (!solo) {
    $('resTitle').textContent = `${state.players[state.winner].name} wins!`;
    $('resSub').textContent = 'Last one standing. Names given in the whole game:';
    $('resScores').replaceChildren(...state.players.map(p => {
      const li = el('li');
      li.append(el('span', p.name), el('span', plural(p.total, 'name')));
      return li;
    }));
  }
  $('resGotTitle').textContent = solo ? 'You got' : `Named in the last round: ${name}`;
  $('resGot').replaceChildren(...state.answers.map(a => pill(a.label)));
  $('resGotBox').hidden = !state.answers.length;
  const missed = dbs.get(name).db.people.filter(p => !p.minor && !game.isUsed(state, normalize(p.name))).slice(0, 12);
  $('resMissTitle').textContent = solo ? 'Some you missed' : 'Some nobody said';
  $('resMiss').replaceChildren(...missed.map(p => {
    const li = el('li');
    li.append(el('b', p.name), ` ${p.note}`);
    return li;
  }));
  $('resMissBox').hidden = !missed.length;
  previousBest = saved.best[name] || 0;
  if (solo) drawSolo();
  $('resPending').hidden = !solo || !state.pending.length;
  show('results');
}
let previousBest = 0;
function drawSolo() {
  const score = game.soloScore(state), name = state.firstName;
  $('resTitle').textContent = `${plural(score, name)}`;
  $('resSub').textContent = score > previousBest ? (previousBest ? `New best! It was ${previousBest}.` : 'Your first score for this name.')
    : previousBest ? `Your best is ${previousBest}.` : 'Have another go.';
  saved.best[name] = Math.max(score, previousBest);
  if (!saved.best[name]) delete saved.best[name];
  save();
  $('pendingList').replaceChildren(...state.pending.map((p, i) => {
    const li = el('li'), b = el('button');
    b.setAttribute('aria-pressed', !!p.counted);
    b.append(face(p.counted), el('span', p.label), el('span', p.counted ? 'Counted' : 'Count it'));
    b.addEventListener('click', () => {
      state = game.togglePending(state, p.id);
      if (state.pending[i].counted) remember(p.label); else forget(p.label);
      drawSolo();
      $('pendingList').children[i].firstChild.focus();
    });
    li.append(b);
    return li;
  }));
}
$('again').addEventListener('click', () => {
  if (state.mode === 'group') startGroup();
  else startSolo(surprise ? null : state.firstName);
});

// ---------- Go ----------
drawSettings();
for (const id of ['goGroup', 'goSolo']) $(id).disabled = true;
getJson('data/index.json').then(
  list => { names = list; for (const id of ['goGroup', 'goSolo']) $(id).disabled = false; },
  () => { document.querySelector('.lead').textContent = 'The name lists did not load. Check your connection and reload the page.'; },
);
