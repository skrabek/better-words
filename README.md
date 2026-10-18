# Better Words

A fast, offline thesaurus for Chrome. Select a word on any page, right-click,
and choose **Find better words**. You get a short list of useful alternatives,
not a synonym dump, grouped by what you're trying to do:

- **Closest**: same meaning, best matches first
- **Simpler**: more common, shorter words
- **Stronger** / **Softer**: more or less intense
- **More formal** / **More casual**: the same idea in a different register
- **More precise**: more specific words for the same idea
- **Another angle**: related ways to frame it

Each word appears once, in its most specific group (a word that is both a
close match and simpler shows under Simpler).

The panel reads the sentence around your selection: it picks noun, verb,
adjective or adverb, and follows the meaning in use, so "a bright student"
offers *smart* and *clever* while "a bright kitchen" offers *radiant* and
*dazzling*. For function words ("can" in "I can go") it says there's
nothing to suggest.

Suggestions match the word's form ("walking" → "strolling", "bigger" →
"larger") and its capitalization. In a text box or editable area,
**Enter** replaces the word (and **Ctrl+Z** undoes it). On ordinary page text,
**Enter** copies the word, and **R** swaps it on the page as a preview, with
Undo.

## Privacy

Everything runs locally from about 28 MB of bundled data: the word index,
a part-of-speech model, and compact word vectors for reading context. There
are no network requests, no analytics, no storage, and no AI or paid APIs. The extension
asks for the fewest permissions it needs:

- `contextMenus` adds the right-click item.
- `activeTab` + `scripting` let the popover open on the page you clicked, and
  only when you ask. No host permissions, and nothing runs on pages in the
  background.

## Install

1. Download or clone this folder. The built index in `data/` is included, so
   no build step is needed.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load
   unpacked**, and choose this folder.
3. Select a word on any page, right-click, and choose **Find better words**.

This works in Chrome 116+ and in other Chromium browsers (Edge, Brave, Arc).
Chrome blocks extensions on its own pages (`chrome://`, the Web Store) and in
its built-in PDF viewer.

## Using it

| Action | How |
| --- | --- |
| Open | Right-click a selection → **Find better words**, or press **Alt+Shift+W** (a caret on a word is enough). Change the shortcut at `chrome://extensions/shortcuts`. |
| Move between words | Arrow keys (up/down jump between groups), Home/End |
| Use a word | Enter or click: replaces in a text field, copies elsewhere |
| Copy | C |
| Replace on the page (preview) | R, then Undo if you want it back |
| Switch noun/verb/… | The buttons at the top |
| Close | Esc (focus goes back where it was) or click outside |

The toolbar button opens a search box for looking up any word.

The popover follows your system's light or dark mode, respects reduced
motion, and is a labelled dialog with a single tab stop for the word list.

## How it works

```
data-src/ (raw downloads) ──scripts/build-data.mjs────▶ data/index/00…ff.json, data/context-*
treebank ─────────────────scripts/build-tagger.mjs──▶ data/tagger.json
                                                          │
selection + sentence ─▶ src/lookup.js: tag, lemma + form ─▶ one shard ─▶ pick meaning, inflect, group ─▶ popover
```

