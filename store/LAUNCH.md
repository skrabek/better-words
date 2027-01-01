# Launch checklist

What's left to do for each release, in order. What the reviews said before
is in `store/REVIEW-HISTORY.md`; the listing text and dashboard answers are
in `store/listing.md`.

## Now: 1.0.1 (resubmitted after two rejections)

1. **Upload `dist/better-words-1.0.1.zip`** to the existing item
   (`gfjpfjcokakiohfpeaomgdmhbgkiidak`), replacing 1.0.0.
2. **Update the listing** from the 1.0.1 version of `store/listing.md`
   (`git show 7c83f7b:store/listing.md`): the description, the single
   purpose, the permission justifications (no `offscreen`) and the
   remote-code answer.
3. **Check the dashboard URLs:** homepage
   `https://projects.skrabek.com/better-words/`, privacy policy
   `…/better-words/privacy.html`, support `…/better-words/support.html`.
4. **Resubmit**, and wait for approval.

## Next: 1.1.0 (after 1.0.1 is approved)

What changes for users:

- **Fit fingerprints.** Suggestions that don't fit the sentence are left out
  (48% of shown suggestions fit, up from 41%).
- **Word forms.** Participles ("was smashed" → "broken"), possessives
  ("dog's" → "puppy's") and phrasal verbs ("give up" → "quit") are handled,
  names get no suggestions, and odd comparatives ("most superb") are gone.
- **Where it works.** Text boxes inside web components, and the keyboard
  shortcut in editors inside frames.
- **The panel matches the page's light or dark theme.** The colours are
  unified with the icon and the website.
- **Toolbar popup.** It's redesigned, with "Did you mean" spellings.
- **The usage log is gone,** and the `storage` permission with it.

Steps:

1. Wait for 1.0.1 to be approved.
2. `npm test`, `npm run package`, `npm run smoke -- --package`.
3. Upload `dist/better-words-1.1.0.zip` (about 22 MB) to the same item.
4. **Update the listing** from `store/listing.md`: the description (no usage
   log line), the permission justifications (no `storage`) and the data-use
   answer.
5. **Replace every image** with the re-rendered ones in `store/`: the four
   screenshots, the small promo tile and the marquee (the panel's colours
   and suggestions changed). Then submit.
6. **Once 1.1 is live, publish the website:** in
   `C:\Users\skrab\Documents\projects-site`, run `node build.mjs` and upload
   its `dist/` (with the `.htaccess` files) to the `projects.skrabek.com`
   document root. Its copy and images describe 1.1 (no usage log, "running
   for mayor gets campaign, not dash"), and its privacy policy says nothing
   is stored.
7. Install from the store in a fresh Chrome profile and try the right-click
   menu, the shortcut, the toolbar search and the double-click button.

## Every update after launch

Raise `version` in `manifest.json` and `package.json`, then `npm test`,
`npm run package` and `npm run smoke -- --package`, and upload the new zip.
If the panel or the data changed, re-render the images with
`node scripts/store-assets.mjs`. If the permissions or what's stored
changed, update `store/listing.md`, and on the website the privacy policy
(`privacy.html`) and the permissions list (`index.html`). The website is in the
`projects-site` project, in `sites/better-words/`.
