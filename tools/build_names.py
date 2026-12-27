#!/usr/bin/env python3
"""Builds data/*.json from Wikipedia, Wikidata and page view counts.

    python3 tools/build_names.py [--cache DIR]

Inputs
  sources/firstnames.json   the first names in the game and the forms that count
  sources/hand/*.json       hand-written entries; these always win over generated ones
  Wikipedia page lists      which articles and redirects start with each first name
  QRank                     page views over the past year, used as the measure of fame
  Wikidata query service    whether an article is about a person, a character or neither

The first run downloads about 3.2 GB into the cache folder. Delete files there
to refresh them. Needs only the Python standard library.
"""
import argparse, difflib, gzip, hashlib, json, os, pickle, re, statistics, sys, time, unicodedata, urllib.error, urllib.parse, urllib.request
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AGENT = 'name-list-builder/0.1'
WIKI = 'https://dumps.wikimedia.org/enwiki/latest/enwiki-latest-'
FILES = {
    'qrank.csv.gz': 'https://qrank.toolforge.org/download/qrank.csv.gz',
    'page.sql.gz': WIKI + 'page.sql.gz',
    'page_props.sql.gz': WIKI + 'page_props.sql.gz',
    'redirect.sql.gz': WIKI + 'redirect.sql.gz',
}

MIN_VIEWS = 20_000        # yearly views needed to count as an answer
MIN_LIST_VIEWS = 150_000  # same, for a "List of X characters" page that names a character
FAMOUS = 150              # per first name: shown as missed answers and matched loosely

# Still accepted as answers, but never shown on the results screen.
NOT_SHOWN = re.compile(r'murder|killer|rapist|sex offender|terroris|pornograph|child abuse|kidnap|shooting|shooter|assassin|cannibal|abuser|nazi', re.I)
NEVER_SHOWN = {'Bill Cosby'}
HAND_BOOST = 4            # a year of views can be one news story, so hand-picked people rank higher
# Redirects about a person rather than other names for them.
NOT_A_NAME = re.compile(r'\b(discography|filmography|bibliography|albums?|songs?|tour|family|death|murder|trial|career|life|wife|husband|and|vs|jokes?|memes?|quotes?|show|scandal|controvers\w+|awards?|net|worth|website|foundation|band|film)\b', re.I)
LIST_PAGE = re.compile(r'^(?:List of )?(.+?) (?:(?:main|minor|major|recurring|supporting|television|film|comic) )*characters\b')


def normalize(text):
    """Must agree with normalize() in js/match.js."""
    text = ''.join(c for c in unicodedata.normalize('NFD', text) if not '\u0300' <= c <= '\u036f').lower()
    text = re.sub(r"[.'’‘`]", '', text).replace('&', ' and ')
    return re.sub(r'[^a-z0-9]+', ' ', text).strip()


def log(*parts):
    print(time.strftime('%H:%M:%S'), *parts, file=sys.stderr, flush=True)


def download(cache):
    for name, url in FILES.items():
        path = os.path.join(cache, name)
        if os.path.exists(path):
            continue
        log('downloading', name)
        req = urllib.request.Request(url, headers={'User-Agent': AGENT})
        with urllib.request.urlopen(req, timeout=60) as r, open(path + '.part', 'wb') as f:
            while chunk := r.read(1 << 20):
                f.write(chunk)
        os.rename(path + '.part', path)


TEXT = rb"'((?:[^'\\]|\\.)*)'"
unescape = lambda b: re.sub(rb'\\(.)', rb'\1', b).decode('utf-8', 'replace')


def rows(cache, name, pattern):
    match = re.compile(pattern).match
    with gzip.open(os.path.join(cache, name), 'rb') as f:
        for line in f:
            if m := match(line):
                yield m.groups()


def bare(title):
    """'Chris Evans (actor)' and 'William Pitt, 1st Earl of Chatham' to the plain name."""
    return re.sub(r'\s*\(.*\)$', '', title).split(',')[0].strip()


