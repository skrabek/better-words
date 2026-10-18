// Constants shared by the data build and the extension.

export const SHARD_COUNT = 256;

/** FNV-1a, so a lemma always lands in the same small index file. */
export function shardOf(lemma) {
  let h = 0x811c9dc5;
  for (let i = 0; i < lemma.length; i++) {
    h ^= lemma.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) % SHARD_COUNT;
}

/** Result groups, in display order: [key, label]. */
export const GROUPS = [
  ["closest", "Closest"],
  ["simpler", "Simpler"],
  ["stronger", "Stronger"],
  ["softer", "Softer"],
  ["formal", "More formal"],
  ["casual", "More casual"],
  ["precise", "More precise"],
  ["angle", "Another angle"]
];

export const POS_LABELS = { n: "noun", v: "verb", a: "adjective", r: "adverb" };
