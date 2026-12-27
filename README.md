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
| Name lists | `data/*.json` |
| Rules, lives, turns | `js/game.js` |
| Spelling and speech matching | `js/match.js` |
| Microphone handling | `js/voice.js` |
| Screens, clock, saved settings | `js/app.js` |

## Adding names

Each file in `data/` holds one first name. To add a first name, add a file and list it in `data/index.json`.

```json
{
  "name": "Billy",
  "variants": ["Billie", "Bill"],
  "people": [
    { "name": "Billy Joel", "aliases": [], "kind": "real", "note": "Singer and pianist" }
  ]
}
```

- `variants`: other forms that count, and spellings that speech recognition may return.
- `aliases`: other ways to say that person, such as "Captain Kirk".
- `kind`: `real` or `fictional`.

The sample lists were written by hand from general knowledge and are not complete. Names that players accept are kept on their device. **Settings, Copy added names** copies them so they can be merged in here.