class Article:
    __slots__ = ('id', 'title', 'name', 'qid', 'desc', 'views', 'skip', 'aliases', 'kind')

    def __init__(self, id, title):
        self.id, self.title, self.name = id, title, bare(title)
        self.qid = self.kind = None
        self.desc, self.views, self.skip, self.aliases = '', 0, False, []


def collect(cache, variants, hand_titles):
    """Every article we may need, with views, plus the redirects that point to them."""
    starts = tuple(sorted({(v + '_').encode() for v in variants}))
    hand = {t.replace(' ', '_').encode() for t in hand_titles}
    articles, redirects, targets = {}, {}, {}

    log('reading page titles')
    ids = {}  # title -> id, for articles that are not redirects
    for pid, title, redirect in rows(cache, 'page.sql.gz', rb"\((\d+),0," + TEXT + rb",(\d),"):
        if title.startswith(starts) or title.replace(b"\\'", b"'") in hand:
            text = unescape(title).replace('_', ' ')
            if redirect == b'1':
                redirects[int(pid)] = text
            else:
                articles[int(pid)] = Article(int(pid), text)
        if redirect == b'0':
            ids[title] = int(pid)
    log(len(articles), 'articles,', len(redirects), 'redirects')

    log('reading redirects')
    for source, target, fragment in redirect_rows(cache):
        if source in redirects and target in ids:
            pid = ids[target]
            targets[source] = (pid, fragment)
            if pid not in articles:
                articles[pid] = Article(pid, unescape(target).replace('_', ' '))
    del ids

    log('reading page properties')
    for pid, key, value in rows(cache, 'page_props.sql.gz', rb"\((\d+),'(wikibase_item|wikibase-shortdesc|disambiguation)'," + TEXT):
        a = articles.get(int(pid))
        if not a:
            continue
        if key == b'wikibase_item':
            a.qid = value.decode()
        elif key == b'disambiguation':
            a.skip = True
        else:
            a.desc = unescape(value)

    log('reading page views')
    by_qid = {a.qid: a for a in articles.values() if a.qid}
    with gzip.open(os.path.join(cache, 'qrank.csv.gz'), 'rt') as f:
        next(f)
        for line in f:
            qid, views = line.rstrip().split(',')
            if qid in by_qid:
                by_qid[qid].views = int(views)
    return articles, {s: (redirects[s], *t) for s, t in targets.items()}


def collect_once(cache, variants, hand_titles):
    """collect(), remembered until the names asked for or the downloads change."""
    stamp = [sorted(variants), sorted(hand_titles), [os.path.getmtime(os.path.join(cache, f)) for f in FILES]]
    path = os.path.join(cache, 'collected-%s.pickle' % hashlib.sha1(repr(stamp).encode()).hexdigest()[:12])
    if not os.path.exists(path):
        found = collect(cache, variants, hand_titles)
        with open(path, 'wb') as f:
            pickle.dump(found, f)
    with open(path, 'rb') as f:
        return pickle.load(f)


def redirect_rows(cache):
    for source, target, _wiki, fragment in rows(cache, 'redirect.sql.gz', rb"\((\d+),0," + TEXT + rb",(NULL|'[^']*'),(NULL|'(?:[^'\\]|\\.)*')\)"):
        yield int(source), target, fragment not in (b'NULL', b"''")


def classify(cache, articles):
    """Sets kind to real, fictional or None. Answers are cached between runs."""
    path = os.path.join(cache, 'kinds.json')
    kinds = json.load(open(path)) if os.path.exists(path) else {}
    todo = sorted({a.qid for a in articles if a.qid and a.qid not in kinds})
    log('asking Wikidata about', len(todo), 'items')
    for i in range(0, len(todo), 400):
        batch = todo[i:i + 400]
        values = ' '.join('wd:' + q for q in batch)
        found = dict.fromkeys(batch, '')
        # Q5 human; Q95074 fictional character (subclasses included)
        for kind, where in (('fictional', '?i wdt:P31/wdt:P279* wd:Q95074'), ('real', '?i wdt:P31 wd:Q5')):
            for q in sparql(f'SELECT DISTINCT ?i WHERE {{ VALUES ?i {{ {values} }} {where} }}'):
                found[q] = kind
        kinds.update(found)
        with open(path, 'w') as f:
            json.dump(kinds, f)
        time.sleep(0.5)
    for a in articles:
        a.kind = kinds.get(a.qid) or None


