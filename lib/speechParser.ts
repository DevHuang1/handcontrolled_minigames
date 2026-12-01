import { Chess } from "chess.js";
import {
  CONTEXTUAL_FILE_CANDIDATES,
  expandGluedChessTokens,
  FILE_HOMOPHONES,
  matchPhoneticPieceToken,
  normalizeUnicodeScripts,
  NUMBER_HOMOPHONES,
  PHONETIC_PHRASES,
  PHONETIC_PIECE_HOMOPHONES,
  recoverMyanmarTokens,
} from "./phonetics";

const PIECE_MAP: Record<string, Record<string, string>> = {
  en: { pawn: "", knight: "N", bishop: "B", rook: "R", queen: "Q", king: "K" },
  es: { peón: "", caballo: "N", alfil: "B", torre: "R", dama: "Q", rey: "K" },
  fr: { pion: "", cavalier: "N", fou: "B", tour: "R", dame: "Q", roi: "K" },
  de: { bauer: "", springer: "N", läufer: "B", turm: "R", dame: "Q", könig: "K" },
  it: { pedone: "", cavallo: "N", alfiere: "B", torre: "R", regina: "Q", re: "K" },
  pt: { peão: "", cavalo: "N", bispo: "B", torre: "R", rainha: "Q", rei: "K" },
  ko: { 폰: "", 나이트: "N", 비숍: "B", 룩: "R", 퀸: "Q", 킹: "K" },
  ja: { ポーン: "", ナイト: "N", ビショップ: "B", ルーク: "R", クイーン: "Q", キング: "K" },
  ar: {
    بيون: "",
    بيدق: "",
    جندي: "",
    حصان: "N",
    فيل: "B",
    قلعة: "R",
    رخ: "R",
    طابية: "R",
    ملكة: "Q",
    وزير: "Q",
    ملك: "K",
  },
  zh: {
    兵: "",
    卒: "",
    马: "N",
    馬: "N",
    象: "B",
    相: "B",
    车: "R",
    車: "R",
    后: "Q",
    王: "K",
    帅: "K",
    帥: "K",
  },
  my: {
    "ဘုရင်ကြီး": "K",
    "ဘုရင့်": "K",
    "ဘုရင်း": "K",
    "ဘုရင်": "K",
    "ဗုရင်": "K",
    "ဘုယင်": "K",
    "ဘယင်း": "K",
    "မင်းကြီး": "K",
    "ဗယင်": "K",
    "ဘယင်": "K",
    "ဘရင်": "K",
    "ပရင်": "K",
    // Common ElevenLabs/Whisper rendering of the spoken "ba-yin".
    "ဗဟုနီ": "K",
    "မိဖုရားကြီး": "Q",
    "မိဖုရား": "Q",
    "မိဘုရား": "Q",
    "မိဘယား": "Q",
    "မိဖယား": "Q",
    "မိဘယာ": "Q",
    "မိဖုယား": "Q",
    "မိဖုရာ": "Q",
    "မိဗျား": "Q",
    "မိဖျား": "Q",
    "မိပျား": "Q",
    "မေဘယာ": "Q",
    "မိဗယာ": "Q",
    "ဘုရင်မ": "Q",
    "ကွင်း": "Q",
    "ရဲတိုက်": "R",
    "ကျီး": "R",
    "ကျီ": "R",
    "ကြည်": "R",
    "ချီ": "R",
    "ချီး": "R",
    "ခီ": "R",
    "လှေ": "R",
    "ရိုက်": "R",
    "ရွတ်": "R",
    "ဘိရှော့": "B",
    "ဘစ်ရှော့": "B",
    "ဆင်": "B",
    "ဆင်း": "B",
    "စင်": "B",
    "စင်း": "B",
    "ဆင့်": "B",
    "ရှင်": "B",
    "သင်": "B",
    "ဆိန်": "B",
    "စိန်": "B",
    "မြင်းကောင်": "N",
    "မြင်း": "N",
    "မြင်": "N",
    "မြင့်": "N",
    "မြေး": "N",
    "မျဉ်း": "N",
    "မြိန်း": "N",
    "မြစ်": "N",
    "မင်း": "N",
    "မိန်း": "N",
    "မင်": "N",
    "နိုက်ထ်": "N",
    "နိုက်": "N",
    "နိုင်": "",
    "နိုင်း": "",
    "နှိုင်": "",
    nai: "",
    "စစ်သား": "",
    "စစ်သာ": "",
    "ပေါင်": "",
    "ပွန်း": "",
    "ပွန်": "",
  },
};

