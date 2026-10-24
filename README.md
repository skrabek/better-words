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
*dazzling*. For function words ("can" in "I can go") it says there's nothing to
suggest.

You can select a single word or a short phrase of up to three words ("give
up", "point of view").

Suggestions match the word's form ("walking" → "strolling", "bigger" →
"larger") and its capitalization. In a text box or editable area,
**Enter** replaces the word (and **Ctrl+Z** undoes it). On ordinary page text,
**Enter** copies the word, and **R** swaps it on the page as a preview, with
Undo.

## Privacy

Everything runs locally from about 28 MB of bundled word data: the word
index, a part-of-speech model and compact word vectors. There are no network requests, no analytics
and no cloud or paid APIs. Nothing about the page or your selection leaves
the browser. The extension asks for the fewest permissions it needs:

- `contextMenus` adds the right-click item.
- `activeTab` + `scripting` let the popover open on the page you clicked, and
  only when you ask. By default there are no host permissions and nothing
  runs on pages in the background.
- `storage` keeps your settings, and the private usage log if you turn it on
  (off by default). The log stays in this browser unless you export it.
- Access to all sites is optional, requested only if you turn on
  **Double-click button** in the toolbar popup. A small script
  (`src/content/double-click.js`) then runs on pages. It only listens for
  double-clicks. For a double-clicked word it checks the bundled index (on
  your computer) and shows its button only if there are suggestions; the
  sentence around the word is read only when you click the button. Turning
  the option off gives the access back.

## Install

1. Download or clone this folder. The built index in `data/` is included, so
   there's no build step.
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

The toolbar button opens a search box for looking up any word. It also
has the **Double-click button** (off by default: double-click a word on any
page and a small "Better words" button appears by the cursor; click it to
open the panel, or ignore it and it goes away), the private usage log, and
the credits.

The popover follows your system's light or dark mode, respects reduced
motion, and is a labelled dialog with a single tab stop for the word list.

## How it works

```
data-src/ (raw downloads) ──scripts/build-data.mjs────▶ data/index/00…ff.json, data/context-*, data/fit-basis.bin
example sentences ────────scripts/distill.mjs───────▶ fit fingerprints (data-src/distill/, read by build-data)
treebank ─────────────────scripts/build-tagger.mjs──▶ data/tagger.json
                                                          │
selection + sentence ─▶ src/lookup.js: tag, lemma + form ─▶ one shard ─▶ pick meaning, inflect, group ─▶ popover
```

