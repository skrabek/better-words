# Chrome Web Store listing

Everything the developer dashboard asks for, in the order it asks. The
images in this folder are rendered by `node scripts/store-assets.mjs`.

## Package

Upload `dist/better-words-<version>.zip` from `npm run package` (run
`npm run fetch-lm` first; the script refuses to build without the model).

## Store listing tab

**Name:** Better Words

**Summary** (from the manifest, 132 characters at most):

> Select a word, right-click, and get better words that fit your sentence: stronger, softer, simpler or more formal. Works offline.

**Description** (plain text; paste as is):

```
Better Words is a thesaurus that works where you write. Select a word on any page, right-click, and choose "Find better words" (or press Alt+Shift+W). A small panel opens next to the word with a short list of useful alternatives, grouped by what you're trying to do:

• Closest: the same meaning, best matches first
• Simpler: more common, shorter words
• Stronger / Softer: more or less intense ("good" → "excellent" or "decent")
• More formal / More casual: the same idea in a different register
• More precise: more specific words for the same idea
• Another angle: related ways to put it

IT READS YOUR SENTENCE
Better Words looks at the words around your selection. It works out whether you mean a noun, verb, adjective or adverb, follows the meaning you're using ("a bright kitchen" gets "radiant" and "dazzling"; "a bright student" gets "smart"), and leaves out suggestions that wouldn't fit. Suggestions match your word's form ("walking" → "strolling") and capitalization.

REPLACE IN ONE KEYSTROKE
In a text box or editor, press Enter to swap in the word (Ctrl+Z undoes it). On ordinary page text, Enter copies the word. Arrow keys move through the list; Esc closes it.

PRIVATE AND OFFLINE
Everything runs on your computer: the word index and a small language model are bundled with the extension. Nothing you select, and nothing about the page, is ever sent anywhere. No account, no ads, no analytics, no network requests.

ALSO
• Look up words and short phrases ("give up", "point of view")
• A search box in the toolbar button for any word
• Optional: a one-click button whenever you double-click a word
• Light and dark mode, full keyboard support
• An optional private usage log you can export to see how it does on your own writing (off by default; it never leaves your browser)

Built from open language data: WordNet, Moby Thesaurus, OpenSubtitles and Wikipedia word frequencies, GloVe, SemCor and the Universal Dependencies English Web Treebank. The sentence model is ALBERT, run with Transformers.js and ONNX Runtime. Full credits and licenses are in the extension.

English only. Works in Chrome 116 and later.
```

**Category:** Productivity → Tools (Education also fits).

**Language:** English.

**Graphic assets:**

| Field | File |
| --- | --- |
| Store icon (128×128) | `icons/icon-128.png` |
| Screenshots (1280×800) | `store/screenshot-1.png` to `store/screenshot-4.png`, in order |
| Small promo tile (440×280) | `store/promo-small.png` |
| Marquee promo tile (1400×560) | `store/promo-marquee.png` |

**Official URL / homepage:** the website's address (`siteUrl` in
`site/site.json`). The site is in `site/`; see store/LAUNCH.md.

**Support URL:** the website's support page, `<siteUrl>/support.html`, which
has the contact email (hello@skrabek.com), quick fixes and how to report a bad
suggestion.

## Privacy tab

**Single purpose:**

> Better Words suggests alternative words for a word or short phrase the user selects on a web page, using a dictionary and a language model bundled with the extension.

**Permission justifications:**

- **contextMenus:** Adds the "Find better words" item to the right-click
  menu when text is selected, which is how the user opens the extension.
- **activeTab:** Lets the extension open its suggestion panel on the tab
  where the user chose "Find better words" or pressed the shortcut, and
  only then. The extension has no host permissions and never runs on pages
  by itself.
- **scripting:** Injects the suggestion panel into that tab (under
  activeTab) so it can read the selected word and the sentence around it,
  and replace the word in a text field when the user asks.
- **storage:** Saves the user's settings (whether the sentence model is
  on, whether the optional usage log is on) and, only if the user turns it
  on, their private usage log. All of it stays in the browser.
- **offscreen:** Runs the bundled language model in an offscreen document,
  because the service worker can't. The model checks which suggestions
  fit the user's sentence. The document closes after 10 minutes without a
  lookup.
- **Host permission (optional, `<all_urls>`):** Requested only if the user
  turns on "Double-click button" in the toolbar popup, and given back when
  they turn it off; it isn't requested at install. It lets a small script
  on each page notice a double-clicked word and show a button that opens
  the suggestion panel (only for words the bundled index has suggestions
  for, checked on the device). The script only listens for double-clicks,
  reads nothing beyond the double-clicked word until the button is clicked,
  and sends nothing anywhere.

**Remote code:** No, I am not using remote code. (All JavaScript and
WebAssembly ship in the package. The extension's content security policy
allows `wasm-unsafe-eval` so the bundled WebAssembly model runtime can
run; nothing is fetched from the network.)

**Data usage:** check none of the data types. The extension reads the
selected word and nearby text to compute suggestions on the device, and
never transmits it, so nothing is collected in the Web Store's sense.
The optional usage log is stored only in the user's browser and is only
exported when the user clicks Export.

Then tick all three certifications (not sold to third parties, not used
for unrelated purposes, not used for creditworthiness or lending).

**Privacy policy URL:** `<siteUrl>/privacy.html` on the website.

## Distribution tab

Free, public, all regions.