const FILLER_WORDS = [
  "on",
  "at",
  "the",
  "an",
  "to",
  "square",
  "en",
  "à",
  "al",
  "el",
  "la",
  "der",
  "die",
  "das",
  "il",
  "lo",
  "um",
  "uma",
  "o",
  "os",
  "as",
  // Burmese connectors & motion verbs across accents
  "ကနေ",
  "ကနီ",
  "ဂနေ",
  "gu",
  "ku",
  "go",
  "ko",
  "kho",
  "gho",
  "gow",
  "kow",
  "gonna",
  "gunna",
  "ganay",
  "kanay",
  "gone",
  "carney",
  "from",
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
  // Korean particles
  "에서",
  "으로",
  "로",
  "를",
  "을",
  "이",
  "가",
  "에",
  // Japanese particles
  "から",
  "へ",
  "に",
  "を",
  "が",
  // Arabic prepositions
  "إلى",
  "الى",
  "من",
  "على",
  // Chinese prepositions
  "到",
  "去",
  "走",
  "从",
];

const PIECE_ABBREVIATIONS: Record<string, string> = {
  p: "",
  n: "N",
  b: "B",
  r: "R",
  q: "Q",
  k: "K",
};

const PROMOTION_WORD_TO_PIECE: Record<string, "q" | "r" | "b" | "n"> = {
  q: "q",
  queen: "q",
  dama: "q",
  dame: "q",
  regina: "q",
  rainha: "q",
  "မိဖုရား": "q",
  "မိဗျား": "q",
  "ဘုရင်မ": "q",
  퀸: "q",
  クイーン: "q",
  后: "q",
  ملكة: "q",
  r: "r",
  rook: "r",
  torre: "r",
  tour: "r",
  turm: "r",
  "ကျီ": "r",
  "လှေ": "r",
  룩: "r",
  ルーク: "r",
  车: "r",
  車: "r",
  قلعة: "r",
  b: "b",
  bishop: "b",
  alfil: "b",
  fou: "b",
  läufer: "b",
  alfiere: "b",
  bispo: "b",
  "ဆင်": "b",
  비숍: "b",
  ビショップ: "b",
  象: "b",
  فيل: "b",
  n: "n",
  knight: "n",
  caballo: "n",
  cavalier: "n",
  springer: "n",
  cavallo: "n",
  cavalo: "n",
  "မြင်း": "n",
  나이트: "n",
  ナイト: "n",
  马: "n",
  馬: "n",
  حصان: "n",
};

const ENGLISH_PIECE_WORDS = new Set([
  "pawn",
  "knight",
  "bishop",
  "rook",
  "queen",
  "king",
  "move",
  "piece",
]);

function normalizeText(text: string): string {
  let normalized = normalizeUnicodeScripts(text).toLowerCase().trim();
  // Keep Latin (with accents), Myanmar, Hangul, Kana, CJK, Arabic, digits,
  // spaces, hyphens, and '=' (for promotion like e8=Q).
  normalized = normalized.replace(
    /[^a-zà-ÿœæéèêëîïôöùûüçñáéíóúäöüß\u1000-\u109f\uAA60-\uAA7F\uA9E0-\uA9FF\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F\u3040-\u30FF\u4E00-\u9FFF\u0600-\u06FF\u0750-\u077F0-9=\s-]/g,
    " ",
  );
  normalized = normalized.replace(/\s+/g, " ").trim();
  return normalized;
}

function isRankWordOrDigit(token: string | undefined): boolean {
  if (!token) return false;
  if (/^[1-8]$/.test(token)) return true;
  return Boolean(NUMBER_HOMOPHONES[token]);
}

function resolveRankToken(token: string | undefined): string | null {
  if (!token) return null;
  if (/^[1-8]$/.test(token)) return token;
  return NUMBER_HOMOPHONES[token] ?? null;
}

