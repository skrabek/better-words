// Word forms: reduce an inflected word to candidate lemmas ("running" ->
// "run", verb, -ing), and inflect a suggestion back into the same form
// ("sprint" -> "sprinting") so a replacement fits the sentence. Shared by
// the data build (scripts/build-data.mjs) and the extension at runtime.
// Plain rules plus small irregular tables — no dictionary lookups here;
// the caller checks which candidate lemmas actually exist.

// Irregular verbs: base, past, past participle.
const IRREGULAR_VERBS = `arise arose arisen|awake awoke awoken|be was been|bear bore borne|beat beat beaten|become became become|
begin began begun|bend bent bent|bet bet bet|bid bid bid|bind bound bound|bite bit bitten|bleed bled bled|blow blew blown|
break broke broken|breed bred bred|bring brought brought|build built built|burn burned burned|burst burst burst|buy bought bought|
cast cast cast|catch caught caught|choose chose chosen|cling clung clung|come came come|cost cost cost|creep crept crept|
cut cut cut|deal dealt dealt|dig dug dug|do did done|draw drew drawn|dream dreamed dreamed|drink drank drunk|drive drove driven|
eat ate eaten|fall fell fallen|feed fed fed|feel felt felt|fight fought fought|find found found|flee fled fled|fling flung flung|
fly flew flown|forbid forbade forbidden|forecast forecast forecast|forget forgot forgotten|forgive forgave forgiven|freeze froze frozen|
get got gotten|give gave given|go went gone|grind ground ground|grow grew grown|hang hung hung|have had had|hear heard heard|
hide hid hidden|hit hit hit|hold held held|hurt hurt hurt|keep kept kept|kneel knelt knelt|know knew known|lay laid laid|
lead led led|lean leaned leaned|leap leapt leapt|learn learned learned|leave left left|lend lent lent|let let let|lie lay lain|
light lit lit|lose lost lost|make made made|mean meant meant|meet met met|mislead misled misled|mistake mistook mistaken|
overcome overcame overcome|overtake overtook overtaken|pay paid paid|prove proved proven|put put put|quit quit quit|read read read|
rid rid rid|ride rode ridden|ring rang rung|rise rose risen|run ran run|say said said|see saw seen|seek sought sought|
sell sold sold|send sent sent|set set set|sew sewed sewn|shake shook shaken|shed shed shed|shine shone shone|shoot shot shot|
show showed shown|shrink shrank shrunk|shut shut shut|sing sang sung|sink sank sunk|sit sat sat|slay slew slain|sleep slept slept|
slide slid slid|sling slung slung|slit slit slit|speak spoke spoken|speed sped sped|spend spent spent|spin spun spun|spit spat spat|
split split split|spread spread spread|spring sprang sprung|stand stood stood|steal stole stolen|stick stuck stuck|sting stung stung|
stink stank stunk|stride strode stridden|strike struck struck|string strung strung|strive strove striven|swear swore sworn|
sweep swept swept|swell swelled swollen|swim swam swum|swing swung swung|take took taken|teach taught taught|tear tore torn|
tell told told|think thought thought|throw threw thrown|thrust thrust thrust|tread trod trodden|understand understood understood|
undertake undertook undertaken|undo undid undone|upset upset upset|wake woke woken|wear wore worn|weave wove woven|weep wept wept|
win won won|wind wound wound|withdraw withdrew withdrawn|withhold withheld withheld|withstand withstood withstood|wring wrung wrung|
write wrote written|overlook overlooked overlooked|foresee foresaw foreseen|oversee oversaw overseen|outdo outdid outdone|
rewrite rewrote rewritten|rebuild rebuilt rebuilt|retell retold retold|mistake mistook mistaken|misunderstand misunderstood misunderstood`
  .split("|").map((s) => s.trim().split(/\s+/)).filter((t) => t.length === 3);

const IRREGULAR_PLURALS = `man men|woman women|child children|person people|foot feet|tooth teeth|goose geese|mouse mice|louse lice|
ox oxen|die dice|leaf leaves|knife knives|life lives|wife wives|wolf wolves|half halves|self selves|shelf shelves|thief thieves|
loaf loaves|calf calves|elf elves|sheaf sheaves|crisis crises|thesis theses|analysis analyses|basis bases|hypothesis hypotheses|
diagnosis diagnoses|phenomenon phenomena|criterion criteria|datum data|medium media|curriculum curricula|cactus cacti|
fungus fungi|nucleus nuclei|stimulus stimuli|syllabus syllabi|index indices|appendix appendices|matrix matrices|
vertebra vertebrae|alumnus alumni|sheep sheep|deer deer|fish fish|series series|species species|aircraft aircraft|
hero heroes|potato potatoes|tomato tomatoes|echo echoes|veto vetoes|torpedo torpedoes`
  .split("|").map((s) => s.trim().split(/\s+/)).filter((t) => t.length === 2);