def sparql(query):
    body = urllib.parse.urlencode({'query': query}).encode()
    for attempt in range(6):
        try:
            req = urllib.request.Request('https://query.wikidata.org/sparql', body,
                                         {'User-Agent': AGENT, 'Accept': 'application/sparql-results+json'})
            with urllib.request.urlopen(req, timeout=70) as r:
                return [b['i']['value'].rsplit('/', 1)[1] for b in json.load(r)['results']['bindings']]
        except (urllib.error.URLError, TimeoutError) as e:
            wait = int((getattr(e, 'headers', None) or {}).get('Retry-After') or 5 * 2 ** attempt)
            log('Wikidata:', e, '- waiting', wait, 'seconds')
            time.sleep(wait)
    sys.exit('Wikidata did not answer. Run again later; finished work is kept.')


def tidy(desc):
    desc = re.sub(r'\s*\([^)]*\)', '', desc).strip()
    desc = desc[:1].upper() + desc[1:]
    return desc if len(desc) <= 60 else desc[:60].rsplit(' ', 1)[0].rstrip(',;') + '…'


def build(first, hand, articles, redirects):
    prefixes = {normalize(v) for v in [first['name'], *first['variants']]}

    def usable(name):
        words = normalize(name).split()
        return 2 <= len(words) <= 5 and words[0] in prefixes and not all(w in prefixes for w in words)

    def rest(name):
        words = normalize(name).split()
        return ' '.join(words[1:]) if words and words[0] in prefixes else ' '.join(words)

    people = {}  # article id -> entry
    by_name = defaultdict(list)
    for a in articles.values():
        if a.kind and not a.skip:
            by_name[normalize(a.name)].append(a)
    by_title = {a.title: a for a in articles.values()}
    points_to = {}
    for title, pid, fragment in redirects.values():
        if not fragment:
            points_to[title] = articles[pid]

    # Hand-written entries first, tied to their article where there is one.
    entries, unranked = [], []
    for p in hand:
        article = None
        for form in [p['name'], *p['aliases']]:
            options = by_name.get(normalize(form), []) + [x for x in (points_to.get(form), by_title.get(form)) if x and x.kind and not x.skip]
            options = [a for a in options if a.kind == p['kind'] and a.id not in people]
            if options:
                article = max(options, key=lambda a: a.views)
                break
        e = {**p, 'aliases': list(p['aliases']), 'views': article.views if article else 0, 'hand': True}
        entries.append(e)
        if article:
            people[article.id] = e
            if article.name not in (e['name'], *e['aliases']) and usable(article.name):
                e['aliases'].append(article.name)
        else:
            unranked.append(p['name'])

    taken = {normalize(f) for e in entries for f in (e['name'], *e['aliases'])}
    for a in sorted(articles.values(), key=lambda a: -a.views):
        if a.id in people or not a.kind or a.skip or a.views < MIN_VIEWS or not usable(a.name):
            continue
        key = normalize(a.name)
        if key in taken:
            continue  # someone better known has the same name
        taken.add(key)
        people[a.id] = e = {'name': a.name, 'aliases': [], 'kind': a.kind, 'note': tidy(a.desc), 'views': a.views}
        entries.append(e)

    # Other names, and common misspellings, that Wikipedia redirects to the person.
    for title, pid, fragment in sorted(redirects.values()):
        e = people.get(pid)
        if not e or fragment or '(' in title or ',' in title or not usable(title) or NOT_A_NAME.search(title):
            continue
        key = normalize(title)
        if key in taken or rest(title) in {rest(f) for f in (e['name'], *e['aliases'])}:
            continue
        taken.add(key)
        e['aliases'].append(title)

    # Characters without an article of their own.
    characters = [normalize(f) for e in entries if e['kind'] == 'fictional' for f in (e['name'], *e['aliases'])]
    for title, pid, _ in sorted(redirects.values(), key=lambda r: -articles[r[1]].views):
        page, name = articles[pid], bare(title)
        listed = LIST_PAGE.match(page.title)
        if not listed or page.views < MIN_LIST_VIEWS or not usable(name) or normalize(name) in taken or NOT_A_NAME.search(name):
            continue
        # Skip respellings of a character we have, such as Emma Geller-Green.
        if difflib.get_close_matches(normalize(name), characters, 1, 0.88):
            continue
        taken.add(normalize(name))
        characters.append(normalize(name))
        entries.append({'name': name, 'aliases': [], 'kind': 'fictional', 'note': tidy(listed[1]), 'views': 0})

    # Well-known characters often have no article: give them the middle of the hand-written pack.
    typical = statistics.median([e['views'] for e in entries if e.get('hand') and e['views']] or [0])
    entries.sort(key=lambda e: -((e['views'] or typical) * HAND_BOOST if e.get('hand') else e['views']))
    shown = 0
    for e in entries:
        ok = e['note'] and not NOT_SHOWN.search(e['note']) and e['name'] not in NEVER_SHOWN
        if ok and shown < FAMOUS and e['views']:
            shown += 1
        elif not e.get('hand'):
            e['minor'] = True
    return entries, unranked


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--cache', default=os.path.join(ROOT, '.cache'))
    cache = parser.parse_args().cache
    os.makedirs(cache, exist_ok=True)
    download(cache)

    firsts = json.load(open(os.path.join(ROOT, 'sources/firstnames.json')))
    hand = {}
    for f in firsts:
        path = os.path.join(ROOT, 'sources/hand', f['name'].lower() + '.json')
        hand[f['name']] = json.load(open(path)) if os.path.exists(path) else []
    variants = {v for f in firsts for v in [f['name'], *f['variants']]}
    hand_titles = {form for people in hand.values() for p in people for form in [p['name'], *p['aliases']]}

    articles, redirects = collect_once(cache, variants, hand_titles)
    hand_keys = {normalize(t) for t in hand_titles}
    hand_ids = {pid for title, pid, _ in redirects.values() if title in hand_titles}
    classify(cache, [a for a in articles.values()
                     if a.qid and not a.skip and (a.views >= MIN_VIEWS or a.id in hand_ids or normalize(a.name) in hand_keys)])

    out = os.path.join(ROOT, 'data')
    os.makedirs(out, exist_ok=True)
    for f in firsts:
        entries, unranked = build(f, hand[f['name']], articles, redirects)
        lines = []
        for e in entries:
            item = {'name': e['name'], 'aliases': e['aliases'], 'kind': e['kind'], 'note': e['note']}
            if e.get('minor'):
                item = {'name': e['name'], 'kind': e['kind'], 'minor': True}
                if e['aliases']:
                    item['aliases'] = e['aliases']
            lines.append('    ' + json.dumps(item, ensure_ascii=False))
        with open(os.path.join(out, f['name'].lower() + '.json'), 'w') as fh:
            fh.write('{\n  "name": %s,\n  "variants": %s,\n  "people": [\n%s\n  ]\n}\n' % (
                json.dumps(f['name']), json.dumps(f['variants']), ',\n'.join(lines)))
        print(f"{f['name']:10} {len(entries):5} people, {len(hand[f['name']])} by hand; no views found for: {', '.join(unranked) or 'none'}")
        print('           top:', ', '.join(f"{e['name']}" for e in entries[:14]))
    with open(os.path.join(out, 'index.json'), 'w') as fh:
        fh.write(json.dumps([f['name'] for f in firsts], indent=2) + '\n')


if __name__ == '__main__':
    main()