function preprocessPhonetics(
  text: string,
  options: { mapToAsTwo?: boolean } = {},
): string {
  const { mapToAsTwo = true } = options;
  let phraseNormalized = text;
  for (const [pattern, replacement] of PHONETIC_PHRASES) {
    phraseNormalized = phraseNormalized.replace(pattern, replacement);
  }
  // Hyphenated ASR output such as "AE-1" is really the letter + rank.
  phraseNormalized = phraseNormalized.replace(/-/g, " ");
  phraseNormalized = expandGluedChessTokens(phraseNormalized);
  phraseNormalized = recoverMyanmarTokens(phraseNormalized);

  const rawWords = phraseNormalized.split(/\s+/).filter(Boolean);
  const processed: string[] = [];

  for (let i = 0; i < rawWords.length; i += 1) {
    const w = rawWords[i];
    const next = rawWords[i + 1];
    const prevProcessed = processed[processed.length - 1];

    // Context-sensitive "to"/"too": when preceded by a file letter [a-h], treat
    // as rank "2" unless the caller explicitly asked to preserve "to" as filler
    // (e.g. "rook a to d1").
    if ((w === "to" || w === "too") && !mapToAsTwo) {
      processed.push(w);
      continue;
    }

    // "eight"/"ate"/"ait" immediately followed by another rank word/digit is
    // really file "h" (e.g. "rook eight four" -> "Rh4").
    if (
      (w === "eight" || w === "ate" || w === "ait") &&
      isRankWordOrDigit(next)
    ) {
      processed.push("h");
      continue;
    }

    // Prevent bare "to" after a piece word ("knight to f3") from becoming "2".
    if (
      (w === "to" || w === "too") &&
      !(prevProcessed && /^[a-h]$/.test(prevProcessed))
    ) {
      processed.push(w);
      continue;
    }

    // "gee"/"jee"/"ji" immediately before a complete square (or file+rank)
    // is the Burmese rook "kyi" (e.g. "gee d1" -> "Rd1"), not file "g".
    if (
      (w === "gee" || w === "jee" || w === "ji") &&
      next &&
      (/^[a-h][1-8]$/.test(next) ||
        ((/^[a-h]$/.test(next) || Boolean(FILE_HOMOPHONES[next])) &&
          isRankWordOrDigit(rawWords[i + 2])))
    ) {
      processed.push("rook");
      continue;
    }

    if (PHONETIC_PIECE_HOMOPHONES[w]) {
      processed.push(PHONETIC_PIECE_HOMOPHONES[w]);
    } else if (FILE_HOMOPHONES[w]) {
      processed.push(FILE_HOMOPHONES[w]);
    } else if (NUMBER_HOMOPHONES[w]) {
      processed.push(NUMBER_HOMOPHONES[w]);
    } else {
      processed.push(w);
    }
  }

  let joined = processed.join(" ");
  // Join isolated file letter + number (e.g., "c 3" or "c three" -> "c3")
  joined = joined.replace(/\b([a-h])\s+([1-8])\b/g, "$1$2");
  return joined;
}

function extractSquares(text: string): string[] {
  return text.match(/[a-h][1-8]/g) ?? [];
}