const IRREGULAR_ADJECTIVES = `good better best|well better best|bad worse worst|ill worse worst|far farther farthest|
little less least|many more most|much more most|old older oldest`
  .split("|").map((s) => s.trim().split(/\s+/)).filter((t) => t.length === 3);

// Verbs whose final syllable is stressed, so their last consonant doubles
// (begin -> beginning) even though they're multisyllabic.
const STRESS_FINAL = new Set(("admit begin commit compel confer control defer deter equip excel expel forbid forget " +
  "incur infer occur omit patrol permit prefer propel rebel recur refer regret submit transfer transmit upset").split(" "));

const VERB_BY_BASE = new Map(IRREGULAR_VERBS.map(([b, p, pp]) => [b, { past: p, pp }]));
const VERB_BY_FORM = new Map();
for (const [base, past, pp] of IRREGULAR_VERBS) {
  if (!VERB_BY_FORM.has(past)) VERB_BY_FORM.set(past, []);
  // When the past and the participle are the same word ("made", "said"),
  // lookup() decides from the sentence which one it is (participleContext).
  VERB_BY_FORM.get(past).push({ lemma: base, form: "past" });
  if (pp !== past) {
    if (!VERB_BY_FORM.has(pp)) VERB_BY_FORM.set(pp, []);
    VERB_BY_FORM.get(pp).push({ lemma: base, form: "pp" });
  }
}
const PLURAL_BY_SINGULAR = new Map(IRREGULAR_PLURALS.map(([s, p]) => [s, p]));
const SINGULAR_BY_PLURAL = new Map(IRREGULAR_PLURALS.map(([s, p]) => [p, s]));
const ADJ_BY_BASE = new Map(IRREGULAR_ADJECTIVES.map(([b, c, s]) => /** @type {[string, { cmp: string, sup: string }]} */ ([b, { cmp: c, sup: s }])));
const ADJ_BY_FORM = new Map(); // "better" -> good and well
for (const [base, cmp, sup] of IRREGULAR_ADJECTIVES) {
  for (const [word, form] of [[cmp, "cmp"], [sup, "sup"]]) {
    if (!ADJ_BY_FORM.has(word)) ADJ_BY_FORM.set(word, []);
    ADJ_BY_FORM.get(word).push({ lemma: base, form });
  }
}

const VOWELS = "aeiou";
const isVowel = (ch) => VOWELS.includes(ch);

export function countSyllables(word) {
  let total = 0;
  for (const part of word.toLowerCase().split(/[\s-]+/)) {
    const w = part.replace(/[^a-z]/g, "");
    if (!w) continue;
    if (w.length <= 3) { total += 1; continue; }
    const groups = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "").match(/[aeiouy]{1,2}/g);
    // "yi" is two syllables after a consonant ("try-ing", "fly-ing").
    total += Math.max(1, (groups ? groups.length : 1) + (w.match(/[^aeiou]yi/g) || []).length);
  }
  return Math.max(1, total);
}

// Consonant-vowel-consonant ending whose consonant doubles before -ed/-ing.
function doublesFinal(word) {
  const n = word.length;
  if (n < 3) return false;
  const [a, b, c] = word.slice(-3);
  if (isVowel(a) || !isVowel(b) || isVowel(c) || "wxy".includes(c)) return false; // "rain", "seat" fail on `a`
  return countSyllables(word) === 1 || STRESS_FINAL.has(word);
}

/**
 * Candidate lemmas for a single lowercase word, most likely first. The
 * caller keeps only the ones the dictionary actually has.
 * @param {string} word
 * @returns {Array<{ lemma: string, pos: "n"|"v"|"a"|"r", form: string }>}
 */
