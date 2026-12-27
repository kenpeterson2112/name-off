# Name Off

A party game for phones. You get a first name, such as Billy, and name famous people who share it, real or fictional: Billy Joel, Billy Crystal, Billy Beane.

## How to play

**With friends** (2 to 8 players, one phone). Give at least one name before the clock runs out, then pass the phone or keep going to use up the good answers. No repeats. Run out of time with no name and you lose a life, and a new first name comes up. Last player with lives wins. If a name is not in the list, the clock stops and the group votes.

**Solo.** Name as many as you can in 60 seconds. Names we do not know are checked at the end, on your honor.

Say the names or type them. The last name alone is enough. Voice needs a browser with speech recognition, such as Chrome or Safari, and those browsers may send audio to their own speech service.

## Running it

There is no build step, but it needs a web server because it loads files:

```
npm start     # http://localhost:8080
npm test      # rules, matching and data checks (Node 22)
```

## Where to change things

| What | Where |
|---|---|
| First names and hand-written people | `sources/` |
| Name lists the game loads (generated) | `data/*.json` |
| Fame cutoffs, what is left out | top of `tools/build_names.py` |
| Rules, lives, turns | `js/game.js` |
| Spelling and speech matching | `js/match.js` |
| Microphone handling | `js/voice.js` |
| Screens, clock, saved settings | `js/app.js` |

## The name lists

`data/` is generated. Do not edit it by hand; change `sources/` and run:

```
python3 tools/build_names.py
```

It takes every English Wikipedia article and redirect that starts with one of our first names, keeps the ones Wikidata says are people or fictional characters, and orders them by page views over the past year ([QRank](https://qrank.toolforge.org/)). The first run downloads about 3.2 GB into `.cache/`. Needs Python 3 and nothing else.

**To add a first name,** add a line to `sources/firstnames.json`. `variants` are other forms that count, and spellings that speech recognition may return.

**To add or fix a person,** edit `sources/hand/<first name>.json`. These entries always win over generated ones. They also cover people whose article title does not start with the first name, such as Prince Harry.

```json
{ "name": "Billy Joel", "aliases": [], "kind": "real", "note": "Singer and pianist" }
```

In the generated files, `minor` marks people who count as answers but are not well known enough to show as ones you missed, or to match on a rough spelling.

Names that players accept are kept on their device. **Settings, Copy added names** copies them so they can be merged into `sources/hand/`.

Wikidata and QRank data are public domain (CC0). Short descriptions and names of redirects come from Wikipedia ([CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)).