function detectCastle(text: string, chess?: Chess): string | null {
  const lower = normalizeUnicodeScripts(text).toLowerCase();

  const queensidePattern =
    /o[\s.-]*o[\s.-]*o|0[\s.-]*0[\s.-]*0|oh[\s-]+oh[\s-]+oh|triple[\s-]+(?:o|oh)|queenside|queen['’]?s?\s*side|long\s*castl(?:e|ing)|castl(?:e|ing)\s+long|castl(?:e|ing)\s+queenside|grand['’]?s?\s*roqu?e?|queen[’']?s?\s*castle|enroque\s+largo|gro(?:ß|ss)e\s+rochade|arrocco\s+lungo|roque\s+(?:grande|longo)|အိ[ုို]+း?[\s-]*အိ[ုို]+း?[\s-]*အိ[ုို]+း?|ဘုရင်မဘက်.*ကာဆယ်|အရှည်.*ကာဆယ်|퀸사이드\s*캐슬링|긴\s*캐슬링|クイーンサイド\s*キャスリング|ロング\s*キャスリング|长易位|長易位|大易位|تبييت\s+طويل|قلعة\s+طويلة/i;
  const kingsidePattern =
    /(?:^|[\s.,!?])(?:o[\s.-]*o|0[\s.-]*0|oh[\s-]+oh)(?:$|[\s.,!?])|double[\s-]+(?:o|oh)|kingside|king['’]?s?\s*side|short\s*castl(?:e|ing)|castl(?:e|ing)\s+short|small\s*castle|castl(?:e|ing)\s+kingside|petit\s*roqu?e?|king['’]?s?\s*castle|enroque\s+corto|kleine\s+rochade|arrocco\s+corto|roque\s+(?:pequeno|curto)|အိ[ုို]+း?[\s-]*အိ[ုို]+း?|ဘုရင်ဘက်.*ကာဆယ်|အတို.*ကာဆယ်|킹사이드\s*캐슬링|짧은\s*캐슬링|キングサイド\s*キャスリング|ショート\s*キャスリング|短易位|小易位|تبييت\s+قصير|قلعة\s+قصيرة/i;
  const bareCastlePattern =
    /(^|\s)(castles?|castling|cassel|castel|enroques?|enrocamiento|rochade|arrocco|roque)(\s|$)|ကာဆယ်|ကာဆဲ|ကတ်ဆယ်|ဘုရင်လဲ|နန်းတော်လဲ|캐슬링|キャスリング|王[车車]易位|تبييت/i;

  if (queensidePattern.test(lower)) return "O-O-O";
  if (kingsidePattern.test(lower)) return "O-O";

  // Arabic "قلعة" means both Rook and Castle: only treat bare "قلعة" as castling
  // when there is no board square in the utterance.
  const arabicCastleBare = /قلعة/.test(lower) && !/[a-h][1-8]/.test(lower);
  if (!bareCastlePattern.test(lower) && !arabicCastleBare) return null;

  // Ambiguous bare "castle" — prefer the legal side on the live board.
  if (chess) {
    const legal = chess.moves({ verbose: true });
    const canKing = legal.some((m) => m.flags.includes("k"));
    const canQueen = legal.some((m) => m.flags.includes("q"));
    if (canQueen && !canKing) return "O-O-O";
    if (canKing) return "O-O";
  }
  return "O-O";
}

function detectTakes(text: string, lang: string): boolean {
  const takeWords: Record<string, string[]> = {
    en: ["takes", "take", "captures", "capture", "kills", "destroys", "eats"],
    es: ["toma", "captura", "come"],
    fr: ["prend", "capture", "prends"],
    de: ["nimmt", "schlägt", "erobert"],
    it: ["prende", "cattura", "mangia"],
    pt: ["toma", "captura", "come"],
    my: ["ယူ", "စား", "ဖမ်း", "ဖန်", "ဖန်း"],
    ko: ["잡다", "잡아", "잡고", "취하다", "먹다"],
    ja: ["を取る", "取る", "取り", "奪う"],
    ar: ["تأخذ", "يأخذ", "أخذ", "ضرب"],
    zh: ["吃", "拿", "杀"],
  };
  const words = takeWords[lang] ?? takeWords.en;
  // Also recognize explicit SAN capture notation like "Nxf3" or "exd5".
  if (/(?:^|\s)[a-hKQRBNkqrnbp]x[a-h][1-8]/.test(text) || /\bx\b/.test(text)) {
    return true;
  }
  return words.some((w) => {
    const isLatin = /^[a-zà-ÿ]+$/i.test(w);
    return isLatin ? new RegExp(`\\b${w}\\b`, "i").test(text) : text.includes(w);
  });
}

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return dp[a.length][b.length];
}

function extractPiece(text: string, lang: string): string | null {
  const maps =
    lang === "en" ? [PIECE_MAP.en] : [PIECE_MAP[lang] ?? PIECE_MAP.en, PIECE_MAP.en];
  const pieceEntries = Array.from(
    new Map(maps.flatMap((pieceMap) => Object.entries(pieceMap))).entries(),
  )
    .filter(([name]) => name.length > 0)
    .sort(([left], [right]) => right.length - left.length);

  for (const [name, letter] of pieceEntries) {
    // Non-Latin script (e.g. Burmese, Hangul, CJK, Arabic) has no ASCII word boundaries.
    const isLatin = /^[a-zà-ÿ]+$/i.test(name);
    if (
      isLatin
        ? new RegExp(`\\b${name}\\b`, "i").test(text)
        : text.includes(name)
    ) {
      return letter;
    }
  }

  for (const word of text.split(/\s+/)) {
    if (word in PIECE_ABBREVIATIONS) return PIECE_ABBREVIATIONS[word];
  }

  // Phonetic skeleton + articulatory matching (e.g. "knyt" -> N, "pishop" -> B).
  let bestPhonetic: { letter: string; cost: number } | null = null;
  for (const word of text.split(/\s+/)) {
    const match = matchPhoneticPieceToken(word);
    if (match && (!bestPhonetic || match.cost < bestPhonetic.cost)) {
      bestPhonetic = match;
    }
  }
  if (bestPhonetic) return bestPhonetic.letter;

  let best: { dist: number; letter: string } | null = null;
  for (const word of text.split(/\s+/)) {
    if (word.length < 3 || /^[a-h][1-8]$/.test(word)) continue;
    for (const [name, letter] of pieceEntries) {
      if (!/^[a-zà-ÿ]+$/i.test(name)) continue;
      const dist = levenshtein(word.toLowerCase(), name.toLowerCase());
      const threshold = Math.max(1, Math.floor(name.length / 2));
      if (dist <= threshold && (!best || dist < best.dist)) {
        best = { dist, letter };
      }
    }
  }
  return best ? best.letter : null;
}