- **Build time** (`scripts/`): WordNet supplies the candidates (synonyms,
  similar words, broader and narrower words) with sense weights. Moby
  Thesaurus supplies a relatedness score (shared neighbours), GloVe word
  vectors say how similarly two words are really used (which weeds out
  WordNet's rare-sense matches), frequency lists give commonness and
  formality (written vs. spoken use), VADER and hand-made scales give
  intensity. `scripts/lib/ranking.mjs` turns those signals into the intent
  groups. Offensive, archaic, rare and brand-name words are filtered out,
  and hand fixes for common words are applied (`scripts/data/overrides.txt`).
  For words with several meanings, each suggestion is tagged with the
  meaning(s) it belongs to, and each meaning gets a small vector
  (`scripts/lib/senses.mjs`).
- **Run time** (`src/`): `lookup.js` finds the base form of the selected word
  (`morph.js`), loads one of 256 small shards, reads the sentence with a
  small part-of-speech tagger (`tagger.js`, trained on the Universal
  Dependencies English Web Treebank) to pick noun, verb, adjective or adverb,
  compares the surrounding words with each meaning (`senses.js`; GloVe
  vectors for the 40,000 most common words, and meaning vectors learned
  partly from the sense-tagged SemCor corpus) to drop suggestions that only
  fit other meanings, and re-inflects every suggestion to match. Lookups take
  a few milliseconds.

```
manifest.json
src/
  background.js       context menu, shortcut, lookups (service worker)
  lookup.js           selection → grouped, inflected suggestions
  morph.js            lemmas and inflection (shared with the build)
  tagger.js           part-of-speech tagger (shared with its training script)
  senses.js           picks the meaning in use (shared with the build)
  shared.js           shard hashing, group names
  content/popover.js  in-page popover (shadow DOM), replace/copy
  ui/results.js       results panel shared by popover and toolbar popup
  popup/              toolbar popup
data/                 built index, tagger and context vectors (generated; CC BY-SA 4.0)
scripts/              data build, evaluation, icons, demo server
tests/                node:test suites
demo/                 test page for the popover outside the extension
```

## Development

Requires Node 20+.

```bash
npm install
```

```bash
npm test
```

Rebuild the index after changing the ranking, the scales, or `morph.js`. The
first run downloads the raw sources into `data-src/`: about 60 MB, plus
394 MB streamed once for the GloVe vectors (only the 17 MB we use is kept):

```bash
npm run build-data
```

Retrain the part-of-speech tagger (downloads the 17 MB treebank once):

```bash
npm run build-tagger
```

### Measuring quality

`scripts/data/gold.txt` holds hand judgments for 212 common words: every
suggestion the ranking can show for them is marked *same*, *narrower*,
*related* or *bad*. The evaluator scores exactly the rows the panel shows,
separately for a tuning half and a held-out half of the words:

```bash
npm run evaluate
```

Add `-- --words` to see every word's rows with wrong ones marked, or
`-- --tune` to search the ranking parameters on the tuning half (then check
the held-out half before adopting them). After changing the ranking, list
any new, unjudged suggestions and add them to `gold.txt` (the quality test
fails until you do):

```bash
node scripts/gold-pool.mjs
```

Add `-- --fixes` to include the hand fixes; without it, only the ranking
itself is measured (which is what tuning should see).

Check how often the popover opens on the right part of speech, against the
treebank's held-out sentences:

```bash
npm run evaluate-pos
```

Check meaning-in-context on hand-judged sentences: 134 with every
suggestion judged (`scripts/data/context-gold.txt`; `-- --pool` lists
unjudged suggestions) and 194 more that only say which meaning is meant
(`scripts/data/sense-gold.txt`). `-- --tune` searches the settings in
`src/senses.js` on half the sentences and reports the other half:

```bash
npm run evaluate-context
```

Hand fixes live in `scripts/data/overrides.txt`: `word pos: -a, -b` never
suggests those words, and `word pos: none` drops a reading that only shows
junk. Words judged *bad* in `gold.txt` are removed automatically. Rebuild
the index after editing.

Print the groups for specific words:

```bash
node scripts/inspect.mjs big walk utilize
```

Try the popover without installing the extension. Open
<http://localhost:8792/demo/>, select a word, and press Alt+Shift+W:

```bash
npm run demo
```

Tuning tips: strength scales live in `scripts/data/intensity-scales.txt`
(one scale per line, softest to strongest). Most other behaviour is in
`scripts/lib/ranking.mjs`, where each group has a short, commented rule.

## Known limitations

- English only, single words (phrasal verbs such as "give up" appear as
  suggestions but can't be looked up yet).
- The part of speech is right about 94% of the time for ambiguous words; the
  buttons at the top switch it when the guess is wrong. The toolbar search
  has no sentence, so it opens on the most common reading.
- The meaning in use is picked right about 69% of the time on 318 test
  sentences (against 49% for always taking the most common meaning), so
  the panel only drops suggestions it's confident don't fit, and moves
  likely ones first. The
  toolbar search has no sentence, so it shows every meaning.
- Before hand fixes, about 92% of shown words are judged right on held-out
  words; hand fixes cover the ~500 most common words, so rarer ones can
  still show odd WordNet senses.
- Replacing plain page text only changes what you see, until the page reloads.

## License

Code: MIT ([LICENSE](LICENSE)). Data (index, tagger, context vectors): CC BY-SA 4.0,
built from WordNet, Moby Thesaurus, OpenSubtitles and Wikipedia frequency
lists, VADER, GloVe and the Universal Dependencies English Web Treebank. See
[DATA-LICENSES.md](DATA-LICENSES.md).
