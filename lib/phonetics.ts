import { normalizeMyanmarCombining } from "./burmese";

/**
 * Chess-domain phonetic normalization and matching helpers.
 *
 * Covers:
 * - Multi-script digit/letter canonicalization (Myanmar, fullwidth, Arabic-Indic)
 * - English & Romanized-Burmese phonetic encoding + articulatory edit distance
 * - Multi-word phonetic piece/connector phrase normalization
 * - Glued compound token splitting (e.g. "nye4go", "myinf3ko", "effthree")
 * - Context-aware Myanmar file/rank recovery (resolving "အိတ်" between h and 8)
 */

const MYANMAR_DIGITS: Record<string, string> = {
  "၀": "0",
  "၁": "1",
  "၂": "2",
  "၃": "3",
  "၄": "4",
  "၅": "5",
  "၆": "6",
  "၇": "7",
  "၈": "8",
  "၉": "9",
};

const ARABIC_INDIC_DIGITS: Record<string, string> = {
  "٠": "0",
  "١": "1",
  "٢": "2",
  "٣": "3",
  "٤": "4",
  "٥": "5",
  "٦": "6",
  "٧": "7",
  "٨": "8",
  "٩": "9",
  "۰": "0",
  "۱": "1",
  "۲": "2",
  "۳": "3",
  "۴": "4",
  "۵": "5",
  "۶": "6",
  "۷": "7",
  "۸": "8",
  "۹": "9",
};

/**
 * Normalize Myanmar digits, Arabic-Indic digits, fullwidth ASCII letters/digits,
 * and non-standard Myanmar Unicode combining orders.
 */
export function normalizeUnicodeScripts(text: string): string {
  let out = normalizeMyanmarCombining(text);
  // Fullwidth ASCII letters & digits (common from CJK/Japanese IMEs).
  out = out.replace(/[\uFF01-\uFF5E]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0xfee0),
  );
  out = out.replace(/[၀-၉]/g, (d) => MYANMAR_DIGITS[d] ?? d);
  out = out.replace(/[٠-٩۰-۹]/g, (d) => ARABIC_INDIC_DIGITS[d] ?? d);
  return out;
}

/**
 * Multi-word English and romanized-Burmese phrases that speech recognizers
 * frequently split across spaces or hyphens.
 */
export const PHONETIC_PHRASES: Array<[RegExp, string]> = [
  // Burmese romanized pieces & connectors across Yangon, Mandalay, and English accents
  [/\b(?:m[eiy]|be|mee)[\s-]*(?:ba|bar|bi|bu|by|pa|par|pu|phu|fu|pha)[\s-]*(?:ya|yar|yah|yas|a)\b/g, "queen"],
  [/\b(?:may|me|mi|my)[\s-]*(?:ba|pa|bya|bia)[\s-]*(?:ya|yar|yah)?\b/g, "queen"],
  [/\b(?:ba|bah|bar|bu|bo|pa|by|buy)[\s-]*(?:yin|ying|yun|yan|yein|yeen|yee|in|eing)\b/g, "king"],
  [/\b(?:ga|ka|gu)[\s-]*(?:nay|ne|nei|ney)\b/g, "from"],
  [/\b(?:can|gun)\s+a\b/g, "from"],
  [/\b(?:phan|phann|fan|fann|pfan|fahn|fun|phun|fawn|pahn|fang)\b/g, "takes"],
  [/\b(?:my|may|me|mee|mi|ma)[\s-]*(?:in|ing|an|een|ee|end|yin)\b/g, "knight"],
  [/\b(?:k|ch|t)[\s-]*(?:yi|yee|ee)\b/g, "rook"],
  [/\bsit[\s-]*(?:tha|thar|ta|tar)\b/g, "pawn"],
  // English ASR multi-word mishearings
  [/\b(?:be|b|big|bit|the|by)\s+sharp\b/g, "bishop"],
  [/\b(?:big|bit|the|by|be)\s+shop\b/g, "bishop"],
  [/\bfish\s+up\b/g, "bishop"],
  [/\bgood\s+night\b/g, "knight"],
  [/\b(?:takes|take|captures|capture)\s+on\b/g, "takes"],
];