function extractSanPiece(text: string, square: string): string | null {
  const idx = text.lastIndexOf(square);
  const prefix = text.slice(0, idx).trim();
  if (!prefix) return null;

  const match = prefix.match(/^([pbnrqk])([a-h]|[1-8])?$/);
  if (!match) return null;

  const pieceLetter = PIECE_ABBREVIATIONS[match[1]];
  return `${pieceLetter}${match[2] ?? ""}`;
}

const EMBEDDED_NON_LATIN_FILLERS = [
  "ကနေ",
  "ကနီ",
  "ကို",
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
  "から",
  "へ",
  "に",
  "を",
  "が",
  "إلى",
  "الى",
  "من",
  "على",
  "到",
  "去",
  "走",
  "从",
];

const TRAILING_KOREAN_PARTICLES = ["에서", "으로", "로", "를", "을", "이", "가", "에"];
const KOREAN_PROTECTED_WORDS = new Set(Object.keys(PIECE_MAP.ko));

function stripFillers(text: string): string {
  const tokens = text.split(/\s+/).filter(Boolean);
  const fillerSet = new Set(FILLER_WORDS);
  const kept: string[] = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    const next = tokens[i + 1];

    // Keep "a" when it acts as a chess file/disambiguator ("a takes b5", "rook a d1"),
    // strip it only when used as an English article before a piece word ("a knight").
    if (tok === "a") {
      if (next && ENGLISH_PIECE_WORDS.has(next)) continue;
      kept.push(tok);
      continue;
    }

    if (fillerSet.has(tok)) continue;

    let stripped = tok;
    // Strip trailing Korean case particles (e.g. "퀸이" -> "퀸", "e2에서" -> "e2")
    // without touching interior syllables of piece names like "나이트".
    if (!KOREAN_PROTECTED_WORDS.has(stripped)) {
      for (const particle of TRAILING_KOREAN_PARTICLES) {
        if (stripped.length > particle.length && stripped.endsWith(particle)) {
          stripped = stripped.slice(0, -particle.length);
          break;
        }
      }
    }

    // Strip embedded Burmese/Japanese/Arabic/Chinese particles glued to moves.
    for (const word of EMBEDDED_NON_LATIN_FILLERS) {
      if (stripped.includes(word)) {
        stripped = stripped.split(word).join(" ").trim();
      }
    }
    if (stripped) {
      for (const part of stripped.split(/\s+/)) {
        if (part && !fillerSet.has(part)) kept.push(part);
      }
    }
  }

  return kept.join(" ").replace(/\s+/g, " ").trim();
}