- **Build time** (`scripts/`): WordNet supplies the candidates (synonyms,
  similar words, broader and narrower words) with sense weights. Moby
  Thesaurus supplies a relatedness score (shared neighbours), GloVe word
  vectors say how similarly two words are really used (which weeds out
  WordNet's rare-sense matches), frequency lists give commonness and
  formality (written vs. spoken use), and hand-made scales give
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
  fit other meanings, checks the remaining suggestions against their fit
  fingerprints (below), and re-inflects every suggestion to match. Lookups
  take a few milliseconds.
- **Sentence model, build time only** (`scripts/lib/fit.mjs`,
  `scripts/lib/node-lm.mjs`): ALBERT (large v2) puts each suggestion into a
  sentence as a fill-in-the-blank ("a nice (or ___) distinction") and scores
  how well it fits. The extension doesn't ship it: version 1.0's first
  review was rejected because the model's bundled runtime contained a CDN
  address (Manifest V3 forbids remotely hosted code). It's used to measure
  quality (`--lm` below) and to teach the extension, as plain data:
- **Fit fingerprints** (`scripts/distill.mjs label-all`,
  `scripts/lib/fit-prints.mjs`): the model reads 226,000 example sentences
  (SemCor, the treebank and Tatoeba) and decides which of the word's
  suggestions fit each one. For each suggestion with at least 20 examples,
  the index stores the direction from the sentences where it didn't fit to
  those where it did, in a 64-number summary of the GloVe context
  (`data/fit-basis.bin` is the projection). At lookup time, a suggestion
  whose fingerprint scores below zero is left out (`fitDrop` in
  `src/senses.js`), but the best-fitting one always stays. 26,900
  suggestions across 13,100 readings have one, including about 70% of the
  most common words' readings.

```
manifest.json
src/
  background.js       context menu, shortcut, lookups (service worker)
  lookup.js           selection → grouped, inflected suggestions
  morph.js            lemmas and inflection (shared with the build)
  tagger.js           part-of-speech tagger (shared with its training script)
  senses.js           picks the meaning in use (shared with the build)
  usage-log.js        the opt-in private usage log
  shared.js           shard hashing, group names
  content/popover.js  in-page popover (shadow DOM), replace/copy
  ui/results.js       results panel shared by popover and toolbar popup
  popup/              toolbar popup
  credits/            credits and licenses page
data/                 built index, tagger, context vectors and fit projection (generated; CC BY-SA 4.0)
lm/                   the sentence model, for build-time scripts only (npm run fetch-lm; not in git or the package)
scripts/              data build, evaluation, icons, demo server
tests/                node:test suites
site/                 the website: landing page, privacy policy (npm run build-site)
store/                Web Store listing, images and launch checklist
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

The fit fingerprints come from the labelled sums in `data-src/distill/`
(without them, the build warns and leaves them out). To make them again,
fetch the sentence model (`npm run fetch-lm`), put Tatoeba's English
sentences (`eng_sentences.tsv`, from
[downloads.tatoeba.org](https://downloads.tatoeba.org/exports/per_language/eng/))
in `data-src/tatoeba/`, and run one labeller per shard (each checkpoints and
resumes; three together take about 3 hours for 226,000 examples):

```bash
LM_THREADS=6 node scripts/distill.mjs label-all --shard 0/3 --cap 60 --min-zipf 3
```

Retrain the part-of-speech tagger (downloads the 17 MB treebank once):

```bash
npm run build-tagger
```

### Measuring quality

`scripts/data/gold.txt` holds hand judgments for 242 common words and phrases: every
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
fails until you do). `scripts/gold-add.mjs` appends judgments written one
line per word (`big a | same: large, huge | bad: banging`):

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
`src/senses.js` on half the sentences and reports the other half, along
with the fit-fingerprint cutoff on each half:

```bash
npm run evaluate-context
```

Add `-- --lm` to see how much better it would be with the sentence model
(fetch it once with `npm run fetch-lm`). It runs in Node and caches its
scores in `data-src/`.

Check how often real words get any suggestions, over every noun, verb,
adjective and adverb in the treebank's 16,000 sentences:

```bash
node scripts/evaluate-coverage.mjs
```

Check your own lookups: turn on the private usage log in the toolbar popup,
use Better Words for a while, export the log, and run:

```bash
node scripts/analyze-log.mjs better-words-log-YYYY-MM-DD.json
```

It reports how often lookups found nothing, which groups you pick from and
how far down, and the lookups you closed without choosing anything, which
are the likeliest bad suggestions.

Hand fixes live in `scripts/data/overrides.txt`: `word pos: -a, -b` never
suggests those words, and `word pos: none` drops a reading that only shows
junk. `word pos [text]: +a, +b` adds words for a meaning WordNet lists
without synonyms: they belong to the meaning whose definition contains
*text*, so `fair a [light-colored]: +blond` offers *blond* for "fair hair"
but not for "a fair decision". Words judged *bad* in `gold.txt` are removed
automatically. Rebuild the index after editing.

Print the groups for specific words:

```bash
node scripts/inspect.mjs big walk utilize
```

Try the popover without installing the extension. Open
<http://localhost:8792/demo/>, select a word, and press Alt+Shift+W:

```bash
npm run demo
```

Check the real extension end to end. This loads it into a headless Chrome
with a throwaway profile, runs a few lookups through the service worker,
and times them. It then
loads a copy with site access granted (headless Chrome can't click Allow),
double-clicks words on a web page with the mouse, clicks the button that
appears, and times how long the panel takes. It also checks that the panel
never opens by itself, that clicking elsewhere dismisses the button, and
that a triple-click shows nothing:

```bash
npm run smoke
```

Build the Chrome Web Store upload (`dist/better-words-<version>.zip`, about
20 MB). It checks that everything the manifest and the scripts refer to is
included, and refuses to build if any shipped script contains a remote
address (Manifest V3's rule against remotely hosted code):

```bash
npm run package
```

Add `-- --package` to test the Web Store upload itself: it unpacks the zip
into a clean Chrome instead of loading this folder.

The launch steps are in `store/LAUNCH.md`, and the store listing text and
dashboard answers in `store/listing.md`. Re-render the store screenshots,
the promo tile, and the website's images (real popover, index and sentence
model, in headless Chrome) after changing the panel:

```bash
node scripts/store-assets.mjs
```

The website (landing page, privacy policy, support) is in `site/`. Set its
address, the store listing's address, the Stripe tip link and the contact
email in `site/site.json`, then build it into `dist/site/` for any static host.
Without `--release` it builds a preview with stand-ins for missing values;
with it, it refuses until they're set. Either way it checks every link and
image, and that nothing loads from another site:

```bash
npm run build-site -- --release
```

The icon has one master file, `icons/icon.svg`. After changing it, regenerate
the toolbar PNGs and the copy inside the double-click button, then the
store and website images (`node scripts/store-assets.mjs`):

```bash
npm run icons
```

Tuning tips: strength scales live in `scripts/data/intensity-scales.txt`
(one scale per line, softest to strongest). Most other behaviour is in
`scripts/lib/ranking.mjs`, where each group has a short, commented rule.

## Known limitations

- English only. You can look up phrases of up to three words, but only the
  ~2,700 common ones in the index ("give up", "point of view").
- The part of speech is right about 94% of the time for ambiguous words, on
  the treebank's held-out sentences; the buttons at the top switch it when
  the guess is wrong ("we went to the fair last weekend" opens on the
  adjective). The toolbar search has no sentence, so it
  opens on the most common reading.
- The meaning in use is picked right about 69% of the time on 318 test
  sentences (49% if it always took the most common meaning), and 48% of
  shown suggestions fit the sentence (41% without the fit fingerprints, 29%
  with no meaning picked). The sentence model itself reaches 55%, but isn't
  shipped (see How it works). Less common words mostly have no
  fingerprints yet, and the model rarely rejects some suggestions it
  should ("sunny" for "a bright student"), so neither do their
  fingerprints.
  The toolbar search has no sentence, so it shows every meaning.
- Before hand fixes, about 92% of shown words are judged right on held-out
  words; hand fixes cover the ~2,000 most common words, so rarer ones can
  still show odd WordNet senses.
- Replacing plain page text only changes what you see, until the page reloads.

## License

Code: MIT ([LICENSE](LICENSE)). Data (index, tagger, context vectors): CC BY-SA 4.0,
built from WordNet, Moby Thesaurus, OpenSubtitles and Wikipedia frequency
lists, GloVe, SemCor, the Universal Dependencies English Web Treebank and
Tatoeba's example sentences.
See [DATA-LICENSES.md](DATA-LICENSES.md); the extension shows all of these on
its credits page.