export const PHONETIC_PIECE_HOMOPHONES: Record<string, string> = {
  // Burmese romanization across diverse accents & English-ASR spellings.
  myin: "knight",
  myint: "knight",
  mying: "knight",
  myeen: "knight",
  myee: "knight",
  mye: "knight",
  myan: "knight",
  mayan: "knight",
  mayun: "knight",
  mayin: "knight",
  mian: "knight",
  mien: "knight",
  min: "knight",
  ming: "knight",
  mean: "knight",
  meen: "knight",
  meang: "knight",
  mhin: "knight",
  myhin: "knight",
  nyin: "knight",
  nying: "knight",
  nyeen: "knight",
  bayin: "king",
  baying: "king",
  bayun: "king",
  bayan: "king",
  bayein: "king",
  bahin: "king",
  payin: "king",
  buyin: "king",
  boyin: "king",
  bain: "king",
  brian: "king",
  bryan: "king",
  byron: "king",
  buying: "king",
  bearing: "king",
  mibaya: "queen",
  mebaya: "queen",
  mipaya: "queen",
  miphuya: "queen",
  mifuya: "queen",
  mibuya: "queen",
  mebuya: "queen",
  mibayar: "queen",
  mebayar: "queen",
  mibia: "queen",
  mebia: "queen",
  mibya: "queen",
  mebya: "queen",
  mipuya: "queen",
  mepuya: "queen",
  kyi: "rook",
  kyee: "rook",
  kye: "rook",
  khee: "rook",
  chi: "rook",
  chee: "rook",
  che: "rook",
  key: "rook",
  kee: "rook",
  ki: "rook",
  gyi: "rook",
  gyee: "rook",
  chyi: "rook",
  tchi: "rook",
  tchee: "rook",
  jyi: "rook",
  hle: "rook",
  hlay: "rook",
  hlai: "rook",
  hlei: "rook",
  shle: "rook",
  sin: "bishop",
  seen: "bishop",
  scene: "bishop",
  hsin: "bishop",
  hsing: "bishop",
  hseen: "bishop",
  sinn: "bishop",
  sen: "bishop",
  seng: "bishop",
  shin: "bishop",
  thin: "bishop",
  saint: "bishop",
  cent: "bishop",
  tsin: "bishop",
  sain: "bishop",
  sein: "bishop",
  cin: "bishop",
  zinc: "bishop",
  nai: "pawn",
  nain: "pawn",
  naen: "pawn",
  nayi: "pawn",
  nye: "pawn",
  naing: "pawn",
  ny: "pawn",
  sitta: "pawn",
  sithar: "pawn",
  citta: "pawn",
  // Knight mishearings
  night: "knight",
  nite: "knight",
  nigh: "knight",
  nait: "knight",
  naight: "knight",
  nyte: "knight",
  knyt: "knight",
  mie: "knight",
  kint: "knight",
  knit: "knight",
  horse: "knight",
  horsie: "knight",
  pony: "knight",
  neigh: "knight",
  knife: "knight",
  nine: "knight",
  light: "knight",
  nice: "knight",
  // Bishop mishearings
  shop: "bishop",
  dish: "bishop",
  bush: "bishop",
  bip: "bishop",
  bish: "bishop",
  bishup: "bishop",
  beshop: "bishop",
  vishop: "bishop",
  pishop: "bishop",
  bischop: "bishop",
  bishops: "bishop",
  fish: "bishop",
  mish: "bishop",
  // Rook mishearings
  rock: "rook",
  look: "rook",
  book: "rook",
  cook: "rook",
  took: "rook",
  root: "rook",
  rosh: "rook",
  brook: "rook",
  luke: "rook",
  ruck: "rook",
  rooke: "rook",
  castle: "rook",
  tower: "rook",
  hook: "rook",
  rick: "rook",
  rack: "rook",
  work: "rook",
  // Queen mishearings
  queer: "queen",
  clean: "queen",
  quinn: "queen",
  quin: "queen",
  green: "queen",
  cream: "queen",
  twin: "queen",
  kwin: "queen",
  kween: "queen",
  ween: "queen",
  // King mishearings
  kin: "king",
  ring: "king",
  ping: "king",
  thing: "king",
  kink: "king",
  kang: "king",
  keen: "king",
  keeng: "king",
  qing: "king",
  sing: "king",
  // Pawn mishearings
  pond: "pawn",
  palm: "pawn",
  pomp: "pawn",
  pan: "pawn",
  pin: "pawn",
  phone: "pawn",
  spawn: "pawn",
  corn: "pawn",
  born: "pawn",
  horn: "pawn",
  torn: "pawn",
  dawn: "pawn",
  lawn: "pawn",
  porn: "pawn",
  point: "pawn",
  pont: "pawn",
  pour: "pawn",
  pow: "pawn",
  pon: "pawn",
  paun: "pawn",
  pohn: "pawn",
};

/**
 * Unambiguous English & NATO phonetic spellings of chess file letters (a-h).
 */
export const FILE_HOMOPHONES: Record<string, string> = {
  alpha: "a",
  alfa: "a",
  hey: "a",
  ay: "a",
  aye: "a",
  ayy: "a",
  eh: "a",
  hay: "a",
  ei: "a",
  ae: "e",
  bravo: "b",
  be: "b",
  bee: "b",
  bea: "b",
  beta: "b",
  charlie: "c",
  see: "c",
  sea: "c",
  cee: "c",
  si: "c",
  delta: "d",
  dee: "d",
  echo: "e",
  y: "e",
  ee: "e",
  he: "e",
  ye: "e",
  foxtrot: "f",
  ef: "f",
  eff: "f",
  eph: "f",
  af: "f",
  if: "f",
  golf: "g",
  jee: "g",
  gee: "g",
  ji: "g",
  hotel: "h",
  aitch: "h",
  haitch: "h",
  etch: "h",
  edge: "h",
};

/**
 * Contextual file candidates: words/letters that should ONLY act as a chess
 * file when immediately followed by a rank (1-8 or rank homophone), e.g.
 * "myin app 3" -> "Nf3", "knight to the 4" -> "Nd4", "rook eight 4" -> "Rh4".
 * Listed in preference order per token with an ambiguity penalty.
 */
