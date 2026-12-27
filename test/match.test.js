import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildIndex, findAnswers, normalize } from '../js/match.js';

const load = n => buildIndex(JSON.parse(readFileSync(new URL(`../data/${n}.json`, import.meta.url))));
const cache = {};
const run = (n, text, opts) => {
  const r = findAnswers((cache[n] ??= load(n)), text, opts);
  return { names: r.matches.map(m => m.person.name), unknown: r.unknown.map(u => u.label), raw: r };
};
const names = (n, text, opts) => run(n, text, opts).names;

test('full names, any case or punctuation', () => {
  assert.deepEqual(names('billy', 'billy JOEL!'), ['Billy Joel']);
  assert.deepEqual(names('michael', 'Michael B Jordan'), ['Michael B. Jordan']);
  assert.deepEqual(names('chris', 'Chris O’Dowd'), ["Chris O'Dowd"]);
  assert.deepEqual(names('billy', 'Bill Skarsgård'), ['Bill Skarsgard']);
});

test('last name alone, and other forms of the first name', () => {
  assert.deepEqual(names('billy', 'Joel', { typed: true }), ['Billy Joel']);
  assert.deepEqual(names('billy', 'Thornton', { typed: true }), ['Billy Bob Thornton']);
  assert.deepEqual(names('billy', 'Billie Crystal'), ['Billy Crystal']);
  assert.deepEqual(names('michael', 'Jordan', { typed: true }), ['Michael Jordan']);
  assert.deepEqual(names('harry', 'Prince Harry'), ['Prince Harry']);
});

test('people who share a last name stay separate', () => {
  assert.deepEqual(names('tom', 'Tom Hardy'), ['Tom Hardy']);
  assert.deepEqual(names('tom', 'Thomas Hardy'), ['Thomas Hardy']);
  assert.deepEqual(names('michael', 'Mike Myers'), ['Mike Myers']);
  assert.deepEqual(names('tom', 'Hardy', { typed: true }), ['Tom Hardy']);
});

test('misspellings', () => {
  assert.deepEqual(names('billy', 'billy cristal'), ['Billy Crystal']);
  assert.deepEqual(names('billy', 'Billy Idle'), ['Billy Idol']);
  assert.deepEqual(names('billy', 'Billy Bean'), ['Billy Beane']);
  assert.deepEqual(names('michael', 'Michael Fasbender', { typed: true }), ['Michael Fassbender']);
  assert.deepEqual(names('tom', 'tom cruse'), ['Tom Cruise']);
});

test('similar but different names are not merged', () => {
  assert.deepEqual(run('chris', 'Chris Pike').unknown, ['Chris Pike']);
  assert.deepEqual(run('james', 'James Bean').unknown, ['James Bean']);
  assert.deepEqual(run('billy', 'Billy Smith').unknown, ['Billy Smith']);
});

test('run-together speech', () => {
  assert.deepEqual(names('billy', 'Billy Joel Billy Crystal um Billy Idol'), ['Billy Joel', 'Billy Crystal', 'Billy Idol']);
  assert.deepEqual(names('billy', 'Joel Crystal and Idol'), ['Billy Joel', 'Billy Crystal', 'Billy Idol']);
  const r = run('harry', 'Harry Smith Prince Harry Harry Potter');
  assert.deepEqual(r.names, ['Prince Harry', 'Harry Potter']);
  assert.deepEqual(r.unknown, ['Harry Smith']);
});

test('chatter is not an answer', () => {
  for (const text of ['hmm let me think', 'Billy', 'Billy um', '']) {
    const r = run('billy', text);
    assert.deepEqual([r.names, r.unknown], [[], []], text);
  }
});

test('typed text without the first name becomes an unknown answer', () => {
  assert.deepEqual(run('billy', 'smith', { typed: true }).unknown, ['Billy Smith']);
});

test('a name that may still grow is marked partial', () => {
  assert.equal(run('george', 'George Washington').raw.matches[0].partial, true);
  assert.deepEqual(names('george', 'George Washington Carver'), ['George Washington Carver']);
  assert.equal(run('george', 'George Clooney').raw.matches[0].partial, false);
});

test('an accepted unknown keeps its id once it joins the list', () => {
  const db = { name: 'Billy', variants: ['Bill'], people: [] };
  const [u] = findAnswers(buildIndex(db), 'Bill Zebra').unknown;
  db.people.push({ name: u.label, aliases: [] });
  const [m] = findAnswers(buildIndex(db), 'billy zebra').matches;
  assert.equal(normalize(m.person.name), u.id);
});