function extractPromotion(
  text: string,
  square: string,
): { cleaned: string; promotion: "q" | "r" | "b" | "n" | null } {
  const idx = text.lastIndexOf(square);
  if (idx < 0) return { cleaned: text, promotion: null };

  const after = text.slice(idx + square.length).trim();
  if (!after) return { cleaned: text, promotion: null };

  // Handle "e8=q", "e8 queen", "e8 promote to knight", "e8 မိဖုရား"
  const eqMatch = after.match(/^=\s*([qrbn])\b/i);
  if (eqMatch) {
    const promo = eqMatch[1].toLowerCase() as "q" | "r" | "b" | "n";
    return {
      cleaned: `${text.slice(0, idx + square.length)} ${after.slice(eqMatch[0].length)}`.trim(),
      promotion: promo,
    };
  }

  const afterTokens = after
    .replace(/\b(promote|promotes|promoted|underpromote|to|into|equals|equal|as)\b/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  for (const tok of afterTokens) {
    const promo = PROMOTION_WORD_TO_PIECE[tok];
    if (promo) {
      return {
        cleaned: text.slice(0, idx + square.length).trim(),
        promotion: promo,
      };
    }
  }
  return { cleaned: text, promotion: null };
}

function extractDisambiguator(
  prefix: string,
  pieceLetter: string,
): string {
  const tokens = prefix
    .replace(/\b(takes|take|captures|capture|kills|destroys|eats|x)\b/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return "";

  const last = tokens[tokens.length - 1];
  // Single file [a-h] or rank [1-8] immediately before destination square
  if (/^[a-h]$/.test(last) || (pieceLetter && /^[1-8]$/.test(last))) {
    return last;
  }
  return "";
}

/**
 * Resolves a candidate SAN against the live board.
 *
 * The parser alone cannot produce a complete SAN for ambiguous moves. A pawn
 * capture such as "Pawn takes D5" needs the origin file ("exd5") to be valid,
 * and a piece capture like "B takes D5" may be ambiguous when two bishops can
 * reach the square. When a `chess` instance is available we resolve the
 * candidate to the unique legal move that matches the spoken destination,
 * piece type, disambiguator, promotion, and capture, and return its canonical SAN.
 */
function resolveMove(
  chess: Chess,
  candidate: string,
  square: string,
  pieceLetter: string,
  takes: boolean,
  options: {
    fromSquare?: string;
    disambiguator?: string;
    promotion?: "q" | "r" | "b" | "n" | null;
    allowAnyPieceIfNoPawn?: boolean;
  } = {},
): string | null {
  const { fromSquare, disambiguator, promotion, allowAnyPieceIfNoPawn } = options;

  // 1. When two squares were spoken (e.g. "g1 to f3", "e1 to g1", "ba-yin e1 ga-nay e2"),
  // match exact origin -> destination against legal moves first.
  if (fromSquare) {
    const byFromTo = chess
      .moves({ verbose: true })
      .filter((m) => m.from === fromSquare && m.to === square);
    if (byFromTo.length > 0) {
      if (promotion) {
        const promoMove = byFromTo.find((m) => m.promotion === promotion);
        if (promoMove) return promoMove.san;
      }
      if (byFromTo.length === 1) return byFromTo[0].san;
      const defaultPromo = byFromTo.find((m) => m.promotion === "q");
      if (defaultPromo) return defaultPromo.san;
    }
  }

  try {
    const move = chess.move(candidate);
    chess.undo();
    return move.san;
  } catch {
    // Candidate is not directly playable — resolve it below.
  }

  const pieceType = pieceLetter.toLowerCase();
  const legal = chess.moves({ verbose: true });

  const filterBy = (matchPiece: (piece: string) => boolean) =>
    legal.filter((m) => {
      if (m.to !== square) return false;
      if (!matchPiece(m.piece)) return false;
      if (disambiguator) {
        if (/^[a-h]$/.test(disambiguator) && m.from[0] !== disambiguator) {
          return false;
        }
        if (/^[1-8]$/.test(disambiguator) && m.from[1] !== disambiguator) {
          return false;
        }
      }
      if (promotion && m.promotion !== promotion) return false;
      return true;
    });

  let targets = filterBy((p) => (pieceLetter ? p === pieceType : p === "p"));

  // If the user explicitly said "takes <square>" without naming a piece and no
  // pawn can capture on that square, allow a unique legal piece capture.
  if (targets.length === 0 && !pieceLetter && (takes || allowAnyPieceIfNoPawn)) {
    targets = filterBy(() => true);
  }

  const pickFrom = (pool: typeof targets) => {
    const exact = pool.filter((m) => {
      if (takes) return Boolean(m.captured) || m.flags.includes("e");
      return !(m.captured || m.flags.includes("e"));
    });
    const chosen = exact.length > 0 ? exact : pool;
    if (chosen.length === 1) return chosen[0].san;
    if (chosen.length > 1 && !promotion) {
      // If multiple promotions are the only ambiguity on rank 1/8, default to Queen.
      const queenPromo = chosen.filter((m) => m.promotion === "q");
      if (queenPromo.length === 1 && chosen.every((m) => Boolean(m.promotion))) {
        return queenPromo[0].san;
      }
    }
    return null;
  };

  return pickFrom(targets);
}

type PrimaryParseResult = {
  candidate: string;
  resolved: string | null;
  square: string;
  pieceLetter: string;
};

function parsePrimary(
  text: string,
  lang: string,
  chess?: Chess,
  mapToAsTwo = true,
): PrimaryParseResult | null {
  let normalized = normalizeText(text);
  normalized = preprocessPhonetics(normalized, { mapToAsTwo });

  const uciMatch = normalized.match(/^([a-h][1-8])([a-h][1-8])$/);
  if (uciMatch) {
    return {
      candidate: `${uciMatch[1]}${uciMatch[2]}`,
      resolved: `${uciMatch[1]}${uciMatch[2]}`,
      square: uciMatch[2],
      pieceLetter: "",
    };
  }

  const takes = detectTakes(normalized, lang);
  normalized = stripFillers(normalized);
  normalized = normalized.replace(/x/g, "");

  const squares = extractSquares(normalized);
  if (squares.length === 0) return null;

  const square = squares[squares.length - 1];
  const fromSquare = squares.length >= 2 ? squares[squares.length - 2] : undefined;

  const { cleaned: withoutPromo, promotion } = extractPromotion(normalized, square);
  const idx = withoutPromo.lastIndexOf(square);
  const prefix = withoutPromo.slice(0, idx).trim();

  // Extract piece from the text before the destination square first so a
  // promotion piece word ("e8 queen") doesn't overwrite a pawn move.
  const piece = extractPiece(prefix || withoutPromo, lang);
  const sanPiece = extractSanPiece(withoutPromo, square);
  const pieceLetter = piece ?? sanPiece ?? "";
  const disambiguator = extractDisambiguator(prefix, pieceLetter);

  const prevChar = idx > 0 ? withoutPromo[idx - 1] : "";
  const compactPawnCaptureFile = /^[a-h]$/.test(prevChar) ? prevChar : "";
  const pawnFile = !piece && (disambiguator || compactPawnCaptureFile);

  const promoSuffix = promotion ? `=${promotion.toUpperCase()}` : "";
  const candidate = takes
    ? pawnFile
      ? `${pawnFile}x${square}${promoSuffix}`
      : `${pieceLetter}${pieceLetter ? disambiguator : ""}x${square}${promoSuffix}`
    : `${pieceLetter}${pieceLetter ? disambiguator : ""}${square}${promoSuffix}`;

  if (!chess) {
    const uciOrSan =
      fromSquare && !pieceLetter && !takes
        ? `${fromSquare}${square}`
        : candidate;
    return { candidate: uciOrSan, resolved: uciOrSan, square, pieceLetter };
  }

  const resolved = resolveMove(chess, candidate, square, pieceLetter, takes, {
    fromSquare,
    disambiguator: disambiguator || compactPawnCaptureFile || undefined,
    promotion,
  });

  return { candidate, resolved, square, pieceLetter };
}

/**
 * Generate bounded phonetic coordinate hypotheses when primary square extraction
 * fails (e.g. "pawn before" -> "b4", "myin app 3" -> "Nf3", "the 4" -> "d4").
 */
function generatePhoneticHypotheses(
  text: string,
): Array<{ rewritten: string; penalty: number }> {
  let base = normalizeText(text);
  for (const [pattern, replacement] of PHONETIC_PHRASES) {
    base = base.replace(pattern, replacement);
  }
  base = base.replace(/-/g, " ");
  base = expandGluedChessTokens(base);
  base = recoverMyanmarTokens(base);

  const tokens = base.split(/\s+/).filter(Boolean);
  const hasChessContext =
    tokens.length <= 2 ||
    tokens.some(
      (t) =>
        Boolean(PHONETIC_PIECE_HOMOPHONES[t]) ||
        Boolean(PIECE_MAP.en[t]) ||
        t === "to" ||
        t === "on" ||
        t === "at" ||
        t === "takes" ||
        t === "captures",
    );

  const variants: Array<{ rewritten: string; penalty: number }> = [];

  // 1. Contextual "before" -> "b4"
  for (let i = 0; i < tokens.length; i += 1) {
    if (tokens[i] === "before" && hasChessContext) {
      const nextTokens = [...tokens];
      nextTokens[i] = "b4";
      variants.push({ rewritten: nextTokens.join(" "), penalty: 0.5 });
    }
  }

  // 2. Contextual rank-8 rhyme words ("fate" -> f8, "gate" -> g8, "hate" -> h8, "date" -> d8, "bait" -> b8)
  const RANK8_RHYMES: Record<string, string> = {
    fate: "f8",
    gate: "g8",
    hate: "h8",
    date: "d8",
    bait: "b8",
  };
  for (let i = 0; i < tokens.length; i += 1) {
    const sq = RANK8_RHYMES[tokens[i]];
    if (sq && i > 0) {
      const prev = tokens[i - 1];
      if (
        Boolean(PHONETIC_PIECE_HOMOPHONES[prev]) ||
        Boolean(PIECE_MAP.en[prev]) ||
        prev === "to" ||
        prev === "on" ||
        prev === "takes"
      ) {
        const nextTokens = [...tokens];
        nextTokens[i] = sq;
        variants.push({ rewritten: nextTokens.join(" "), penalty: 1.2 });
      }
    }
  }

  // 3. Contextual file + rank pairs ("app 3" -> "f3", "the 4" -> "d4", "p 4" -> "b4"/"f4")
  for (let i = 0; i < tokens.length - 1; i += 1) {
    const fileCandidates = CONTEXTUAL_FILE_CANDIDATES[tokens[i]];
    const rank = resolveRankToken(tokens[i + 1]);
    if (!fileCandidates || !rank) continue;

    for (const { file, penalty } of fileCandidates) {
      const nextTokens = [...tokens];
      nextTokens.splice(i, 2, `${file}${rank}`);
      variants.push({ rewritten: nextTokens.join(" "), penalty });
    }
  }

  return variants.sort((a, b) => a.penalty - b.penalty);
}

export function parseChessMove(
  text: string,
  lang: string = "en",
  chess?: Chess,
): string | null {
  const castle = detectCastle(text, chess);
  if (castle) return castle;

  const primary = parsePrimary(text, lang, chess, true);
  if (primary?.resolved) return primary.resolved;

  // When "to" preceded a destination square after a file ("rook a to d1"),
  // re-parse treating "to" as a connector instead of "2".
  if (chess && /\b[a-h]\s+(?:to|too)\b/i.test(text)) {
    const altTo = parsePrimary(text, lang, chess, false);
    if (altTo?.resolved) return altTo.resolved;
  }

  // Try phonetic coordinate hypotheses (e.g. "app 3" -> "f3", "before" -> "b4", "the 4" -> "d4").
  const hypotheses = generatePhoneticHypotheses(text);
  for (const { rewritten } of hypotheses) {
    const parsed = parsePrimary(rewritten, lang, chess, true);
    if (chess) {
      if (parsed?.resolved) return parsed.resolved;
    } else if (parsed?.candidate) {
      return parsed.candidate;
    }
  }

  // Final board-aware fallback: if a valid square was spoken without a piece
  // (e.g. ASR dropped the piece name and no pawn can reach that square), or
  // "takes <square>" was spoken with a unique capture, resolve uniquely.
  if (chess && primary) {
    const takes = detectTakes(normalizeText(text), lang);
    const uniquePieceFallback = resolveMove(
      chess,
      primary.candidate,
      primary.square,
      primary.pieceLetter,
      takes,
      { allowAnyPieceIfNoPawn: primary.pieceLetter === "" },
    );
    if (uniquePieceFallback) return uniquePieceFallback;
    return primary.candidate;
  }

  return primary ? primary.candidate : null;
}

/**
 * Evaluate N-best ASR hypotheses (e.g. Web Speech `maxAlternatives`) against
 * the live board, preferring the first hypothesis that yields a legal move.
 */
export function parseChessMoveAlternatives(
  transcripts: string[],
  lang: string = "en",
  chess?: Chess,
): { move: string; transcript: string; isLegal: boolean } | null {
  const cleaned = transcripts.map((t) => t.trim()).filter(Boolean);
  if (cleaned.length === 0) return null;

  let firstCandidate: { move: string; transcript: string } | null = null;

  for (const transcript of cleaned) {
    const parsed = parseChessMove(transcript, lang, chess);
    if (!parsed) continue;
    if (!firstCandidate) {
      firstCandidate = { move: parsed, transcript };
    }
    if (!chess) {
      return { move: parsed, transcript, isLegal: true };
    }
    try {
      const uci = parsed.match(/^([a-h][1-8])([a-h][1-8])$/);
      const testMove = uci
        ? chess.move({
            from: uci[1],
            to: uci[2],
            promotion: "q",
          })
        : chess.move(parsed);
      chess.undo();
      if (testMove) {
        return { move: parsed, transcript, isLegal: true };
      }
    } catch {
      // Not legal on this board; keep checking remaining alternatives.
    }
  }

  return firstCandidate
    ? { move: firstCandidate.move, transcript: firstCandidate.transcript, isLegal: false }
    : null;
}