export const CONTEXTUAL_FILE_CANDIDATES: Record<
  string,
  Array<{ file: string; penalty: number }>
> = {
  the: [{ file: "d", penalty: 0.9 }],
  eight: [{ file: "h", penalty: 0.6 }],
  ate: [{ file: "h", penalty: 0.9 }],
  ait: [{ file: "h", penalty: 0.9 }],
  age: [{ file: "h", penalty: 0.9 }],
  itch: [{ file: "h", penalty: 0.9 }],
  each: [{ file: "h", penalty: 0.9 }],
  // Burmese speakers frequently realize /f/ as /p/, /pʰ/, /v/, or open /a/.
  app: [{ file: "f", penalty: 0.6 }],
  ap: [{ file: "f", penalty: 0.6 }],
  arp: [{ file: "f", penalty: 0.6 }],
  up: [{ file: "f", penalty: 0.8 }],
  off: [{ file: "f", penalty: 0.7 }],
  half: [{ file: "f", penalty: 0.7 }],
  of: [{ file: "f", penalty: 0.8 }],
  ah: [{ file: "f", penalty: 0.9 }, { file: "a", penalty: 1.1 }],
  // Consonant confusions on non-[a-h] single letters & short sounds
  p: [{ file: "b", penalty: 1.0 }, { file: "f", penalty: 1.1 }],
  pea: [{ file: "b", penalty: 1.0 }, { file: "f", penalty: 1.2 }],
  pee: [{ file: "b", penalty: 1.0 }],
  v: [{ file: "b", penalty: 1.0 }],
  t: [{ file: "d", penalty: 1.0 }],
  tea: [{ file: "d", penalty: 1.0 }],
  tee: [{ file: "d", penalty: 1.0 }],
  s: [{ file: "f", penalty: 1.1 }, { file: "c", penalty: 1.3 }],
  es: [{ file: "f", penalty: 1.1 }],
  z: [{ file: "c", penalty: 1.2 }, { file: "g", penalty: 1.2 }],
  i: [{ file: "e", penalty: 1.1 }],
  eye: [{ file: "e", penalty: 1.1 }],
  eat: [{ file: "e", penalty: 1.0 }],
  me: [{ file: "e", penalty: 1.2 }, { file: "b", penalty: 1.4 }],
  we: [{ file: "b", penalty: 1.2 }, { file: "e", penalty: 1.3 }],
};

export const NUMBER_HOMOPHONES: Record<string, string> = {
  // English & phonetic variants
  one: "1",
  won: "1",
  wan: "1",
  two: "2",
  to: "2",
  too: "2",
  tu: "2",
  three: "3",
  tree: "3",
  free: "3",
  thee: "3",
  sri: "3",
  tri: "3",
  four: "4",
  le: "4",
  for: "4",
  fore: "4",
  fo: "4",
  foe: "4",
  five: "5",
  hive: "5",
  fife: "5",
  fike: "5",
  fight: "5",
  fai: "5",
  six: "6",
  sick: "6",
  sex: "6",
  sikh: "6",
  sik: "6",
  seven: "7",
  sevan: "7",
  saven: "7",
  eight: "8",
  ate: "8",
  ait: "8",
  // Burmese numerals
  "တစ်": "1",
  "နှစ်": "2",
  "သုံး": "3",
  "လေး": "4",
  "ငါး": "5",
  "ခြောက်": "6",
  "ခုနစ်": "7",
  "ခုနှစ်": "7",
  "ရှစ်": "8",
  // Korean numerals (native/loan)
  일: "1",
  원: "1",
  이: "2",
  투: "2",
  삼: "3",
  쓰리: "3",
  사: "4",
  포: "4",
  오: "5",
  파이브: "5",
  육: "6",
  식스: "6",
  칠: "7",
  세븐: "7",
  팔: "8",
  에잇: "8",
  // Japanese numerals
  一: "1",
  いち: "1",
  二: "2",
  に: "2",
  三: "3",
  さん: "3",
  四: "4",
  よん: "4",
  し: "4",
  五: "5",
  ご: "5",
  六: "6",
  ろく: "6",
  七: "7",
  なな: "7",
  しち: "7",
  八: "8",
  はち: "8",
  // Chinese numerals (一..八 shared with Japanese above, plus traditional/loan)
  // European numerals
  uno: "1",
  un: "1",
  une: "1",
  eins: "1",
  um: "1",
  dos: "2",
  deux: "2",
  zwei: "2",
  due: "2",
  dois: "2",
  duas: "2",
  tres: "3",
  trois: "3",
  drei: "3",
  tre: "3",
  três: "3",
  cuatro: "4",
  quatre: "4",
  vier: "4",
  quattro: "4",
  quatro: "4",
  cinco: "5",
  cinq: "5",
  fünf: "5",
  cinque: "5",
  seis: "6",
  six_fr: "6",
  sechs: "6",
  sei: "6",
  siete: "7",
  sept: "7",
  sieben: "7",
  sette: "7",
  sete: "7",
  ocho: "8",
  huit: "8",
  acht: "8",
  otto: "8",
  oito: "8",
};

