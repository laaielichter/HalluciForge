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

export function editDistance(a, b) {
  if (a === b) return 0;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1)
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    previous = row;
  }
  return previous[b.length];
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

// 0..1. Character similarity catches typos; token similarity catches reordered or partly renamed identifiers.
export function nameSimilarity(a, b) {
  const x = nameTokens(a);
  const y = nameTokens(b);
  const left = x.join("");
  const right = y.join("");
  if (!left || !right) return 0;
  if (left === right) return 1;
  const chars = 1 - editDistance(left, right) / Math.max(left.length, right.length);
  return round(Math.max(chars, jaccard(x, y)));
}

export function nearest(name, candidates, { limit = 3, threshold = 0.6 } = {}) {
  return candidates
    .map((candidate) => ({ name: candidate, similarity: nameSimilarity(name, candidate) }))
    .filter((entry) => entry.similarity >= threshold)
    .sort((x, y) => y.similarity - x.similarity || (x.name < y.name ? -1 : x.name > y.name ? 1 : 0))
    .slice(0, limit);
}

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

export const sameNumber = (a, b) => a.values.some((x) => b.values.some((y) => Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x), Math.abs(y))));

export const excerpt = (input, max = 160) => {
  const line = input.replace(/\s+/gu, " ").trim();
  return line.length > max ? line.slice(0, max - 1) + "\u2026" : line;
};
