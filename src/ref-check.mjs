import { nameShape, nameTokens, nearestShape } from "./text.mjs";

// Checks names against a list of names that really exist: functions, files, packages, settings, case numbers, DOIs.
// "missing" is only possible when the caller says the list is complete. An incomplete list gives "unknown".
export function checkRefs({ inventory, refs }) {
  const lists = new Map();
  for (const entry of inventory) {
    if (lists.has(entry.kind)) throw new Error(`Duplicate inventory kind "${entry.kind}"; merge the names into one list`);
    lists.set(entry.kind, { complete: entry.complete, names: new Set(entry.names), lower: new Map(entry.names.map((name) => [name.toLowerCase(), name])), shapes: null, parents: null });
  }
  const seen = new Set();
  const results = refs.map((ref) => {
    if (seen.has(ref.id)) throw new Error(`Duplicate ref id "${ref.id}"`);
    seen.add(ref.id);
    const base = { id: ref.id, kind: ref.kind, name: ref.name };
    const list = lists.get(ref.kind);
    if (list?.names.has(ref.name)) return { ...base, verdict: "exists" };
    const other = [...lists].filter(([kind, entry]) => kind !== ref.kind && entry.names.has(ref.name)).map(([kind]) => kind);
    if (other.length) return { ...base, verdict: "other_kind", detail: `Known as ${other.join(", ")}, not as ${ref.kind}.` };
    if (!list) return { ...base, verdict: "unknown", detail: `No list was supplied for kind "${ref.kind}".` };
    const cased = list.lower.get(ref.name.toLowerCase());
    if (cased) return { ...base, verdict: "different_case", detail: `The exact name is ${cased}.`, suggestions: [cased] };
    list.shapes ??= [...list.names].map(nameShape);
    list.parents ??= parentsOf(list.names);
    const suggestions = nearestShape(ref.name, list.shapes).map((entry) => entry.name);
    const known = parent(ref.name, list.parents);
    const extra = { ...(suggestions.length ? { suggestions } : {}), ...(known ? { knownPart: known } : {}) };
    return list.complete
      ? { ...base, verdict: "missing", detail: known ? `${known} exists; the rest of the name does not.` : "Not in the complete list.", ...extra }
      : { ...base, verdict: "unknown", detail: "Not in the list, and the list is not complete.", ...extra };
  });
  const missing = results.filter((result) => ["missing", "different_case", "other_kind"].includes(result.verdict));
  const unknown = results.filter((result) => result.verdict === "unknown");
  return {
    schemaVersion: 1,
    status: missing.length ? "invented_or_misnamed" : unknown.length ? "not_established" : "all_exist",
    counts: { exists: results.length - missing.length - unknown.length, wrong: missing.length, unknown: unknown.length },
    results,
    misses: results.filter((result) => result.verdict === "missing").map(({ id, kind, name }) => ({ id, kind, name })),
    nextAction: missing.length ? "Use a real name, or treat the missing one as an idea: pass misses to hf_mine or one miss to hf_forge." : unknown.length ? "Look the unknown names up before using them." : "Every name exists in the supplied lists. That does not show that it does what you expect.",
    limitations: ["The caller supplies the lists; their completeness is not checked.", "A name that exists can still be wrong for the job. For packages, existing on a registry does not make it safe."],
  };
}

const SPLIT = /(?=[./:#])/;

// Every known name and every beginning of one: "fs.promises.readFile" also makes "fs" and "fs.promises" known.
function parentsOf(names) {
  const known = new Set(names);
  for (const name of names) {
    const parts = name.split(SPLIT);
    for (let length = 1; length < parts.length; length += 1) known.add(parts.slice(0, length).join(""));
  }
  return known;
}

// The longest known beginning of a dotted, slashed or scoped name: fs.readFileSoon -> fs
function parent(name, known) {
  const parts = name.split(SPLIT);
  for (let length = parts.length - 1; length > 0; length -= 1) {
    const candidate = parts.slice(0, length).join("");
    if (known.has(candidate) && nameTokens(candidate).length) return candidate;
  }
  return null;
}