// Known Burmese piece/connector tokens that must stay intact during Myanmar
// file/rank sound extraction so a short sound never steals part of a word.
const PROTECTED_MYANMAR_WORDS: string[] = [
  "မိဖုရားကြီး",
  "ဘုရင်ကြီး",
  "မိဖုရား",
  "မိဘုရား",
  "မိဘယား",
  "မိဖယား",
  "မိဘယာ",
  "မိဖုယား",
  "မိဖုရာ",
  "မိဗျား",
  "မိဖျား",
  "မိပျား",
  "မေဘယာ",
  "မိဗယာ",
  "ဘုရင်မ",
  "ဘုရင့်",
  "ဘုရင်း",
  "ဘုရင်",
  "ဗုရင်",
  "ဘုယင်",
  "ဘယင်း",
  "မင်းကြီး",
  "ဗဟုနီ",
  "ဗယင်",
  "ဘယင်",
  "ဘရင်",
  "ပရင်",
  "စစ်သား",
  "စစ်သာ",
  "မြင်းကောင်",
  "မြင်း",
  "မြင်",
  "မြင့်",
  "မြေး",
  "မျဉ်း",
  "မြိန်း",
  "မြစ်",
  "မင်း",
  "မိန်း",
  "မင်",
  "ရဲတိုက်",
  "လှေ",
  "ကျီ",
  "ကျီး",
  "ကြည်",
  "ချီ",
  "ချီး",
  "ခီ",
  "ရိုက်",
  "ရွတ်",
  "ဘိရှော့",
  "ဘစ်ရှော့",
  "ဆင်",
  "ဆင်း",
  "ဆင့်",
  "စင်",
  "စင်း",
  "ရှင်",
  "သင်",
  "ဆိန်",
  "စိန်",
  "နိုင်",
  "နိုင်း",
  "နှိုင်",
  "ပေါင်",
  "ပွန်း",
  "ပွန်",
  "ကနေ",
  "ကနီ",
  "ဂနေ",
  "ကို",
  "ကု",
  "ခို",
  "မှာ",
  "သို့",
  "ထဲ",
  "ပေါ်",
  "ရွှေ့",
  "သွား",
  "တက်",
  "ချ",
  "ထား",
  "လိုက်",
  "ပါ",
  "ယူ",
  "စား",
  "ဖမ်း",
  "ဖန်",
  "ဖန်း",
];

type MyanmarSoundEntry = {
  sound: string;
  kind: "file" | "rank" | "ambig_h8";
  value: string;
  requireTokenEnd?: boolean;
};

const MYANMAR_TERMINATORS = [
  "ကို",
  "မှာ",
  "သို့",
  "ထဲ",
  "ပေါ်",
  "ကနေ",
  "ကနီ",
  "ဖမ်း",
  "စား",
  "ယူ",
  "ရွှေ့",
  "သွား",
  "တက်",
  "ဆင်း",
  "ချ",
  "ထား",
  "လိုက်",
  "ပါ",
  "။",
  "၊",
];

