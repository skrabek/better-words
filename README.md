<div align="center">

<img src="icons/icon.svg" width="88" height="88" alt="">

# Better Words

A fast, offline thesaurus for Chrome that reads the sentence, not just the word.

**[See the website](https://projects.skrabek.com/better-words/)** · [More projects](https://projects.skrabek.com/) · Made by [Skrabek](https://skrabek.com/)

<a href="https://projects.skrabek.com/better-words/"><img src=".github/readme/words-fit.gif" alt="A bright student becomes a smart student, a bright kitchen becomes radiant, a hot curry becomes spicy, and utilize becomes use"></a>

</div>

Select a word on any page, right-click, and choose **Find better words**.

<details>
<summary><b>See the panel at work</b></summary>
<br>

<img src=".github/readme/words-replace.gif" alt="In a text box, utilize becomes use, important becomes significant and purchase becomes get, each with one press of Enter">

</details>

You get a short list of useful alternatives,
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
*dazzling*. It drops suggestions that wouldn't fit the sentence, offers the
phrase when a verb comes with its particle ("give up" → *quit*), and says
when there's nothing to suggest: a function word ("can" in "I can go") or a
name ("I met Bill").

You can select a single word or a short phrase of up to three words ("give
up", "point of view").

Suggestions match the word's form ("walking" → "strolling", "was smashed" →
"was broken", "bigger" → "larger"), its capitalization and a possessive
("dog's" → "puppy's"). In a text box or editable area, **Enter** replaces the
word (and **Ctrl+Z** undoes it). On ordinary page text, **Enter** copies the
word, and **R** swaps it on the page as a preview, with Undo.

## Privacy

Everything runs locally from about 30 MB of bundled word data: the word
index, a part-of-speech model and compact word vectors. There are no network
requests, no analytics and no cloud or paid APIs. Nothing about the page or
your selection leaves the browser, and nothing is stored. The extension asks
for the fewest permissions it needs:

- `contextMenus` adds the right-click item.
- `activeTab` + `scripting` let the popover open on the page you clicked, and
  only when you ask. By default there are no host permissions and nothing
  runs on pages in the background.
- Access to all sites is optional, requested only if you turn on
  **Button on double-click** in the toolbar popup. A small script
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
| Open | Right-click a selection → **Find better words**, or press **Alt+Shift+W** (a caret on a word is enough; it works in editors inside frames too). Change the shortcut at `chrome://extensions/shortcuts`. |
| Move between words | Arrow keys (up/down jump between groups), Home/End |
| Use a word | Enter or click: replaces in a text field, copies elsewhere |
| Copy | C |
| Replace on the page (preview) | R, then Undo if you want it back |
| Switch noun/verb/… | The buttons at the top |
| Close | Esc (focus goes back where it was) or click outside |

The toolbar button opens a search box for looking up any word (with "Did
you mean" spellings when a word isn't found), the **Button on double-click**
setting (off by default: double-click a word on any page and a small "Better
words" button appears by the cursor; click it to open the panel, or ignore it
and it goes away), and the credits.

The popover matches the page it opens on (light or dark), respects reduced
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
  `scripts/lib/sentence-model.mjs`): ALBERT (large v2) puts each suggestion
  into a sentence as a fill-in-the-blank ("a nice (or ___) distinction") and
  scores how well it fits. The extension doesn't ship it (Manifest V3 forbids
  remotely hosted code, and version 1.0's model runtime contained a CDN
  address). It's used to measure quality and to teach the extension, as
  plain data:
- **Fit fingerprints** (`scripts/distill.mjs`, `scripts/lib/fit-prints.mjs`):
  the model reads 226,000 example sentences (SemCor, the treebank and
  Tatoeba) and decides which of the word's suggestions fit each one. For
  each suggestion with at least 20 examples, the index stores the direction
  from the sentences where it didn't fit to those where it did, in a
  64-number summary of the GloVe context (`data/fit-basis.bin` is the
  projection). At lookup time, a suggestion whose fingerprint scores below
  zero is left out (`fitDrop` in `src/senses.js`), but the best-fitting one
  always stays. 26,900 suggestions across 13,100 readings have one,
  including about 70% of the most common words' readings.

```
manifest.json
src/
  background.js       context menu, shortcut, lookups (service worker)
  frames.js           which frame has the focus (for the shortcut)
  double-click.js     turns the double-click trigger on and off
  lookup.js           selection → grouped, inflected suggestions
  morph.js            lemmas and inflection (shared with the build)
  tagger.js           part-of-speech tagger (shared with its training script)
  senses.js           picks the meaning in use (shared with the build)
  shared.js           shard hashing, group names
  content/popover.js  in-page popover (shadow DOM), replace/copy
  content/double-click.js  the page script for the double-click trigger
  ui/results.js       results panel shared by popover and toolbar popup
  popup/              toolbar popup
  credits/            credits and licenses page
data/                 built index, tagger, context vectors and fit projection (generated; CC BY-SA 4.0)
design/               colour ramps and design tokens (npm run tokens)
lm/                   the sentence model and its runtime, for build-time scripts only (npm run fetch-lm; not in git or the package)
scripts/              data build, evaluation, packaging, store images
tests/                node:test suites
site/                 the website: landing page, privacy policy, support
store/                Web Store listing, images and launch checklist
demo/                 test page for the popover outside the extension
docs/DEVELOPMENT.md   building, testing, measuring quality, releasing
```

To work on it, see [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Known limitations

- English only. You can look up phrases of up to three words, but only the
  ~2,700 common ones in the index ("give up", "point of view").
- The part of speech is right about 94% of the time for ambiguous words, on
  the treebank's held-out sentences; the buttons at the top switch it when
  the guess is wrong ("we went to the fair last weekend" opens on the
  adjective). The toolbar search has no sentence, so it opens on the most
  common reading and shows every meaning.
- The meaning in use is picked right about 69% of the time on 318 test
  sentences (49% if it always took the most common meaning), and 48% of
  shown suggestions fit the sentence (41% without the fit fingerprints, 29%
  with no meaning picked). The sentence model itself reaches 55%, but isn't
  shipped (see How it works). Less common words mostly have no
  fingerprints yet, and the model rarely rejects some suggestions it
  should ("sunny" for "a bright student"), so neither do their
  fingerprints.
- Before hand fixes, about 92% of shown words are judged right on held-out
  words; hand fixes cover the ~2,000 most common words, so rarer ones can
  still show odd WordNet senses.
- A capitalized common word used as a name in the middle of a longer name
  ("Bill Gates") still gets suggestions; one on its own ("I met Bill") doesn't.
- Replacing plain page text only changes what you see, until the page reloads.

## License

Code: MIT ([LICENSE](LICENSE)). Data (index, tagger, context vectors): CC BY-SA 4.0,
built from WordNet, Moby Thesaurus, OpenSubtitles and Wikipedia frequency
lists, GloVe, SemCor, the Universal Dependencies English Web Treebank and
Tatoeba's example sentences.
See [DATA-LICENSES.md](DATA-LICENSES.md); the extension shows all of these on
its credits page.
