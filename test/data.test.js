import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { buildIndex, findAnswers, normalize } from '../js/match.js';

const dir = new URL('../data/', import.meta.url);
const read = f => JSON.parse(readFileSync(new URL(f, dir)));
const files = read('index.json').map(n => `${n.toLowerCase()}.json`);

test('index lists every data file', () => {
  assert.deepEqual([...files].sort(), readdirSync(dir).filter(f => f !== 'index.json').sort());
});

for (const file of files) {
  test(file, () => {
    const db = read(file);
    const first = new Set([db.name, ...db.variants].map(normalize));
    const index = buildIndex(db);
    for (const v of [db.name, ...db.variants]) {
      for (const typed of [true, false]) assert.deepEqual(findAnswers(index, v, { typed }).matches, [], `${v} alone is not an answer`);
    }
    const seen = new Set();
    assert.ok(db.people.length >= 25, 'too few people');
    for (const p of db.people) {
      const key = normalize(p.name);
      assert.ok(!seen.has(key), `duplicate: ${p.name}`);
      seen.add(key);
      assert.ok(['real', 'fictional'].includes(p.kind), `${p.name}: kind`);
      assert.ok(p.minor || (p.note && Array.isArray(p.aliases)), `${p.name}: note and aliases`);
      assert.ok(p.name === 'Will.i.am' || key.split(' ').some(w => first.has(w)), `${p.name} is not a ${db.name}`);
      // Every name and alias must find exactly that person.
      for (const form of [p.name, ...(p.aliases || [])]) {
        if (first.has(normalize(form))) continue;
        const { matches, unknown } = findAnswers(index, form);
        assert.deepEqual([matches.map(m => m.person.name), unknown], [[p.name], []], form);
      }
    }
  });
}