const MYANMAR_SOUND_TABLE: MyanmarSoundEntry[] = (
  [
    // Explicit H sounds
    { sound: "အိတ်ခ်ျ", kind: "file", value: "h" },
    { sound: "အိတ်ချ်", kind: "file", value: "h" },
    { sound: "အေ့ချ်", kind: "file", value: "h" },
    { sound: "အေ့ခ်ျ", kind: "file", value: "h" },
    { sound: "အိပ်ခ်ျ", kind: "file", value: "h" },
    { sound: "ဟိတ်ချ်", kind: "file", value: "h" },
    // Explicit F sounds (including Burmese labiodental approximations)
    { sound: "အက်ဖ်", kind: "file", value: "f" },
    { sound: "အေ့ဖ်", kind: "file", value: "f" },
    { sound: "အဲ့ဖ်", kind: "file", value: "f" },
    { sound: "အော့ဖ်", kind: "file", value: "f" },
    { sound: "အက်ပ်", kind: "file", value: "f" },
    { sound: "အောပ်", kind: "file", value: "f" },
    { sound: "အာပ်", kind: "file", value: "f" },
    { sound: "အဖ်", kind: "file", value: "f" },
    { sound: "အပ်", kind: "file", value: "f" },
    { sound: "အား", kind: "file", value: "f" },
    { sound: "အာ့", kind: "file", value: "f" },
    { sound: "အက်", kind: "file", value: "f" },
    // Other files A-G
    { sound: "အေး", kind: "file", value: "a" },
    { sound: "အေ့", kind: "file", value: "a" },
    { sound: "အေ", kind: "file", value: "a" },
    { sound: "အီး", kind: "file", value: "e" },
    { sound: "အီ", kind: "file", value: "e" },
    { sound: "၏", kind: "file", value: "e" },
    { sound: "ဘီး", kind: "file", value: "b" },
    { sound: "ဘီ", kind: "file", value: "b" },
    { sound: "ပီး", kind: "file", value: "b" },
    { sound: "ပီ", kind: "file", value: "b" },
    { sound: "စီး", kind: "file", value: "c" },
    { sound: "စီ", kind: "file", value: "c" },
    { sound: "ဆီး", kind: "file", value: "c" },
    { sound: "ဆီ", kind: "file", value: "c" },
    { sound: "ဒီး", kind: "file", value: "d" },
    { sound: "ဒီ", kind: "file", value: "d" },
    { sound: "တီး", kind: "file", value: "d" },
    { sound: "တီ", kind: "file", value: "d" },
    { sound: "ဂျီး", kind: "file", value: "g" },
    { sound: "ဂျီ", kind: "file", value: "g" },
    // Ambiguous H / 8 ("ait" sound)
    { sound: "အိတ်", kind: "ambig_h8", value: "h8" },
    { sound: "အိပ်", kind: "ambig_h8", value: "h8" },
    // Explicit English-phonetic rank sounds (1-8)
    { sound: "သူတိမ်း", kind: "rank", value: "3" },
    { sound: "သူရိလ်", kind: "rank", value: "3" },
    { sound: "သူရိမ်", kind: "rank", value: "3" },
    { sound: "သူတွေး", kind: "rank", value: "3" },
    { sound: "ဖတ်တွေ", kind: "rank", value: "3" },
    { sound: "ဖတ်တ်", kind: "rank", value: "3" },
    { sound: "သူတေ", kind: "rank", value: "3" },
    { sound: "သရီး", kind: "rank", value: "3" },
    { sound: "ထရီး", kind: "rank", value: "3" },
    { sound: "သြီ", kind: "rank", value: "3" },
    { sound: "တရီ", kind: "rank", value: "3" },
    { sound: "သရိ", kind: "rank", value: "3" },
    { sound: "ဖိုက်ဖ်", kind: "rank", value: "5" },
    { sound: "ဖိုက်ဗ်", kind: "rank", value: "5" },
    { sound: "ဖိုက်", kind: "rank", value: "5" },
    { sound: "ဖိုင်", kind: "rank", value: "5" },
    { sound: "ဆဲဗင်း", kind: "rank", value: "7" },
    { sound: "ဆဲဗင်", kind: "rank", value: "7" },
    { sound: "ဆဲဗန်း", kind: "rank", value: "7" },
    { sound: "ဆဲဗန်", kind: "rank", value: "7" },
    { sound: "ဆစ်ခ်", kind: "rank", value: "6" },
    { sound: "ဆစ်", kind: "rank", value: "6" },
    { sound: "အိတ်တ်", kind: "rank", value: "8" },
    { sound: "အိတ်ထ်", kind: "rank", value: "8" },
    { sound: "ဝမ်း", kind: "rank", value: "1" },
    { sound: "ဝမ်", kind: "rank", value: "1" },
    { sound: "ဖိုး", kind: "rank", value: "4" },
    { sound: "ဖော်", kind: "rank", value: "4" },
    { sound: "ဖော", kind: "rank", value: "4" },
    { sound: "တူး", kind: "rank", value: "2" },
    { sound: "တူ", kind: "rank", value: "2" },
    { sound: "ထူး", kind: "rank", value: "2" },
    // Native Burmese numerals: only match when not glued into an ordinary
    // Burmese compound word (e.g. "တစ်ခု", "သုံးသပ်", "နှစ်သက်").
    { sound: "တစ်", kind: "rank", value: "1", requireTokenEnd: true },
    { sound: "နှစ်", kind: "rank", value: "2", requireTokenEnd: true },
    { sound: "သုံး", kind: "rank", value: "3", requireTokenEnd: true },
    { sound: "လေး", kind: "rank", value: "4", requireTokenEnd: true },
    { sound: "ငါး", kind: "rank", value: "5", requireTokenEnd: true },
    { sound: "ခြောက်", kind: "rank", value: "6", requireTokenEnd: true },
    { sound: "ခုနစ်", kind: "rank", value: "7", requireTokenEnd: true },
    { sound: "ခုနှစ်", kind: "rank", value: "7", requireTokenEnd: true },
    { sound: "ရှစ်", kind: "rank", value: "8", requireTokenEnd: true },
  ] satisfies MyanmarSoundEntry[]
).sort((a, b) => b.sound.length - a.sound.length);

const MYANMAR_CHAR_CLASS = /[\u1000-\u109F\uAA60-\uAA7F\uA9E0-\uA9FF]/;

function matchesSoundBoundary(
  text: string,
  index: number,
  entry: MyanmarSoundEntry,
): boolean {
  if (!text.startsWith(entry.sound, index)) return false;
  if (!entry.requireTokenEnd) return true;
  const after = index + entry.sound.length;
  if (after >= text.length || /\s/.test(text[after])) return true;
  if (!MYANMAR_CHAR_CLASS.test(text[after])) return true;
  return MYANMAR_TERMINATORS.some((term) => text.startsWith(term, after));
}

const PROTECTED_SORTED = [...PROTECTED_MYANMAR_WORDS].sort(
  (a, b) => b.length - a.length,
);

/**
 * Scan Myanmar script spans left-to-right, preserving Burmese piece/connector
 * words while extracting file letters (a-h) and rank numbers (1-8).
 * Ambiguous "အိတ်" resolves contextually: "h" before a rank, "8" after a file.
 */
