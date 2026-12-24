import { assertUnique } from "./schema.mjs";
import { excerpt, fold, jaccard, numbers, round, sameNumber, words } from "./text.mjs";

// Groups several answers to one question. Scattered answers are a warning sign; agreement is not proof,
// because models trained on similar data can share the same invention.
export function groupAnswers({ samples, items }) {
  assertUnique(samples, "sample");
  const groups = [];
  for (const sample of samples) {
    const home = groups.find((group) => sameAnswer(group.samples[0].answer, sample.answer));
    if (home) home.samples.push(sample); else groups.push({ samples: [sample] });
  }
  groups.sort((a, b) => b.samples.length - a.samples.length || (a.samples[0].id < b.samples[0].id ? -1 : 1));
  const total = samples.length;
  const entropy = groups.reduce((sum, { samples: members }) => sum - (members.length / total) * Math.log2(members.length / total), 0);
  const spread = total > 1 ? round(entropy / Math.log2(total)) : 0;
  const share = round(groups[0].samples.length / total);
  const models = [...new Set(samples.map((sample) => sample.model).filter(Boolean))].sort();
  const status = total < 3 ? "too_few_samples" : share >= 0.8 ? "stable" : share > 0.5 ? "leaning" : "scattered";
  const output = {
    schemaVersion: 1,
    status,
    samples: total,
    models,
    largestShare: share,
    spread,
    groups: groups.map((group) => ({ answer: excerpt(group.samples[0].answer, 200), count: group.samples.length, sampleIds: group.samples.map((sample) => sample.id), models: [...new Set(group.samples.map((sample) => sample.model).filter(Boolean))].sort() })),
    verified: false,
  };
  if (items) output.items = groupItems(items, samples);
  output.nextAction = {
    too_few_samples: "Ask at least three times in separate contexts before reading anything into this.",
    stable: "The answer is repeatable. Check it against a source: hf_check_refs for names, hf_check_quotes for facts.",
    leaning: "Check the largest group against a source before using it, and look at why the others differ.",
    scattered: "Do not state any of these as fact. Look the answer up, or use the variants as ideas through hf_forge.",
  }[status];
  output.limitations = ["Agreement measures repeatability, not truth. Different models can repeat the same invented name.", "Long answers are grouped by wording. Ask for short answers, or pass items, for a sharper comparison."];
  return output;
}

function sameAnswer(a, b) {
  const x = fold(a).replace(/[.!\s]+$/u, "");
  const y = fold(b).replace(/[.!\s]+$/u, "");
  if (x === y) return true;
  const left = numbers(a);
  const right = numbers(b);
  // Answers that name different numbers are different answers, whatever the other words say.
  if (left.length || right.length) {
    if (left.length !== right.length || !left.every((entry) => right.some((other) => sameNumber(entry, other)))) return false;
  }
  const p = words(a);
  const q = words(b);
  const negated = (value) => /\b(?:not|no|never|cannot|n't|niet|geen|nooit|nicht|kein|pas|jamais)\b/iu.test(value);
  if (negated(a) !== negated(b)) return false;
  if (Math.min(p.length, q.length) <= 3) return p.join(" ") === q.join(" ") || (left.length > 0 && jaccard(p, q) >= 0.3);
  return jaccard(p, q) >= 0.6;
}

// For list answers: how often each item came back, and in how many models.
function groupItems(items, samples) {
  const known = new Map(samples.map((sample) => [sample.id, sample]));
  const seen = new Map();
  for (const { sampleId, name } of items) {
    if (!known.has(sampleId)) throw new Error(`Item "${excerpt(name, 40)}" names unknown sample "${sampleId}"`);
    const key = fold(name);
    const entry = seen.get(key) ?? { name, sampleIds: new Set(), models: new Set() };
    entry.sampleIds.add(sampleId);
    const { model } = known.get(sampleId);
    if (model) entry.models.add(model);
    seen.set(key, entry);
  }
  return [...seen.values()]
    .map((entry) => ({ name: entry.name, samples: entry.sampleIds.size, share: round(entry.sampleIds.size / samples.length), models: entry.models.size, once: entry.sampleIds.size === 1 }))
    .sort((a, b) => b.samples - a.samples || b.models - a.models || (a.name < b.name ? -1 : 1));
}
