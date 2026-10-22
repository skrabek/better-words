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

1. **Website address:** done. `siteUrl` is `https://betterwords.skrabek.com`
   and `contactEmail` is hello@skrabek.com (`site/site.json`). In Bluehost,
   create the `betterwords` subdomain and turn on SSL for it. `storeUrl`
   comes in step 4.
2. **Developer account.** Register at the
   [Chrome Web Store developer dashboard](https://chrome.google.com/webstore/devconsole)
   (a one-time registration fee) and verify your contact email there.
3. **Build and check:**
   ```
   npm install
   npm run fetch-lm
   npm test
   npm run package
   npm run smoke -- --package
   ```
4. **Create the item.** In the dashboard, add a new item and upload
   `dist/better-words-1.0.0.zip`. The draft gets its ID straight away: copy
   the listing address (`https://chromewebstore.google.com/detail/…`) into
   `storeUrl` in `site/site.json`.
5. **Publish the website on Bluehost.** Run `npm run build-site -- --release`
   (it refuses to build until all three values are set). Then upload
   everything in `dist/site/` to the subdomain's folder. Use Bluehost's File
   Manager or FTP. Include the hidden `.htaccess` file (in File Manager, turn
   on "Show hidden files"); it sets the security and caching headers. Then
   open `<siteUrl>/privacy.html` in a private window to check it's public,
   and make sure the address uses https (Bluehost's free SSL).
6. **Fill in the dashboard** from `store/listing.md`: Store listing, Privacy
   (privacy policy URL: `<siteUrl>/privacy.html`; support URL:
   `<siteUrl>/support.html`), and Distribution (free, public).
7. **Submit for review.** First reviews can take several days. The optional
   access to all sites and the bundled WebAssembly model may lead to a closer
   look; the justifications in `store/listing.md` explain both.
8. **After approval:** install from the store in a fresh Chrome profile and
   try the right-click menu, the shortcut, and the double-click button.

## Every update after launch

Raise `version` in `manifest.json`, then `npm test`, `npm run package` and
`npm run smoke -- --package`, and upload the new zip. If the panel changed,
re-render the images with `node scripts/store-assets.mjs`.
