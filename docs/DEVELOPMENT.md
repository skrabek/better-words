# Developing Better Words

How to build, test, measure and release it. What it does and how it works
is in the [README](../README.md).

## Setup

Requires Node 22+.

```bash
npm install
```

That installs only what the build and the checks need (about 80 MB). The
sentence model and its runtime, used to measure quality and to make the fit
fingerprints, are a separate download (about 450 MB, into `lm/`):

```bash
npm run fetch-lm
```

## Checks

```bash
npm test
```

runs the unit tests (`tests/`, against the built `data/`), then the type
check (`npm run check`: TypeScript reads the JSDoc in `src/`, nothing is
compiled; `src/globals.d.ts` declares the content scripts' shared globals)
and the linter (`npm run lint`, ESLint's recommended rules).

Check the real extension end to end. This loads it into a headless Chrome
with a throwaway profile, runs a few lookups through the service worker,
and times them. It then loads a copy with site access granted (headless
Chrome can't click Allow), double-clicks words on a web page with the
mouse, clicks the button that appears, and times how long the panel takes.
It also checks that the panel never opens by itself, that clicking
elsewhere dismisses the button, and that a triple-click shows nothing:

```bash
npm run smoke
```

Add `-- --package` to test the Web Store upload itself: it unpacks the zip
into a clean Chrome instead of loading this folder.

Try the popover without installing the extension. Open
<http://localhost:8792/demo/>, select a word, and press Alt+Shift+W:

```bash
npm run demo
```

## The data

Rebuild the index after changing the ranking, the scales, or `morph.js`. The
first run downloads the raw sources into `data-src/`: about 60 MB, plus
394 MB streamed once for the GloVe vectors (only the 17 MB we use is kept):

```bash
npm run build-data
```

`data/` is committed: it's what ships, and the fit fingerprints in it take
hours of the sentence model to make. Shards are written one headword per
line, sorted, so `git diff data/index` shows which words a change touched,
and git stores each rebuild as a small delta (the whole history packs to
about 25 MB).

The fit fingerprints come from the labelled sums in `data-src/distill/`
(without them, the build warns and leaves them out, so don't release a build
that printed that warning). To make them again, fetch the sentence model
(`npm run fetch-lm`), put Tatoeba's English sentences (`eng_sentences.tsv`,
from [downloads.tatoeba.org](https://downloads.tatoeba.org/exports/per_language/eng/))
in `data-src/tatoeba/`, and run one labeller per shard (each checkpoints and
resumes; three together take about 3 hours for 226,000 examples):

```bash
LM_THREADS=6 node scripts/distill.mjs label-all --shard 0/3 --cap 60 --min-zipf 3
```

Retrain the part-of-speech tagger (downloads the 17 MB treebank once):

```bash
npm run build-tagger
```

Hand fixes live in `scripts/data/overrides.txt`: `word pos: -a, -b` never
suggests those words, and `word pos: none` drops a reading that only shows
junk. `word pos [text]: +a, +b` adds words for a meaning WordNet lists
without synonyms: they belong to the meaning whose definition contains
*text*, so `fair a [light-colored]: +blond` offers *blond* for "fair hair"
but not for "a fair decision". Words judged *bad* in `gold.txt` are removed
automatically. Strength scales live in `scripts/data/intensity-scales.txt`
(one scale per line, softest to strongest). Most other behaviour is in
`scripts/lib/ranking.mjs`, where each group has a short, commented rule.
Rebuild the index after editing any of them.

Print the groups for specific words:

```bash
node scripts/inspect.mjs big walk utilize
```

## Measuring quality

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

Add `-- --lm` to either evaluation to see what the sentence model itself
would do (`scripts/lib/sentence-model.mjs` plugs it into `lookup()` as a
judge). It runs in Node and caches its scores in `data-src/`.

Check how often real words get any suggestions, over every noun, verb,
adjective and adverb in the treebank's 16,000 sentences:

```bash
node scripts/evaluate-coverage.mjs
```

## Design

Colours and fonts come from one place, `design/tokens.mjs`, built on the
ramps in `design/ramps.json` (eleven steps per hue, matched on CIE L*, from
the icon's two blues). After changing them:

```bash
npm run tokens
```

writes the values into the panel and popup (`src/ui/results.js`,
`src/popup/popup.css`), the double-click button, the credits page and the
website. `tests/tokens.test.mjs` fails if any of them is out of date, or if a
text pairing drops below its contrast minimum. Two choices the brand rules
couldn't follow are noted in `design/README.md`.

The icon has one master file, `icons/icon.svg`. After changing it, regenerate
the toolbar PNGs and the copy inside the double-click button:

```bash
npm run icons
```

Re-render the store screenshots, the promo tiles, and the website's images
(the real popover and index, in headless Chrome) after changing the panel or
the data:

```bash
node scripts/store-assets.mjs
```

## Releasing

Raise `version` in `manifest.json` (and `package.json`), then build the
Chrome Web Store upload (`dist/better-words-<version>.zip`, about 22 MB). It
checks that everything the manifest and the scripts refer to is included,
and refuses to build if any shipped script contains a remote address
(Manifest V3's rule against remotely hosted code):

```bash
npm run package
```

Then `npm run smoke -- --package`, and follow `store/LAUNCH.md`. The store
listing text and dashboard answers are in `store/listing.md`.

The website (landing page, privacy policy, support) is in `site/`. Set its
address, the store listing's address, the Stripe tip link and the contact
email in `site/site.json`, then build it into `dist/site/` for any static host.
Without `--release` it builds a preview with stand-ins for missing values;
with it, it refuses until they're set. Either way it checks every link and
image, and that nothing loads from another site:

```bash
npm run build-site -- --release
```
