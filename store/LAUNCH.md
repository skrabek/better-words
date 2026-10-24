# Launch checklist

## Ready

- **The package.** `npm run package` builds `dist/better-words-1.1.0.zip`
  (about 22 MB). It checks that every file the manifest and scripts refer to
  is included, that the name and description fit the Web Store's limits, and
  that no shipped script contains a remote address.
- **Tested as shipped.** `npm run smoke -- --package` unpacks that zip into a
  clean Chrome and runs it end to end: popup defaults, lookups, and the
  double-click button (the panel never
  opens by itself; clicking the button opens it in well under half a second;
  nothing shows on a triple-click).
- **Store listing.** Text, category, permission justifications, data-use
  answers and the remote-code answer are in `store/listing.md`, in the order
  the dashboard asks for them.
- **Images.** Four 1280×800 screenshots, the 440×280 small promo tile and
  the 1400×560 marquee tile (all 24-bit PNG, no alpha) in
  `store/`, rendered from the real panel by `node scripts/store-assets.mjs`.
- **Website.** `site/`: a landing page, the privacy policy, and support in
  the FAQ. No cookies, analytics or third-party requests. `npm run
  build-site` builds it into `dist/site/` and checks every link and image.

## Left to do, in order

Two rejections so far, both fixed:

- **Yellow Argon (keyword spam):** the description listed the data sources
  and model by name. It now says only "Built from open language data. Full
  credits and licenses are in the extension."
- **Blue Argon (remotely hosted code):** the bundled sentence-model runtime
  (Transformers.js) contained a CDN address. Version 1.0.1 ships without
  the model or its runtime: every script in the package is the extension's
  own, and `npm run package` refuses to build if a shipped script contains
  a remote address. The `offscreen` permission and the WebAssembly
  security rule are gone with it.

1. **Upload `dist/better-words-1.0.1.zip`** to the existing item
   (`gfjpfjcokakiohfpeaomgdmhbgkiidak`), replacing 1.0.0.
2. **Update the listing** from `store/listing.md`: the description (the
   "PRIVATE AND OFFLINE" paragraph no longer mentions a language model),
   the single purpose, the permission justifications (no `offscreen`), and
   the remote-code answer. Replace the screenshots and promo tiles with the
   re-rendered ones in `store/`.
3. **Publish the website:** in `C:\Users\skrab\Documents\projects-site`,
   run `node build.mjs` and upload its `dist/` (with the `.htaccess`
   files) to the `projects.skrabek.com` document root. Check
   `https://projects.skrabek.com/better-words/privacy.html` loads over https.
4. **Check the dashboard URLs:** homepage
   `https://projects.skrabek.com/better-words/`, privacy policy
   `…/better-words/privacy.html`, support `…/better-words/support.html`.
5. **Resubmit.**
6. **After approval:** install from the store in a fresh Chrome profile and
   try the right-click menu, the shortcut, and the double-click button.

## Version 1.1.0 (after 1.0.1 is approved)

A data update: the index gains fit fingerprints, distilled at build time
from the sentence model, so lookups leave out more suggestions that don't
fit the sentence (48% of shown suggestions fit, up from 41%). No new
permissions, no model or runtime in the package, and the listing text
stays as it is.

1. Wait for 1.0.1 to be approved.
2. Upload `dist/better-words-1.1.0.zip` to the same item.
3. Replace `screenshot-3.png`, `screenshot-4.png` and the marquee tile with
   the re-rendered ones in `store/` (they show 1.1's suggestions: "happy"
   no longer offers "content", "big" drops "colossal"), and submit.
4. Once 1.1 is live, publish the website again (step 3 above): its images
   and copy describe 1.1 ("running for mayor gets campaign, not dash").

## Every update after launch

Raise `version` in `manifest.json`, then `npm test`, `npm run package` and
`npm run smoke -- --package`, and upload the new zip. If the panel changed,
re-render the images with `node scripts/store-assets.mjs`.
