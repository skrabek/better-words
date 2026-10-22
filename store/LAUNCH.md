# Launch checklist

## Ready

- **The package.** `npm run package` builds `dist/better-words-1.0.0.zip`
  (87.6 MB, 299 files). It checks that every file the manifest and scripts
  refer to is included, and that the name and description fit the Web Store's
  limits.
- **Tested as shipped.** `npm run smoke -- --package` unpacks that zip into a
  clean Chrome and runs it end to end: popup defaults, lookups with and
  without the sentence model, and the double-click button (the panel never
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

The first submission (item `gfjpfjcokakiohfpeaomgdmhbgkiidak`) was rejected
for keyword spam ("Yellow Argon"): the description listed the data sources
and model by name. That paragraph is now a one-line credits pointer.

1. **Fix the listing.** In the dashboard's Store listing tab, replace the
   description with the one in `store/listing.md` (the only change is the
   second-to-last paragraph, now "Built from open language data. Full
   credits and licenses are in the extension.").
2. **Publish the website.** It lives at
   `https://projects.skrabek.com/better-words` as part of the projects site
   (`C:UsersskrabDocumentsprojects-site`): run `node build.mjs` there
   and upload its `dist/` (with the `.htaccess` files) to the
   `projects.skrabek.com` document root on Bluehost. Then open
   `https://projects.skrabek.com/better-words/privacy.html` in a private
   window to check it's public over https.
3. **Check the dashboard URLs:** homepage
   `https://projects.skrabek.com/better-words/`, privacy policy
   `…/better-words/privacy.html`, support `…/better-words/support.html`.
4. **Resubmit for review.** The optional access to all sites and the
   bundled WebAssembly model may still get a closer look; the
   justifications in `store/listing.md` explain both.
5. **After approval:** install from the store in a fresh Chrome profile and
   try the right-click menu, the shortcut, and the double-click button. The
   site's Add to Chrome buttons already point at the listing
   (`storeUrl` in `site/site.json`).

## Every update after launch

Raise `version` in `manifest.json`, then `npm test`, `npm run package` and
`npm run smoke -- --package`, and upload the new zip. If the panel changed,
re-render the images with `node scripts/store-assets.mjs`.
