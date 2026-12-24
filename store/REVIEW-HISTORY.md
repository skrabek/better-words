# Chrome Web Store review history

What the reviews said and what changed, so the same thing doesn't come back.

## 1.0.0: rejected twice

- **Yellow Argon (keyword spam).** The description listed the data sources
  and the model by name. It now says only "Built from open language data.
  Full credits and licenses are in the extension." Don't list sources,
  libraries or model names in the store description; credits belong on the
  extension's credits page and the website.
- **Blue Argon (remotely hosted code).** The bundled sentence-model runtime
  (Transformers.js) contained a CDN address. Version 1.0.1 ships without the
  model or its runtime: every script in the package is the extension's own,
  and `npm run package` refuses to build if a shipped script contains a
  remote address. The `offscreen` permission and the WebAssembly security
  rule went with it. The model is now build-time only (`lm/`, from
  `npm run fetch-lm`); what the extension learns from it ships as plain data
  (the fit fingerprints in 1.1).

## 1.0.1: resubmitted

Fixes for both rejections; listing updated to match (`store/listing.md`).

## 1.1.0: not yet submitted

No new permissions, and one fewer (`storage`, with the usage log gone). See
`store/LAUNCH.md`.