export function lemmaCandidates(word) {
  if (word.includes(" ")) return phraseCandidates(word);
  const out = [];
  /** @param {string} lemma @param {"n"|"v"|"a"|"r"} pos @param {string} form */
  const add = (lemma, pos, form) => {
    if (lemma && lemma.length > 1 && !out.some((c) => c.lemma === lemma && c.pos === pos && c.form === form)) out.push({ lemma, pos, form });
  };
  for (const pos of /** @type {const} */ (["n", "v", "a", "r"])) add(word, pos, "base");

  for (const c of VERB_BY_FORM.get(word) || []) add(c.lemma, "v", c.form);
  if (SINGULAR_BY_PLURAL.has(word)) add(SINGULAR_BY_PLURAL.get(word), "n", "pl");
  for (const c of ADJ_BY_FORM.get(word) || []) add(c.lemma, "a", c.form);

  const undouble = (stem) => (stem.length > 2 && stem.at(-1) === stem.at(-2) && !"lsz".includes(stem.at(-1)) ? stem.slice(0, -1) : null);

  if (word.endsWith("ies")) { add(word.slice(0, -3) + "y", "n", "pl"); add(word.slice(0, -3) + "y", "v", "3sg"); }
  if (/(s|x|z|ch|sh)es$/.test(word)) { add(word.slice(0, -2), "n", "pl"); add(word.slice(0, -2), "v", "3sg"); }
  if (word.endsWith("oes")) { add(word.slice(0, -2), "n", "pl"); add(word.slice(0, -2), "v", "3sg"); }
  if (word.endsWith("s") && !word.endsWith("ss")) { add(word.slice(0, -1), "n", "pl"); add(word.slice(0, -1), "v", "3sg"); }
  if (word.endsWith("men")) add(word.slice(0, -3) + "man", "n", "pl");

  if (word.endsWith("ing") && word.length > 4) {
    const stem = word.slice(0, -3);
    if (stem.endsWith("y") && word.endsWith("ying")) add(stem.slice(0, -1) + "ie", "v", "ing");
    add(stem, "v", "ing");
    add(stem + "e", "v", "ing");
    add(undouble(stem), "v", "ing");
  }
  if (word.endsWith("ed") && word.length > 3) {
    const stem = word.slice(0, -2);
    if (word.endsWith("ied")) add(word.slice(0, -3) + "y", "v", "past");
    add(stem, "v", "past");
    add(word.slice(0, -1), "v", "past");
    add(undouble(stem), "v", "past");
  }
  if (word.endsWith("est") && word.length > 4) {
    const stem = word.slice(0, -3);
    if (word.endsWith("iest")) add(word.slice(0, -4) + "y", "a", "sup");
    add(stem, "a", "sup"); add(stem + "e", "a", "sup"); add(undouble(stem), "a", "sup");
  }
  if (word.endsWith("er") && word.length > 3) {
    const stem = word.slice(0, -2);
    if (word.endsWith("ier")) add(word.slice(0, -3) + "y", "a", "cmp");
    add(stem, "a", "cmp"); add(stem + "e", "a", "cmp"); add(undouble(stem), "a", "cmp");
  }
  return out;
}

function inflectVerb(verb, form) {
  const irregular = VERB_BY_BASE.get(verb);
  if (form === "3sg") {
    if (verb === "be") return "is";
    if (verb === "have") return "has";
    if (/[^aeiou]y$/.test(verb)) return verb.slice(0, -1) + "ies";
    if (/(s|x|z|ch|sh|o)$/.test(verb)) return verb + "es";
    return verb + "s";
  }
  if (form === "past" || form === "pp") {
    if (irregular) return form === "past" ? irregular.past : irregular.pp;
    if (verb.endsWith("e")) return verb + "d";
    if (/[^aeiou]y$/.test(verb)) return verb.slice(0, -1) + "ied";
    if (doublesFinal(verb)) return verb + verb.at(-1) + "ed";
    return verb + "ed";
  }
  if (form === "ing") {
    if (verb.endsWith("ie")) return verb.slice(0, -2) + "ying";
    if (verb.endsWith("e") && !/(ee|ye|oe)$/.test(verb) && verb !== "be") return verb.slice(0, -1) + "ing";
    if (doublesFinal(verb)) return verb + verb.at(-1) + "ing";
    return verb + "ing";
  }
  return verb;
}

function inflectNoun(noun, form) {
  if (form !== "pl") return noun;
  if (PLURAL_BY_SINGULAR.has(noun)) return PLURAL_BY_SINGULAR.get(noun);
  if (/[^aeiou]y$/.test(noun)) return noun.slice(0, -1) + "ies";
  if (/(s|x|z|ch|sh)$/.test(noun)) return noun + "es";
  return noun + "s";
}

