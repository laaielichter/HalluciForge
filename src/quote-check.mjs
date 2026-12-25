import { excerpt, foldWithMap, isRounded, numbers, round, sameNumber, sourceNumbers } from "./text.mjs";

// Finds a quote in the supplied sources, or shows how it was changed. Offsets refer to the original source text.
const TOKEN = /[\p{L}\p{N}]+(?:['.,_-][\p{L}\p{N}]+)*/gu;
const NEGATION = /^(?:not|no|never|none|without|cannot|can't|don't|doesn't|didn't|isn't|aren't|wasn't|won't|hardly|niet|geen|nooit|zonder|nicht|kein|keine|nie|pas|jamais|aucun|sin|nunca)$/;
const HEDGE = /^(?:may|might|could|can|possibly|perhaps|likely|probably|suggests?|appears?|seems?|approximately|about|around|roughly|estimated|preliminary|mogelijk|misschien|waarschijnlijk|ongeveer|circa|lijkt|kan)$/;

const tokenise = (value) => [...value.matchAll(TOKEN)].map((match) => ({ word: match[0], start: match.index, end: match.index + match[0].length }));

function prepare(source) {
  const folded = foldWithMap(source.text);
  return { id: source.id, original: source.text, folded, tokens: tokenise(folded.text) };
}

const locate = (source, start, end) => {
  const from = source.folded.map[start];
  const lastChar = source.folded.map[end - 1];
  return { sourceId: source.id, start: from, end: lastChar + String.fromCodePoint(source.original.codePointAt(lastChar)).length };
};
const textAt = (source, place) => source.original.slice(place.start, place.end);
const boundary = (value, start, end) => !/[\p{L}\p{N}]/u.test((value[start - 1] ?? " ")) && !/[\p{L}\p{N}]/u.test(value[end] ?? " ");

function findExact(source, needle, from = 0) {
  let at = source.folded.text.indexOf(needle, from);
  while (at >= 0) {
    if (boundary(source.folded.text, at, at + needle.length) || !/^[\p{L}\p{N}]/u.test(needle)) return at;
    at = source.folded.text.indexOf(needle, at + 1);
  }
  return -1;
}

// Word-level alignment of the quote with a window of the source. Returns similarity and the differences.
function align(quote, window) {
  const rows = quote.length + 1;
  const cols = window.length + 1;
  const cost = new Uint16Array(rows * cols);
  for (let i = 1; i < rows; i += 1) cost[i * cols] = i;
  for (let i = 1; i < rows; i += 1)
    for (let j = 1; j < cols; j += 1)
      cost[i * cols + j] = Math.min(cost[(i - 1) * cols + j] + 1, cost[i * cols + j - 1] + 1, cost[(i - 1) * cols + j - 1] + (quote[i - 1].word === window[j - 1].word ? 0 : 1));
  let end = 0;
  for (let j = 0; j < cols; j += 1) if (cost[(rows - 1) * cols + j] < cost[(rows - 1) * cols + end]) end = j;
  const changes = [];
  let i = rows - 1;
  let j = end;
  while (i > 0) {
    const here = cost[i * cols + j];
    if (j > 0 && here === cost[(i - 1) * cols + j - 1] + (quote[i - 1].word === window[j - 1].word ? 0 : 1)) {
      if (quote[i - 1].word !== window[j - 1].word) changes.push({ quoted: quote[i - 1].word, source: window[j - 1].word });
      i -= 1; j -= 1;
    } else if (here === cost[(i - 1) * cols + j] + 1) { changes.push({ quoted: quote[i - 1].word, source: null }); i -= 1; }
    else { changes.push({ quoted: null, source: window[j - 1].word }); j -= 1; }
  }
  return { similarity: round(1 - Math.min(1, cost[(rows - 1) * cols + end] / quote.length)), from: j, to: end, changes: changes.reverse() };
}

function closest(source, quote) {
  const size = quote.length;
  if (!size || !source.tokens.length) return null;
  const need = new Map();
  for (const { word } of quote) need.set(word, (need.get(word) ?? 0) + 1);
  const width = Math.min(source.tokens.length, size + Math.max(2, Math.ceil(size * 0.25)));
  const have = new Map();
  let shared = 0;
  const add = (word) => { if (!need.has(word)) return; const n = (have.get(word) ?? 0) + 1; have.set(word, n); if (n <= need.get(word)) shared += 1; };
  const drop = (word) => { if (!need.has(word)) return; const n = have.get(word); have.set(word, n - 1); if (n <= need.get(word)) shared -= 1; };
  const best = [];
  for (let end = 0; end < source.tokens.length; end += 1) {
    add(source.tokens[end].word);
    if (end >= width) drop(source.tokens[end - width].word);
    const start = Math.max(0, end - width + 1);
    if (end < width - 1 && end !== source.tokens.length - 1) continue;
    if (best.length < 4 || shared > best.at(-1).shared) {
      const near = best.find((entry) => Math.abs(entry.start - start) < Math.ceil(size / 2));
      if (near) { if (shared > near.shared) Object.assign(near, { start, shared }); } else best.push({ start, shared });
      best.sort((a, b) => b.shared - a.shared || a.start - b.start);
      best.length = Math.min(best.length, 4);
    }
  }
  let result = null;
  for (const { start, shared: overlap } of best) {
    if (overlap / size < 0.4) continue;
    const window = source.tokens.slice(start, start + width);
    const aligned = align(quote, window);
    if (!result || aligned.similarity > result.similarity) result = { ...aligned, source, first: window[aligned.from], last: window[Math.max(aligned.from, aligned.to - 1)] };
  }
  return result;
}

function checkQuote(quote, sources, named) {
  const order = named ? [named, ...sources.filter((source) => source !== named)] : sources;
  const folded = foldWithMap(quote).text.replace(/^["'\s]+|["'\s]+$/g, "");
  const pieces = folded.split(/\s*(?:\[?\.{3,}\]?|\[?\u2026\]?|\[[^\]]{0,60}\])\s*/).map((piece) => piece.replace(/^[\s,;:]+|[\s,;:]+$/g, "")).filter((piece) => /[\p{L}\p{N}]/u.test(piece));
  if (!pieces.length) return { verdict: "not_checkable", detail: "The quote holds no words." };
  const elsewhere = (source) => named && source !== named;

  for (const source of order) {
    const places = [];
    let from = 0;
    for (const piece of pieces) {
      const at = findExact(source, piece, from);
      if (at < 0) break;
      places.push(locate(source, at, at + piece.length));
      from = at + piece.length;
    }
    if (places.length !== pieces.length) continue;
    const base = { places, found: excerpt(places.map((place) => textAt(source, place)).join(" \u2026 "), 400) };
    if (elsewhere(source)) return { verdict: "wrong_source", detail: `The text is in ${source.id}, not in ${named.id}.`, ...base };
    if (pieces.length > 1) {
      const gap = Math.max(...places.slice(1).map((place, index) => place.start - places[index].end));
      const dropped = places.slice(1).flatMap((place, index) => tokenise(foldWithMap(source.original.slice(places[index].end, place.start)).text)).filter(({ word }) => NEGATION.test(word)).map(({ word }) => word);
      if (dropped.length && gap <= 600) return { verdict: "stitched", detail: `The left-out part contains "${dropped[0]}"; check that the quote keeps the meaning.`, meaningRisks: ["negation_left_out"], ...base };
      return { verdict: gap > 600 ? "stitched" : "found", detail: gap > 600 ? `The parts are up to ${gap} characters apart in the source; check that joining them keeps the meaning.` : "Every part is in the source, in this order.", ...base };
    }
    const same = textAt(source, places[0]) === quote.trim().replace(/^["'\u201c\u2018]+|["'\u201d\u2019]+$/g, "");
    return { verdict: "found", detail: same ? "Character for character." : "Same words; only case, spacing or typography differs.", ...base };
  }

  const tokens = tokenise(pieces.join(" "));
  let best = null;
  for (const source of order) {
    const candidate = closest(source, tokens);
    if (candidate && (!best || candidate.similarity > best.similarity + (elsewhere(source) ? 0.05 : 0))) best = candidate;
  }
  if (!best || best.similarity < 0.6) return { verdict: "not_found", detail: best ? `The closest passage shares ${Math.round(best.similarity * 100)}% of the words.` : "No passage in the sources resembles it.", ...(best ? { closest: describe(best) } : {}) };
  const risks = [];
  for (const change of best.changes) {
    const pair = [change.quoted, change.source].filter(Boolean);
    if (pair.some((word) => /\d/.test(word))) risks.push("number_changed");
    if (pair.some((word) => NEGATION.test(word))) risks.push("negation_changed");
    if (pair.some((word) => HEDGE.test(word))) risks.push("certainty_changed");
  }
  return { verdict: "altered", detail: `${best.changes.length} word${best.changes.length === 1 ? " differs" : "s differ"} from the source.`, meaningRisks: [...new Set(risks)], changes: best.changes.slice(0, 20), closest: describe(best), ...(elsewhere(best.source) ? { sourceMismatch: true } : {}) };
}

function describe(best) {
  const place = locate(best.source, best.first.start, best.last.end);
  return { ...place, similarity: best.similarity, text: excerpt(textAt(best.source, place), 400) };
}

function checkNumbers(claim, sources) {
  const recorded = sources.map((source) => ({ id: source.id, found: sourceNumbers(source.original), text: source.original }));
  return numbers(claim).map((entry) => {
    for (const source of recorded) {
      const hit = source.found.find((other) => sameNumber(entry, other) && entry.percent === other.percent) ?? source.found.find((other) => sameNumber(entry, other));
      if (hit) return { number: entry.raw, inSource: true, sourceId: source.id, context: excerpt(source.text.slice(Math.max(0, hit.index - 50), hit.index + hit.raw.length + 50), 130) };
    }
    for (const source of recorded) {
      const hit = source.found.find((other) => entry.percent === other.percent && isRounded(entry, other));
      if (hit) return { number: entry.raw, inSource: true, rounded: true, sourceNumber: hit.raw, sourceId: source.id, context: excerpt(source.text.slice(Math.max(0, hit.index - 50), hit.index + hit.raw.length + 50), 130) };
    }
    return { number: entry.raw, inSource: false };
  });
}

export function checkQuotes({ sources, items }) {
  const prepared = sources.map(prepare);
  const byId = new Map(prepared.map((source) => [source.id, source]));
  const results = items.map((item) => {
    if (item.quote === undefined && item.claim === undefined) throw new Error(`Item "${item.id}" needs a quote, a claim, or both`);
    if (item.sourceId !== undefined && !byId.has(item.sourceId)) throw new Error(`Item "${item.id}" names unknown source "${item.sourceId}"; known: ${[...byId.keys()].join(", ")}`);
    const named = item.sourceId ? byId.get(item.sourceId) : null;
    const out = { id: item.id };
    if (item.quote !== undefined) out.quote = checkQuote(item.quote, prepared, named);
    if (item.claim !== undefined) {
      const checked = checkNumbers(item.claim, named ? [named] : prepared);
      const near = closestTo(item.claim, named ? [named] : prepared);
      out.claim = { numbers: checked, unsupportedNumbers: checked.filter((entry) => !entry.inSource).map((entry) => entry.number), ...(near ? { closest: near } : {}) };
    }
    const quoteBad = out.quote && !["found", "not_checkable"].includes(out.quote.verdict);
    out.usable = !quoteBad && !(out.claim?.unsupportedNumbers.length);
    return out;
  });
  const problems = results.filter((result) => !result.usable).map((result) => result.id);
  return {
    schemaVersion: 1,
    status: problems.length ? "problems_found" : "all_found",
    problems,
    results,
    nextAction: problems.length ? "Replace altered quotes with the source text, correct the source name, or drop the item." : "The words and numbers are in the sources. Whether they support your conclusion is still your judgement.",
    limitations: ["Compares words and numbers with the supplied text. It does not judge whether a paraphrase follows from the source, or whether the source is right.", "A number that occurs anywhere in the source counts as present, also when it belongs to something else; two swapped values are not noticed. In a log or table with many numbers, pass only the lines your sentence is about.", "A number marked rounded is a shorter form of a more precise one in the source; read its context."],
  };
}

function closestTo(claim, sources) {
  let best = null;
  const tokens = tokenise(foldWithMap(claim).text);
  for (const source of sources) {
    const candidate = closest(source, tokens);
    if (candidate && (!best || candidate.similarity > best.similarity)) best = candidate;
  }
  return best ? describe(best) : null;
}
