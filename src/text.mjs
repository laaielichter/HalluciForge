// Deterministic text helpers. No model, no network, no locale-dependent behaviour.

export const round = (value) => Math.round(value * 10000) / 10000;

const FOLD = new Map(Object.entries({
  "\u2018": "'", "\u2019": "'", "\u201a": "'", "\u201b": "'", "\u2032": "'",
  "\u201c": '"', "\u201d": '"', "\u201e": '"', "\u201f": '"', "\u00ab": '"', "\u00bb": '"', "\u2033": '"',
  "\u2010": "-", "\u2011": "-", "\u2012": "-", "\u2013": "-", "\u2014": "-", "\u2015": "-", "\u2212": "-",
}));
const IGNORED = /[\u00ad\u200b-\u200f\u2060\ufeff]/u;
const SPACE = /\s/u;
const LETTER = /\p{L}/u;

// Typographic normalisation that keeps, for every output character, its offset in the original text.
export function foldWithMap(input, { lower = true } = {}) {
  const out = [];
  const map = [];
  let pendingSpace = -1;
  let at = 0;
  while (at < input.length) {
    const char = String.fromCodePoint(input.codePointAt(at));
    const next = at + char.length;
    if (IGNORED.test(char)) { at = next; continue; }
    if (SPACE.test(char)) { if (pendingSpace < 0) pendingSpace = at; at = next; continue; }
    // A word hyphenated over a line break: "exam-\nple" reads as "example".
    if (char === "-" && LETTER.test(input[at - 1] ?? "")) {
      const wrap = /^\r?\n[ \t]*(?=\p{Ll})/u.exec(input.slice(next, next + 40));
      if (wrap) { at = next + wrap[0].length; continue; }
    }
    if (pendingSpace >= 0) {
      if (out.length) { out.push(" "); map.push(pendingSpace); }
      pendingSpace = -1;
    }
    const folded = (FOLD.get(char) ?? char).normalize("NFKC");
    for (const unit of lower ? folded.toLowerCase() : folded) {
      out.push(unit);
      for (let i = 0; i < unit.length; i += 1) map.push(at);
    }
    at = next;
  }
  return { text: out.join(""), map };
}

export const fold = (input) => foldWithMap(input).text;

export const words = (input) => fold(input).match(/[\p{L}\p{N}]+(?:['.,_-][\p{L}\p{N}]+)*/gu) ?? [];

// Identifier tokens: readFile_sync -> [read, file, sync]; HTTPServer2 -> [http, server, 2]
export function nameTokens(name) {
  return name
    .normalize("NFKC")
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, "$1 $2")
    .replace(/(\p{L})(\p{N})/gu, "$1 $2")
    .toLowerCase()
    .match(/\p{L}+|\p{N}+/gu) ?? [];
}

// Stops early and returns Infinity once the distance is certain to exceed max.
export function editDistance(a, b, max = Infinity) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return Infinity;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    let least = i;
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (row[j] < least) least = row[j];
    }
    if (least > max) return Infinity;
    previous = row;
  }
  return previous[b.length] > max ? Infinity : previous[b.length];
}

export function jaccard(a, b) {
  const left = new Set(a);
  const right = new Set(b);
  const union = new Set([...left, ...right]).size;
  if (!union) return 0;
  let shared = 0;
  for (const item of left) if (right.has(item)) shared += 1;
  return shared / union;
}

// Letter counts in 40 slots: a-z, 0-9 and four shared slots for everything else.
function letters(value) {
  const counts = new Uint16Array(40);
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    counts[code >= 97 && code <= 122 ? code - 97 : code >= 48 && code <= 57 ? code - 22 : 36 + (code & 3)] += 1;
  }
  return counts;
}

// What a comparison needs from a name, computed once.
export function nameShape(name) {
  const tokens = nameTokens(name);
  const joined = tokens.join("");
  return { name, tokens, joined, letters: letters(joined) };
}

// The highest character similarity two names can have, from their letters alone.
function letterBound(a, b) {
  let shared = 0;
  for (let i = 0; i < 40; i += 1) shared += a.letters[i] < b.letters[i] ? a.letters[i] : b.letters[i];
  return shared / Math.max(a.joined.length, b.joined.length);
}

// 0..1. Character similarity catches typos; token similarity catches reordered or partly renamed identifiers.
// Below the threshold the exact value does not matter and 0 is returned.
export function shapeSimilarity(a, b, threshold = 0) {
  if (!a.joined || !b.joined) return 0;
  if (a.joined === b.joined) return 1;
  const longest = Math.max(a.joined.length, b.joined.length);
  const byToken = jaccard(a.tokens, b.tokens);
  const floor = Math.max(threshold, byToken);
  const byLetter = letterBound(a, b) < floor ? 0 : 1 - editDistance(a.joined, b.joined, Math.ceil((1 - floor) * longest)) / longest;
  const best = Math.max(byToken, byLetter);
  return best < threshold ? 0 : round(best);
}

export const nameSimilarity = (a, b) => shapeSimilarity(nameShape(a), nameShape(b));