function inflectAdjective(adj, form) {
  if (form !== "cmp" && form !== "sup") return adj;
  const irregular = ADJ_BY_BASE.get(adj);
  if (irregular) return irregular[form];
  const syllables = countSyllables(adj);
  // One syllable, or two ending in a consonant and "y", "-le" or "-ow"
  // ("happy", "simple", "narrow", not "okay"); participles always take
  // "more" ("more tiring", "more bored").
  const participle = (adj.endsWith("ing") && adj.length > 5) || (adj.endsWith("ed") && adj.length > 4);
  const short = !participle && (syllables === 1 || (syllables === 2 && /(?:[^aeiou]y|[^aeiou]le|ow)$/.test(adj)));
  if (!short) return `${form === "cmp" ? "more" : "most"} ${adj}`;
  const suffix = form === "cmp" ? "er" : "est";
  if (adj.endsWith("e")) return adj + suffix.slice(1);
  if (/[^aeiou]y$/.test(adj)) return adj.slice(0, -1) + "i" + suffix;
  if (doublesFinal(adj)) return adj + adj.at(-1) + suffix;
  return adj + suffix;
}

// Adjectives that already mean the most and don't compare naturally
// ("most superb", "more perfect").
const ABSOLUTE = new Set(("absolute complete dead entire excellent exceptional fantastic flawless ideal impeccable " +
  "incomparable infinite matchless okay ok outstanding peerless perfect phenomenal prime superb supreme terrific " +
  "total ultimate unbeatable unique unparalleled unrivaled unsurpassed").split(" "));

/** Whether an adjective has a natural comparative and superlative (one word, not "superb"). */
export function isGradable(adj) {
  return !adj.includes(" ") && !ABSOLUTE.has(adj);
}

/** Whether a verb's past tense and past participle are the same word ("smashed", "said", not "took"). */
export function pastIsParticiple(verb) {
  return inflectVerb(verb, "past") === inflectVerb(verb, "pp");
}

/**
 * Puts a lemma into the given form. Multi-word lemmas inflect their first
 * word for verbs ("look into" -> "looking into") and their last word for
 * nouns ("credit card" -> "credit cards").
 * @param {string} lemma @param {"n"|"v"|"a"|"r"} pos @param {string} form
 */
export function inflect(lemma, pos, form) {
  if (!form || form === "base") return lemma;
  const words = lemma.split(" ");
  if (pos === "v") { words[0] = inflectVerb(words[0], form); return words.join(" "); }
  if (pos === "n") { words[words.length - 1] = inflectNoun(words[words.length - 1], form); return words.join(" "); }
  if (pos === "a" && words.length === 1) return inflectAdjective(lemma, form);
  return lemma;
}

/**
 * Base forms of a phrase: verb phrases inflect their first word ("gave up"
 * → "give up"), noun phrases their last ("high schools" → "high school");
 * the same rule inflect() uses in reverse.
 */
function phraseCandidates(phrase) {
  const words = phrase.split(" ");
  /** @type {ReturnType<typeof lemmaCandidates>} */
  const out = /** @type {const} */ (["n", "v", "a", "r"]).map((pos) => ({ lemma: phrase, pos, form: "base" }));
  for (const c of lemmaCandidates(words[0])) {
    if (c.pos === "v" && c.form !== "base") out.push({ lemma: [c.lemma, ...words.slice(1)].join(" "), pos: "v", form: c.form });
  }
  for (const c of lemmaCandidates(words.at(-1))) {
    if (c.pos === "n" && c.form !== "base") out.push({ lemma: [...words.slice(0, -1), c.lemma].join(" "), pos: "n", form: c.form });
  }
  return out;
}

/** Matches the replacement's capitalization to the original selection. */
export function matchCase(original, replacement) {
  if (original.length > 1 && original === original.toUpperCase() && /[A-Z]/.test(original)) return replacement.toUpperCase();
  if (/^[A-Z]/.test(original)) return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  return replacement;
}

/** Every surface form of a lemma, used by the build to total frequencies. */
export function allForms(lemma, pos) {
  const forms = { n: ["base", "pl"], v: ["base", "3sg", "past", "pp", "ing"], a: ["base", "cmp", "sup"], r: ["base"] }[pos];
  return [...new Set(forms.map((f) => inflect(lemma, pos, f)).filter((w) => !w.includes(" ") || lemma.includes(" ")))];
}
