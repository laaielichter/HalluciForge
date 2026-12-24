import { createHash } from "node:crypto";
import { assertUnique } from "./schema.mjs";
import { excerpt, jaccard, numbers, sameNumber, words } from "./text.mjs";

// Compares what an agent received with what it passes on. Unsupported statements tend to gain certainty
// and detail at every handoff; this shows where that happened.
const RANK = { unknown: 0, speculative: 1, inferred: 2, reported: 3, sourced: 4, verified: 5 };
export const STATUSES = Object.keys(RANK);
const HEDGE = /\b(?:may|might|could|possibly|perhaps|likely|probably|suggests?|appears? to|seems?|approximately|about|around|roughly|estimated?|preliminary|untested|unverified|not (?:yet )?(?:tested|verified|confirmed)|assum(?:e|ed|ing|ption)|mogelijk|misschien|waarschijnlijk|ongeveer|circa|lijkt|vermoedelijk|geschat|nog niet (?:getest|gecontroleerd))\b/iu;
const NEGATION = /\b(?:not|no|never|none|without|cannot|can't|don't|doesn't|didn't|isn't|aren't|wasn't|won't|niet|geen|nooit|zonder)\b/iu;
const SURE = /\b(?:proven|proves|confirmed|certain(?:ly)?|definitely|always|guaranteed|clearly|undoubtedly|bewezen|zeker|altijd|gegarandeerd|duidelijk)\b/iu;

export const sealClaims = (claims) =>
  "sha256:" + createHash("sha256").update(JSON.stringify(claims.map((claim) => [claim.id, claim.text, claim.status, [...(claim.evidence ?? [])].sort()]))).digest("hex");

export function checkHandoff({ received, passed, seal }) {
  assertUnique(received, "received claim");
  assertUnique(passed, "passed claim");
  const source = new Map(received.map((claim) => [claim.id, claim]));
  const receivedSeal = sealClaims(received);
  const findings = [];
  const used = new Set();
  const mapping = [];
  const receivedWords = received.map((claim) => ({ id: claim.id, words: new Set(words(claim.text)) }));

  for (const claim of passed) {
    let from = claim.from ?? [];
    for (const id of from) if (!source.has(id)) throw new Error(`Passed claim "${claim.id}" comes from unknown claim "${id}"`);
    let matched = "declared";
    if (claim.from === undefined) {
      const own = new Set(words(claim.text));
      const best = receivedWords.map((other) => ({ id: other.id, score: jaccard(own, other.words) })).sort((a, b) => b.score - a.score)[0];
      from = best && best.score >= 0.35 ? [best.id] : [];
      matched = from.length ? "by_wording" : "none";
    }
    from.forEach((id) => used.add(id));
    const add = (code, detail, severity = "error") => findings.push({ claimId: claim.id, code, severity, detail, from });
    const parents = from.map((id) => source.get(id));
    const oldEvidence = new Set(parents.flatMap((parent) => parent.evidence ?? []));
    const newEvidence = (claim.evidence ?? []).filter((item) => !oldEvidence.has(item));

    mapping.push({ claimId: claim.id, from, matched, ...(newEvidence.length ? { newEvidence } : {}) });

    if (!parents.length) {
      if (RANK[claim.status] >= RANK.reported && !(claim.evidence ?? []).length) add("new_claim_without_evidence", `Passed on as "${claim.status}" but it was not received and has no evidence.`);
      continue;
    }
    const strongest = Math.min(...parents.map((parent) => RANK[parent.status]));
    if (RANK[claim.status] > strongest && !newEvidence.length) add("status_raised", `Received as "${STATUSES[strongest]}", passed on as "${claim.status}" without new evidence.`);
    const parentText = parents.map((parent) => parent.text).join("\n");
    if (HEDGE.test(parentText) && !HEDGE.test(claim.text) && RANK[claim.status] >= RANK.reported) add("reservation_lost", `Received with "${HEDGE.exec(parentText)[0]}"; passed on as plain fact.`);
    if (SURE.test(claim.text) && !SURE.test(parentText)) add("certainty_added", `"${SURE.exec(claim.text)[0]}" was not in the received text.`);
    if (NEGATION.test(parentText) !== NEGATION.test(claim.text) && jaccard(words(parentText), words(claim.text)) >= 0.5) add("negation_changed", "One version contains a negation and the other does not.");
    const known = [...numbers(parentText), ...parents.flatMap((parent) => (parent.evidence ?? []).flatMap((item) => numbers(item)))];
    const added = numbers(claim.text).filter((entry) => !known.some((other) => sameNumber(entry, other)));
    if (added.length && !newEvidence.length) add("number_added", `Not received: ${added.map((entry) => entry.raw).join(", ")}.`);
    const names = properNames(claim.text).filter((name) => !parentText.toLowerCase().includes(name.toLowerCase()));
    if (names.length && !newEvidence.length) add("name_added", `Not received: ${names.join(", ")}.`, "warning");
  }
  const dropped = received.filter((claim) => !used.has(claim.id)).map((claim) => ({ id: claim.id, status: claim.status, text: excerpt(claim.text, 160), important: ["unknown", "speculative"].includes(claim.status) || NEGATION.test(claim.text) || HEDGE.test(claim.text) }));
  const sealMatches = seal === undefined ? null : seal === receivedSeal;
  const errors = findings.filter((finding) => finding.severity === "error").length + (sealMatches === false ? 1 : 0);
  return {
    schemaVersion: 1,
    status: errors ? "repair_before_passing_on" : findings.length || dropped.some((claim) => claim.important) ? "review" : "kept_intact",
    findings,
    dropped,
    mapping,
    seals: { received: receivedSeal, passed: sealClaims(passed), expected: seal ?? null, matches: sealMatches },
    nextAction: errors ? "Restore the original status and wording, or add the new evidence that justifies the change." : "Pass the claims on together with seals.passed, so the next agent can detect changes.",
    limitations: ["Compares wording, numbers, names and declared status. A rewrite with the same words and another meaning can pass.", "A seal shows that the packet is unchanged. It does not show who made it or that it is true."],
  };
}

const properNames = (value) => [...new Set([...value.matchAll(/(?<=[\p{Ll}\p{N},;:] )\p{Lu}[\p{L}\p{N}-]{2,}(?: \p{Lu}[\p{L}\p{N}-]+)*/gu)].map((match) => match[0]))].slice(0, 10);