export function recoverMyanmarTokens(text: string): string {
  if (!MYANMAR_CHAR_CLASS.test(text)) return text;

  // Separate glued Latin characters/digits from adjacent Myanmar characters
  // (e.g. "မြင်းf3ကို" -> "မြင်း f3 ကို", "မြင်းfသုံး" -> "မြင်း f သုံး").
  const separated = text
    .replace(
      /([\u1000-\u109F\uAA60-\uAA7F\uA9E0-\uA9FF])([a-z0-9])/gi,
      "$1 $2",
    )
    .replace(
      /([a-z0-9])([\u1000-\u109F\uAA60-\uAA7F\uA9E0-\uA9FF])/gi,
      "$1 $2",
    );

  type Token = {
    text: string;
    kind: "other" | "file" | "rank" | "ambig_h8";
  };

  const tokens: Token[] = [];
  let i = 0;

  while (i < separated.length) {
    if (/\s/.test(separated[i])) {
      while (i < separated.length && /\s/.test(separated[i])) i += 1;
      continue;
    }

    // Non-Myanmar token (Latin/digits/Hangul/etc.)
    if (!MYANMAR_CHAR_CLASS.test(separated[i])) {
      let end = i;
      while (
        end < separated.length &&
        !/\s/.test(separated[end]) &&
        !MYANMAR_CHAR_CLASS.test(separated[end])
      ) {
        end += 1;
      }
      const chunk = separated.slice(i, end);
      const kind = /^[a-h]$/.test(chunk)
        ? "file"
        : /^[1-8]$/.test(chunk)
          ? "rank"
          : "other";
      tokens.push({ text: chunk, kind });
      i = end;
      continue;
    }

    // Inside Myanmar span: keep protected chess/connector words intact first.
    let matchedProtected: string | null = null;
    for (const word of PROTECTED_SORTED) {
      if (separated.startsWith(word, i)) {
        matchedProtected = word;
        break;
      }
    }
    if (matchedProtected) {
      tokens.push({ text: matchedProtected, kind: "other" });
      i += matchedProtected.length;
      continue;
    }

    // Match Myanmar file/rank phonetic entries longest-first.
    let matchedSound: MyanmarSoundEntry | null = null;
    for (const entry of MYANMAR_SOUND_TABLE) {
      if (matchesSoundBoundary(separated, i, entry)) {
        matchedSound = entry;
        break;
      }
    }
    if (matchedSound) {
      tokens.push({
        text: matchedSound.value,
        kind: matchedSound.kind,
      });
      i += matchedSound.sound.length;
      continue;
    }

    // Consume one Myanmar syllable/character unit until whitespace or next hit.
    let end = i + 1;
    while (
      end < separated.length &&
      !/\s/.test(separated[end]) &&
      MYANMAR_CHAR_CLASS.test(separated[end]) &&
      !PROTECTED_SORTED.some((w) => separated.startsWith(w, end)) &&
      !MYANMAR_SOUND_TABLE.some((e) => matchesSoundBoundary(separated, end, e))
    ) {
      end += 1;
    }
    tokens.push({ text: separated.slice(i, end), kind: "other" });
    i = end;
  }

  // Contextually disambiguate "အိတ်" ("h" vs "8").
  const resolved: string[] = [];
  for (let idx = 0; idx < tokens.length; idx += 1) {
    const tok = tokens[idx];
    if (tok.kind !== "ambig_h8") {
      resolved.push(tok.text);
      continue;
    }
    const prev = idx > 0 ? tokens[idx - 1] : null;
    const next = idx + 1 < tokens.length ? tokens[idx + 1] : null;
    const prevResolvedIsFile =
      prev?.kind === "file" ||
      (prev?.kind === "ambig_h8" && resolved[idx - 1] === "h");
    if (prevResolvedIsFile) {
      resolved.push("8");
    } else if (
      next &&
      (next.kind === "rank" || next.kind === "ambig_h8")
    ) {
      resolved.push("h");
    } else {
      resolved.push("8");
    }
  }

  return resolved.join(" ");
}

const GLUED_PIECE_PREFIXES = [
  "knight",
  "bishop",
  "queen",
  "rook",
  "king",
  "pawn",
  "mibaya",
  "mebaya",
  "miphuya",
  "bayin",
  "bayun",
  "myin",
  "mayan",
  "kyi",
  "sin",
  "nai",
  "nye",
];

const GLUED_SUFFIXES = ["go", "ko", "gu", "phan", "fan", "ganay"];

const GLUED_FILE_WORDS: Array<[string, string]> = [
  ["alpha", "a"],
  ["bravo", "b"],
  ["charlie", "c"],
  ["delta", "d"],
  ["echo", "e"],
  ["foxtrot", "f"],
  ["golf", "g"],
  ["hotel", "h"],
  ["aitch", "h"],
  ["haitch", "h"],
  ["eff", "f"],
  ["bee", "b"],
  ["see", "c"],
  ["sea", "c"],
  ["dee", "d"],
  ["gee", "g"],
  ["jee", "g"],
  ["ay", "a"],
  ["eh", "a"],
  ["ee", "e"],
  ["ef", "f"],
];

