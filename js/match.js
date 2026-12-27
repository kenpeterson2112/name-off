// Turns typed or spoken text into answers for one first name.

const WEAK = new Set('i ii iii iv v vi vii viii jr sr junior senior the of and first second third fourth fifth sixth 1st 2nd 3rd 4th 5th 6th'.split(' '));
const FILLER = new Set('um uh er erm hmm mm oh ok okay so and then next also'.split(' '));

export function normalize(text) {
  return text
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.'’‘`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Sound-alike key: first letter plus the consonants that follow.
function skeleton(word) {
  const s = word.replace(/ /g, '').replace(/ph/g, 'f').replace(/[ckq]+/g, 'k').replace(/z/g, 's');
  return (s[0] + s.slice(1).replace(/[aeiouyhw]/g, '')).replace(/(.)\1+/g, '$1');
}

function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

// 0 is identical, Infinity is too different to accept.
function closeness(a, b) {
  if (a === b) return 0;
  const len = Math.max(a.length, b.length);
  if (len < 4 || Math.abs(a.length - b.length) > 2) return Infinity;
  const d = distance(a, b);
  if (d <= 2 && skeleton(a) === skeleton(b) && skeleton(a).length > 1) return d;
  // Short names one letter apart are often different people (Pine and Pike).
  if (len >= 6 && a[0] === b[0] && d <= (len >= 9 ? 2 : 1)) return d;
  return Infinity;
}

/**
 * People are listed most famous first, so when two share a form of their name
 * the better known one gets it. Lesser known people (minor) are kept apart:
 * they count when named in full, but never win over someone well known.
 */
export function buildIndex(db) {
  const prefixes = new Set([db.name, ...db.variants].map(normalize));
  const tier = () => ({
    rest: new Map(), // the part after the first name
    last: new Map(), // the final word only
  });
  const index = { name: db.name, prefixes, full: new Map(), known: tier(), minor: tier(), stems: new Set() };
  const add = (map, key, person) => { if (!map.has(key)) map.set(key, person); };
  const addStems = words => {
    for (let n = 1; n < words.length; n++) index.stems.add(words.slice(0, n).join(' '));
  };
  for (const person of db.people) {
    const { rest, last } = person.minor ? index.minor : index.known;
    for (const form of [person.name, ...(person.aliases || [])]) {
      const key = normalize(form);
      if (!key || prefixes.has(key)) continue;
      add(index.full, key, person);
      const words = key.split(' ');
      if (!person.minor) addStems(words);
      if (!prefixes.has(words[0]) || words.length < 2) continue;
      const after = words.slice(1);
      // James St. James must not make "James" an answer by itself.
      if (after.every(w => WEAK.has(w) || prefixes.has(w))) continue;
      add(rest, after.join(' '), person);
      if (!person.minor) addStems(after);
      const end = after[after.length - 1];
      if (after.length > 1 && !WEAK.has(after[0]) && !WEAK.has(end) && !prefixes.has(end) && end.length > 2) add(last, end, person);
    }
  }
  return index;
}

const MAX_WORDS = 6;

function longest(maps, words, at) {
  for (let n = Math.min(MAX_WORDS, words.length - at); n > 0; n--) {
    const key = words.slice(at, at + n).join(' ');
    for (const map of maps) if (map.has(key)) return { person: map.get(key), key, end: at + n };
  }
  return null;
}

function fuzzy(index, words) {
  const text = words.join(' ');
  let best = Infinity, person = null;
  const consider = (key, who) => {
    const c = closeness(text, key);
    if (c < best) { best = c; person = who; }
    else if (c === best && c < Infinity && who !== person) person = null;
  };
  for (const [key, who] of index.known.rest) consider(key, who);
  if (words.length === 1) for (const [key, who] of index.known.last) consider(key, who);
  return person;
}

/**
 * Finds every answer in the text, in order.
 * Returns { matches: [{ person, partial }], unknown: [{ id, label }] }.
 * partial: the match touches the end of the text and a longer name starts the
 * same way (George Washington, George Washington Carver), so wait if speech
 * is still coming in.
 * typed: the text is one deliberate answer, so it counts as an unknown answer
 * even without the first name in it.
 */
export function findAnswers(index, text, { typed = false } = {}) {
  const words = normalize(text).split(' ').filter(Boolean);
  const matches = [], leftovers = [];
  let open = null;
  const { known, minor } = index;
  const after = [known.rest, known.last, minor.rest, minor.last];
  // Without the first name, stray speech could hit an obscure last name.
  const alone = typed ? after : [known.rest, known.last];
  const isPrefix = w => index.prefixes.has(w);

  for (let i = 0; i < words.length;) {
    let hit = longest([index.full], words, i);
    if (!hit && isPrefix(words[i])) hit = longest(after, words, i + 1);
    if (!hit && !open) hit = longest(alone, words, i);
    if (hit) {
      matches.push({ person: hit.person, partial: hit.end === words.length && index.stems.has(hit.key) });
      open = null;
      i = hit.end;
      continue;
    }
    if (isPrefix(words[i])) {
      open = { named: true, first: words[i], words: [] };
      leftovers.push(open);
    } else if (open) {
      open.words.push(words[i]);
    } else if (!FILLER.has(words[i])) {
      open = { named: false, words: [words[i]] };
      leftovers.push(open);
    }
    i++;
  }

  const unknown = [];
  for (const part of leftovers) {
    while (part.words.length && FILLER.has(part.words[part.words.length - 1])) part.words.pop();
    if (!part.words.length) continue;
    const person = fuzzy(index, part.words);
    if (person) { matches.push({ person, partial: true }); continue; }
    if (!part.named && !(typed && !matches.length)) continue;
    const title = part.words.map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
    const first = part.first ? part.first[0].toUpperCase() + part.first.slice(1) : index.name;
    const label = `${first} ${title}`;
    // Same id the name will have if it is accepted and joins the list.
    unknown.push({ id: normalize(label), label });
  }
  return { matches, unknown };
}
