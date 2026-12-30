// Whether a word can be one Vietnamese syllable: initial + rhyme + tone (spec 2026-12-30-ai-de-xuat-quy-tac).
// Pure: the renderer may import it, so no node:* here.

const TONES = new Set(["̀", "́", "̃", "̉", "̣"]); // huyền, sắc, ngã, hỏi, nặng
const QUALITY = new Set(["̂", "̆", "̛"]); // circumflex, breve, horn
const LETTERS = new Set([..."aăâbcdđeêghiklmnoôơpqrstuưvxy"]);
const VOWELS = new Set([..."aăâeêioôơuưy"]);
const MARKED = new Set([..."ăâêôơư"]);
const FRONT = new Set([..."eêiy"]);

// Longest first, so "ngh" is tried before "ng" and "g".
const INITIALS = ["ngh", "ng", "nh", "gh", "gi", "kh", "ph", "th", "tr", "ch", "qu", "b", "c", "d", "đ", "g", "h", "k", "l", "m", "n", "p", "r", "s", "t", "v", "x", ""];

// Every rhyme without its tone. "iê" and "yê" are both accepted after any initial.
const RHYMES = new Set(
  [
    // open
    "a e ê i o ô ơ u ư y",
    "ai ao au ay âu ây eo êu ia iu oi ôi ơi ua ui uơ ưa ưi ưu iêu yêu uôi ươi ươu oa oe oai oay oao oeo uê uy uya uyu uây",
    // m, p
    "am ăm âm em êm im om ôm ơm um iêm yêm uôm ươm oam oăm",
    "ap ăp âp ep êp ip op ôp ơp up iêp ươp oap",
    // n, t
    "an ăn ân en ên in on ôn ơn un ưn iên yên uôn ươn oan oăn oen uân uyên uyn",
    "at ăt ât et êt it ot ôt ơt ut ưt iêt yêt uôt ươt oat oăt oet uât uyêt uyt",
    // ng, c
    "ang ăng âng eng ong ông ung ưng iêng yêng uông ương oang oăng uâng oong",
    "ac ăc âc ec oc ôc uc ưc iêc uôc ươc oac oăc ooc",
    // nh, ch
    "anh ênh inh oanh uênh uynh ach êch ich oach uêch uych",
  ]
    .join(" ")
    .split(" "),
);

/** Where the tone mark may sit in `rhyme` (indices). Both the old and the new style are accepted ("hòa" / "hoà"). */
function tonePlaces(rhyme: string): number[] {
  const ls = [...rhyme];
  const uo = rhyme.indexOf("ươ");
  if (uo !== -1) return [uo + 1];
  const vs = ls.map((c, i) => (VOWELS.has(c) ? i : -1)).filter((i) => i !== -1);
  const marked = vs.filter((i) => MARKED.has(ls[i]!));
  if (marked.length > 0) return [marked.at(-1)!];
  if (!VOWELS.has(ls.at(-1)!)) return [vs.at(-1)!];
  if (vs.length === 1) return [vs[0]!];
  if (vs.length === 2) return ["oa", "oe", "uy"].includes(rhyme) ? [0, 1] : [0];
  return [1];
}

/** Whether `initial` may stand before `rhyme` (spelling rules: "k"/"gh"/"ngh" before e ê i y, "c"/"g"/"ng" elsewhere). */
function fits(initial: string, rhyme: string): boolean {
  const first = rhyme[0]!;
  switch (initial) {
    case "c":
      return !FRONT.has(first);
    case "k":
      return FRONT.has(first);
    case "g":
      return !FRONT.has(first) || first === "i"; // "gì", "giếng": the i of "gi" is also the rhyme's
    case "ng":
      return !FRONT.has(first);
    case "gh":
      return "eêi".includes(first);
    case "ngh":
      return "eêi".includes(first) || rhyme.startsWith("uê"); // "nghuệch"
    case "qu":
      return first !== "o" && first !== "u";
    case "gi":
      return first !== "i";
    default:
      return true;
  }
}

const STOPS = /(c|ch|p|t)$/;

export function isVietnameseSyllable(word: string): boolean {
  const lower = word.normalize("NFC").toLowerCase();
  if (lower === "") return false;
  // Split the tone off: each letter keeps its quality marks, the tone is remembered by position.
  const letters: string[] = [];
  let tone = "", toneAt = -1;
  for (const c of lower.normalize("NFD")) {
    if (TONES.has(c)) {
      if (tone !== "" || letters.length === 0) return false;
      tone = c;
      toneAt = letters.length - 1;
    } else if (QUALITY.has(c)) {
      if (letters.length === 0) return false;
      letters[letters.length - 1] += c;
    } else {
      letters.push(c);
    }
  }
  const base = letters.map((l) => l.normalize("NFC"));
  if (!base.every((l) => LETTERS.has(l))) return false;
  if (toneAt !== -1 && !VOWELS.has(base[toneAt]!)) return false;
  const s = base.join("");
  for (const initial of INITIALS) {
    if (!s.startsWith(initial)) continue;
    const rhyme = s.slice(initial.length);
    if (rhyme === "" || !RHYMES.has(rhyme) || !fits(initial, rhyme)) continue;
    if (STOPS.test(rhyme) && tone !== "́" && tone !== "̣") continue;
    if (toneAt !== -1 && !tonePlaces(rhyme).includes(toneAt - [...initial].length)) continue;
    return true;
  }
  return false;
}