const GLUED_RANK_WORDS: Array<[string, string]> = [
  ["one", "1"],
  ["won", "1"],
  ["two", "2"],
  ["too", "2"],
  ["three", "3"],
  ["tree", "3"],
  ["free", "3"],
  ["four", "4"],
  ["fore", "4"],
  ["five", "5"],
  ["six", "6"],
  ["seven", "7"],
  ["eight", "8"],
];

const SAFE_SINGLE_LETTER_RANK_WORDS: Array<[string, string]> = [
  ["two", "2"],
  ["three", "3"],
  ["four", "4"],
  ["five", "5"],
  ["six", "6"],
  ["seven", "7"],
];

const MULTI_LETTER_FILE_ALTERNATION = GLUED_FILE_WORDS.map(([w]) => w).join("|");
const RANK_WORD_ALTERNATION = GLUED_RANK_WORDS.map(([w]) => w).join("|");
const SAFE_RANK_WORD_ALTERNATION = SAFE_SINGLE_LETTER_RANK_WORDS.map(
  ([w]) => w,
).join("|");
const GLUED_FILE_DIGIT_RE = new RegExp(
  `\\b(${MULTI_LETTER_FILE_ALTERNATION})([1-8])\\b`,
  "g",
);
const GLUED_MULTI_FILE_RANK_RE = new RegExp(
  `\\b(${MULTI_LETTER_FILE_ALTERNATION})(${RANK_WORD_ALTERNATION})\\b`,
  "g",
);
const GLUED_SINGLE_FILE_RANK_RE = new RegExp(
  `\\b([a-h])(${SAFE_RANK_WORD_ALTERNATION})\\b`,
  "g",
);

const FILE_WORD_LOOKUP = Object.fromEntries(GLUED_FILE_WORDS);
const RANK_WORD_LOOKUP = Object.fromEntries(GLUED_RANK_WORDS);

/**
 * Split glued chess tokens without disturbing regular words:
 * - "knightf3", "myinf3go", "nye4go", "mibayad5phan" -> separated piece, square, suffix
 * - "eff3", "effthree", "efour", "deefive", "fthree" -> separated file + rank
 * - "c4go", "f3ko", "d5phan" -> separated square + Burmese suffix
 */
export function expandGluedChessTokens(text: string): string {
  let out = text;

  // Separate glued piece prefix + square (+ optional Burmese connector suffix).
  const pieceAlt = GLUED_PIECE_PREFIXES.join("|");
  const suffixAlt = GLUED_SUFFIXES.join("|");
  out = out.replace(
    new RegExp(
      `\\b(${pieceAlt})([a-h][1-8])(${suffixAlt})?\\b`,
      "g",
    ),
    (_, piece: string, sq: string, suf?: string) =>
      suf ? `${piece} ${sq} ${suf}` : `${piece} ${sq}`,
  );

  // Separate trailing Burmese connector stuck to any square (e.g. "f3ko", "e4go").
  out = out.replace(
    new RegExp(`\\b([a-h][1-8])(${suffixAlt})\\b`, "g"),
    "$1 $2",
  );

  // Separate glued phonetic file-word + digit (e.g. "eff3" -> "f3", "bee4" -> "b4").
  out = out.replace(GLUED_FILE_DIGIT_RE, (_, fw: string, digit: string) => {
    const file = FILE_WORD_LOOKUP[fw];
    return file ? `${file}${digit}` : `${fw}${digit}`;
  });

  // Separate glued multi-letter file-word + rank-word (e.g. "effthree" -> "f3").
  out = out.replace(
    GLUED_MULTI_FILE_RANK_RE,
    (_, fw: string, rw: string) => {
      const file = FILE_WORD_LOOKUP[fw] ?? fw;
      const rank = RANK_WORD_LOOKUP[rw] ?? rw;
      return `${file}${rank}`;
    },
  );

  // Separate safe single-letter file + rank-word (e.g. "fthree" -> "f3", "efour" -> "e4")
  // while avoiding real words like "bone", "done", "gone", "height".
  out = out.replace(
    GLUED_SINGLE_FILE_RANK_RE,
    (_, fw: string, rw: string) => {
      const rank = RANK_WORD_LOOKUP[rw] ?? rw;
      return `${fw}${rank}`;
    },
  );

  return out;
}

/**
 * Produce a chess-domain phonetic skeleton for English and romanized-Burmese
 * piece names (e.g. "knight"/"night"/"nite"/"knyt" -> "NT").
 */
export function chessPhoneticKey(word: string): string {
  let w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return "";

  w = w
    .replace(/^kn/, "n")
    .replace(/^gn/, "n")
    .replace(/^wr/, "r")
    .replace(/^wh/, "w")
    .replace(/^ps/, "s")
    .replace(/qu/g, "kw")
    .replace(/ph/g, "f")
    .replace(/ck/g, "k")
    .replace(/dg/g, "j")
    .replace(/tch/g, "C")
    .replace(/ch/g, "C")
    .replace(/sh/g, "S")
    .replace(/th/g, "T")
    .replace(/(?:^g)h/, "g")
    .replace(/gh(?=t|$)/g, "")
    .replace(/gh/g, "")
    .replace(/c(?=[eiy])/g, "s")
    .replace(/c/g, "k")
    .replace(/x/g, "ks");

  // Keep initial letter, strip internal vowels while retaining glides (y before a
  // vowel in Burmese romanizations like myin/bayin/mibaya; y before a consonant
  // or end in English words like knyt/nyte acts as a vowel and is dropped).
  const first = w[0];
  const rest = w
    .slice(1)
    .replace(/y(?![aeiou])/g, "")
    .replace(/[aeiou]/g, "");
  // Collapse consecutive duplicates.
  const combined = (first + rest).replace(/(.)\1+/g, "$1");
  return combined.toUpperCase();
}

