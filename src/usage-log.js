// An optional, private log of lookups, kept only in this browser (the
// extension's own chrome.storage.local) and only when turned on in the
// toolbar popup. It exists so you can see how Better Words does on your own
// writing: export it as JSON and run scripts/analyze-log.mjs on it.
//
// Each entry: when, the selected text and its sentence, the part of speech
// and meaning chosen, which groups were shown, and what happened next
// (replaced, copied, previewed, or closed). No page addresses are stored.

const ENABLED_KEY = "usageLog.enabled";
const ENTRIES_KEY = "usageLog.entries";
export const MAX_ENTRIES = 5000;

export async function isLogging() {
  return Boolean((await chrome.storage.local.get(ENABLED_KEY))[ENABLED_KEY]);
}

export async function setLogging(on) {
  await chrome.storage.local.set({ [ENABLED_KEY]: Boolean(on) });
}

export async function getEntries() {
  return (await chrome.storage.local.get(ENTRIES_KEY))[ENTRIES_KEY] || [];
}

export async function clearEntries() {
  await chrome.storage.local.remove(ENTRIES_KEY);
}

// Writes are queued so a lookup and its outcome can't overwrite each other.
let queue = Promise.resolve();
const withEntries = (change) => (queue = queue.then(async () => {
  const entries = await getEntries();
  const result = change(entries);
  await chrome.storage.local.set({ [ENTRIES_KEY]: entries.slice(-MAX_ENTRIES) });
  return result;
}));

/**
 * Records a lookup (if logging is on) and returns its id, or null.
 * @param {{ text: string, before?: string, after?: string, source: string }} request
 * @param {object} result what lookup() returned
 */
export async function logLookup(request, result) {
  if (!(await isLogging())) return null;
  const reading = result.readings?.[0];
  const entry = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    at: new Date().toISOString(),
    source: request.source,
    text: request.text,
    before: request.before || "",
    after: request.after || "",
    found: Boolean(reading),
    sentenceModel: Boolean(result.sentenceModel),
    error: result.error || null,
    lemma: reading?.lemma ?? null,
    pos: reading?.pos ?? null,
    readings: result.readings?.map((r) => `${r.lemma}|${r.pos}`) ?? [],
    shown: reading ? Object.fromEntries(reading.groups.map((g) => [g.keys.join("+"), g.words])) : {},
    outcome: null
  };
  await withEntries((entries) => entries.push(entry));
  return entry.id;
}

/**
 * Records what happened after a lookup.
 * @param {string} id @param {{ action: "replace"|"copy"|"preview"|"closed", word?: string, group?: string, reading?: string }} outcome
 */
export async function logOutcome(id, outcome) {
  if (!id) return;
  await withEntries((entries) => {
    const entry = entries.findLast((e) => e.id === id);
    if (entry && !entry.outcome) entry.outcome = { ...outcome, at: new Date().toISOString() };
  });
}
