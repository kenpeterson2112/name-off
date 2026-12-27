import test from 'node:test';
import assert from 'node:assert/strict';
import * as g from '../js/game.js';

const group = (over = {}) => g.createGroup({ players: ['Ann', 'Bo', 'Cy'], lives: 2, names: ['Billy', 'Tom', 'Emma'], rng: () => 0.5, ...over });
const joel = { id: 'joel', label: 'Billy Joel' }, idol = { id: 'idol', label: 'Billy Idol' }, odd = { id: 'billy smith', label: 'Billy Smith' };
const fail = s => g.expire(g.startTurn(s), () => 0.5);

test('pass needs a name first, then moves on and keeps the first name', () => {
  let s = g.startTurn(group());
  assert.equal(g.pass(s), s);
  s = g.answer(s, joel).state;
  const next = g.pass(s);
  assert.equal(next.turn, 1);
  assert.equal(next.firstName, s.firstName);
  assert.equal(next.outcome.result, 'safe');
});

test('repeats do not count, even from another player', () => {
  let s = g.pass(g.answer(g.startTurn(group()), joel).state);
  const r = g.answer(g.startTurn(s), joel);
  assert.equal(r.result, 'repeat');
  assert.equal(r.state.turnCount, 0);
});

test('clock ending after a name is safe', () => {
  const s = g.expire(g.answer(g.startTurn(group()), joel).state);
  assert.deepEqual(s.players.map(p => p.lives), [2, 2, 2]);
  assert.equal(s.turn, 1);
});

test('clock ending with no name costs a life and starts a new first name', () => {
  const before = group(), s = fail(before);
  assert.deepEqual(s.players.map(p => p.lives), [1, 2, 2]);
  assert.notEqual(s.firstName, before.firstName);
  assert.equal(s.outcome.firstName, before.firstName);
  assert.deepEqual(s.answers, []);
  assert.equal(s.turn, 1);
});

test('eliminated players are skipped and the last one left wins', () => {
  let s = group({ lives: 1 });
  s = fail(s);
  assert.equal(s.outcome.result, 'out');
  s = g.pass(g.answer(g.startTurn(s), joel).state);
  assert.equal(s.turn, 2);
  s = g.pass(g.answer(g.startTurn(s), idol).state);
  assert.equal(s.turn, 1, 'skips player 0');
  s = fail(s);
  assert.equal(s.phase, 'over');
  assert.equal(s.winner, 2);
});

test('group votes on unknown names', () => {
  const asked = g.answerUnknown(g.startTurn(group()), odd).state;
  assert.equal(asked.phase, 'judge');
  assert.equal(g.expire(asked), asked, 'clock cannot end during a vote');
  assert.equal(g.answer(asked, joel).result, 'ignored');
  const yes = g.judge(asked, true);
  assert.deepEqual([yes.phase, yes.turnCount], ['turn', 1]);
  assert.equal(g.answerUnknown(yes, odd).result, 'repeat');
  const no = g.judge(asked, false);
  assert.deepEqual([no.phase, no.turnCount], ['turn', 0]);
  assert.equal(g.answerUnknown(no, odd).result, 'rejected');
});

test('solo saves unknown names for the end', () => {
  let s = g.startTurn(g.createSolo({ firstName: 'Billy' }));
  s = g.answer(s, joel).state;
  const r = g.answerUnknown(s, odd);
  assert.equal(r.result, 'pending');
  s = g.expire(r.state);
  assert.equal(s.phase, 'over');
  assert.equal(g.soloScore(s), 1);
  assert.equal(g.soloScore(g.togglePending(s, odd.id)), 2);
});

test('first names do not repeat back to back when the deck runs out', () => {
  let s = group({ lives: 50 });
  for (let i = 0; i < 30; i++) { const n = fail(s); assert.notEqual(n.firstName, s.firstName); s = n; }
});