const ARTICULATORY_GROUPS: Array<[string, string, number]> = [
  ["F", "P", 0.4],
  ["F", "V", 0.35],
  ["F", "B", 0.45],
  ["P", "B", 0.4],
  ["B", "V", 0.4],
  ["P", "V", 0.45],
  ["T", "D", 0.4],
  ["F", "T", 0.45],
  ["S", "Z", 0.35],
  ["S", "C", 0.45],
  ["K", "G", 0.4],
  ["L", "R", 0.45],
  ["M", "N", 0.45],
  ["W", "Y", 0.5],
];

function substitutionCost(a: string, b: string): number {
  if (a === b) return 0;
  for (const [x, y, cost] of ARTICULATORY_GROUPS) {
    if ((a === x && b === y) || (a === y && b === x)) return cost;
  }
  return 1;
}

/**
 * Articulatory weighted edit distance over phonetic skeletons.
 */
export function weightedPhoneticDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const sub = dp[i - 1][j - 1] + substitutionCost(a[i - 1], b[j - 1]);
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, sub);
    }
  }
  return dp[a.length][b.length];
}

const PIECE_PHONETIC_PROTOTYPES: Array<{
  word: string;
  key: string;
  piece: "N" | "B" | "R" | "Q" | "K" | "";
}> = [
  { word: "knight", key: chessPhoneticKey("knight"), piece: "N" },
  { word: "myin", key: chessPhoneticKey("myin"), piece: "N" },
  { word: "bishop", key: chessPhoneticKey("bishop"), piece: "B" },
  { word: "rook", key: chessPhoneticKey("rook"), piece: "R" },
  { word: "queen", key: chessPhoneticKey("queen"), piece: "Q" },
  { word: "mibaya", key: chessPhoneticKey("mibaya"), piece: "Q" },
  { word: "king", key: chessPhoneticKey("king"), piece: "K" },
  { word: "bayin", key: chessPhoneticKey("bayin"), piece: "K" },
  { word: "pawn", key: chessPhoneticKey("pawn"), piece: "" },
];

// Common conversational/chess tokens that must never be fuzzily coerced into
// a piece name (e.g. "mate" != "knight", "move" != "myin").
const NON_PIECE_WORDS = new Set([
  "mate",
  "check",
  "checks",
  "play",
  "move",
  "moves",
  "good",
  "best",
  "fine",
  "line",
  "side",
  "rank",
  "file",
  "left",
  "right",
  "back",
  "next",
  "last",
  "turn",
  "time",
  "game",
  "win",
  "lose",
  "draw",
  "takes",
  "take",
  "captures",
  "capture",
  "from",
  "into",
  "onto",
  "then",
  "that",
  "this",
  "with",
  "what",
  "why",
  "how",
  "where",
  "when",
  "should",
  "could",
  "would",
  "want",
  "need",
  "make",
  "wait",
  "mind",
  "mine",
  "have",
  "been",
  "were",
  "does",
  "not",
  "bad",
  "can",
  "will",
  "just",
  "only",
  "also",
  "short",
  "long",
  "promote",
  "promotion",
  "equals",
  "equal",
]);

/**
 * Match a single Latin token against piece phonetic prototypes using our
 * chess phonetic key + articulatory distance.
 * Returns null if the token is too short, a coordinate, or not close enough.
 */
export function matchPhoneticPieceToken(
  token: string,
): { letter: "N" | "B" | "R" | "Q" | "K" | ""; cost: number } | null {
  const lower = token.toLowerCase();
  if (
    lower.length < 3 ||
    !/^[a-z]+$/.test(lower) ||
    /^[a-h][1-8]$/.test(lower) ||
    NON_PIECE_WORDS.has(lower) ||
    FILE_HOMOPHONES[lower] ||
    NUMBER_HOMOPHONES[lower]
  ) {
    return null;
  }

  const key = chessPhoneticKey(lower);
  if (key.length < 2) return null;

  let best: { letter: "N" | "B" | "R" | "Q" | "K" | ""; cost: number } | null =
    null;

  for (const proto of PIECE_PHONETIC_PROTOTYPES) {
    const dist = weightedPhoneticDistance(key, proto.key);
    // 2-character keys (e.g. NT, RK, PN) require an exact phonetic-key match
    // so short unrelated words never collide; 3+ character keys allow a single
    // articulatory mismatch (e.g. pishop/vishop -> bishop, miphuya -> mibaya).
    const maxDist = Math.min(key.length, proto.key.length) <= 2 ? 0 : 0.85;
    if (dist <= maxDist && (!best || dist < best.cost)) {
      best = { letter: proto.piece, cost: dist };
    }
  }
  return best;
}