// Looks at the most promising candidates first and stops when no other can enter the result.
const MAX_COMPARED = 400;
export function nearestShape(name, shapes, { limit = 3, threshold = 0.6 } = {}) {
  const wanted = nameShape(name);
  if (!wanted.joined) return [];
  const ranked = [];
  for (const shape of shapes) {
    if (!shape.joined) continue;
    const bound = Math.max(letterBound(wanted, shape), jaccard(wanted.tokens, shape.tokens));
    if (bound >= threshold) ranked.push({ shape, bound });
  }
  ranked.sort((a, b) => b.bound - a.bound);
  const best = [];
  for (const { shape, bound } of ranked.slice(0, MAX_COMPARED)) {
    if (best.length >= limit && bound < best.at(-1).similarity) break;
    const similarity = shapeSimilarity(wanted, shape, best.length >= limit ? best.at(-1).similarity : threshold);
    if (similarity < threshold) continue;
    best.push({ name: shape.name, similarity });
    best.sort((x, y) => y.similarity - x.similarity || (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
    best.length = Math.min(best.length, limit);
  }
  return best;
}

export const nearest = (name, candidates, options) => nearestShape(name, candidates.map(nameShape), options);

const SCALE = { k: 1e3, thousand: 1e3, duizend: 1e3, m: 1e6, mln: 1e6, million: 1e6, miljoen: 1e6, bn: 1e9, billion: 1e9, miljard: 1e9 };

// Every reading of a written number. "1,200" and "1.200" are ambiguous across locales, so both readings are kept.
function readings(raw) {
  const values = new Set();
  if (raw.startsWith("-")) return readings(raw.slice(1)).map((value) => -value);
  const plain = Number(raw.replace(/[ ']/g, ""));
  if (Number.isFinite(plain)) values.add(plain);
  if (/^\d{1,3}([.,' ]\d{3})+$/.test(raw)) values.add(Number(raw.replace(/[.,' ]/g, "")));
  if (/^\d{1,3}(,\d{3})+\.\d+$/.test(raw)) values.add(Number(raw.replace(/,/g, "")));
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(raw)) values.add(Number(raw.replace(/\./g, "").replace(",", ".")));
  if (/^\d+,\d+$/.test(raw)) values.add(Number(raw.replace(",", ".")));
  return [...values];
}

// Numbers with their position and possible values. Digits inside identifiers (utf8, v2, h01) are skipped.
export function numbers(input) {
  const found = [];
  const pattern = /(?<![\p{L}\p{N}_.,])(?<![\p{L}\p{N}_]-)(-?\d+(?:[.,' ]\d{3})*(?:[.,]\d+)?)(?![.,]\d)(?:\s?(thousand|million|billion|duizend|miljoen|miljard|mln|bn|k|m)(?![\p{L}\p{N}]))?(?=(\s?%)?)(?![\p{N}_])/giu;
  for (const match of input.matchAll(pattern)) {
    const after = input[match.index + match[0].length] ?? "";
    if (!match[2] && /[\p{L}_]/u.test(after) && !/^(?:ms|s|x|px|gb|mb|kb|kg|km|cm|mm|h|d|°)/iu.test(input.slice(match.index + match[0].length))) continue;
    const scale = match[2] ? SCALE[match[2].toLowerCase()] : 1;
    const base = readings(match[1]);
    if (!base.length) continue;
    found.push({ raw: match[0].trim(), index: match.index, values: base.map((value) => value * scale), percent: Boolean(match[3]) });
  }
  return found;
}

// Rows such as "main.gd,1,8.727,39.0" read as one long number. Every cell of such a row is looked at on its own.
// A plain "1,234,567" is left alone: all its later cells have exactly three digits.
export function sourceNumbers(input) {
  const found = numbers(input);
  for (const line of input.matchAll(/[^\r\n]+/g)) {
    const cells = line[0].split(",");
    if (cells.length < 4 || cells.slice(1).every((cell) => /^\d{3}$/.test(cell.trim()))) continue;
    if (cells.filter((cell) => /^\s*-?\d+(?:\.\d+)?\s*$/.test(cell)).length < 2) continue;
    let at = line.index;
    for (const cell of cells) {
      if (/^\s*-?\d+(?:\.\d+)?\s*$/.test(cell)) found.push({ raw: cell.trim(), index: at + cell.search(/\S/), values: [Number(cell)], percent: false });
      at += cell.length + 1;
    }
  }
  return found;
}

// True when a number is a shorter notation of a more precise one: 8.7 for 8.727, but not 8.8.
// One digit says too little: 4 would match any number between 3.5 and 4.5.
export function isRounded(short, precise) {
  const decimals = (raw) => (/^-?\d+[.,](\d+)$/.exec(raw)?.[1] ?? "").length;
  if (/[.,' ]\d{3}$/.test(short.raw) || !/^-?\d+(?:[.,]\d+)?$/.test(short.raw) || !/^-?\d+[.,]\d+$/.test(precise.raw)) return false;
  if (short.raw.replace(/\D/g, "").replace(/^0+/, "").length < 2) return false;
  const kept = decimals(short.raw);
  if (decimals(precise.raw) <= kept) return false;
  const value = (raw) => Number(raw.replace(",", "."));
  return Math.abs(value(short.raw) - value(precise.raw)) <= 0.5 * 10 ** -kept + 1e-9;
}

export const sameNumber = (a, b) => a.values.some((x) => b.values.some((y) => Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x), Math.abs(y))));

export const excerpt = (input, max = 160) => {
  const line = input.replace(/\s+/gu, " ").trim();
  return line.length > max ? line.slice(0, max - 1) + "\u2026" : line;
};
