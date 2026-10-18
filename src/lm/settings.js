// Whether the sentence model is used (on unless turned off in the popup).
const KEY = "sentenceModel.enabled";

export async function isSentenceModelOn() {
  return (await chrome.storage.local.get(KEY))[KEY] !== false;
}

export async function setSentenceModel(on) {
  await chrome.storage.local.set({ [KEY]: Boolean(on) });
}
