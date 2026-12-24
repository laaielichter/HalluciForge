import { assertUnique } from "./schema.mjs";

// Follows what rests on what. One unsupported premise can carry a whole plan; the gate shows which conclusions
// fall with it, and which check frees the most work. Early ideas may be wild, later stages may not rest on them.
const SOLID = new Set(["verified", "sourced"]);
const DEAD = new Set(["refuted"]);

export function gateClaims({ stage, claims }) {
  assertUnique(claims, "claim");
  const byId = new Map(claims.map((claim) => [claim.id, claim]));
  for (const claim of claims) for (const id of claim.dependsOn ?? []) if (!byId.has(id)) throw new Error(`Claim "${claim.id}" depends on unknown claim "${id}"`);
  const loops = findLoops(claims, byId);
  const looped = new Set(loops.flat());

  // Every open or refuted claim that a claim rests on, directly or through others.
  const rootsOf = (id) => {
    const visited = new Set();
    const queue = [...(byId.get(id).dependsOn ?? [])];
    while (queue.length) {
      const parent = queue.pop();
      if (visited.has(parent)) continue;
      visited.add(parent);
      queue.push(...(byId.get(parent).dependsOn ?? []));
    }
    return [...visited].filter((parent) => !SOLID.has(byId.get(parent).status));
  };

  const results = claims.map((claim) => {
    const roots = rootsOf(claim.id).filter((id) => id !== claim.id).sort();
    const refuted = roots.filter((id) => DEAD.has(byId.get(id).status));
    const reasons = [];
    if (DEAD.has(claim.status)) reasons.push("refuted");
    if (refuted.length) reasons.push("rests_on_refuted");
    if (looped.has(claim.id)) reasons.push("circular");
    if (stage !== "explore" && !DEAD.has(claim.status)) {
      if (!SOLID.has(claim.status) && !claim.test) reasons.push("open_without_test");
      if (stage === "deliver" && !SOLID.has(claim.status) && !claim.labelled) reasons.push("open_and_not_labelled");
      if (stage === "deliver" && roots.length > refuted.length && SOLID.has(claim.status)) reasons.push("rests_on_open_claim");
    }
    return { id: claim.id, status: claim.status, allowed: reasons.length === 0, reasons, restsOn: roots };
  });

  const open = claims.filter((claim) => !SOLID.has(claim.status) && !DEAD.has(claim.status));
  const carries = (id) => results.filter((result) => result.restsOn.includes(id)).map((result) => result.id);
  const checkFirst = open.map((claim) => ({ id: claim.id, carries: carries(claim.id).length, claims: carries(claim.id), hasTest: Boolean(claim.test) })).sort((a, b) => b.carries - a.carries || Number(b.hasTest) - Number(a.hasTest) || (a.id < b.id ? -1 : 1)).slice(0, 10);
  const blocked = results.filter((result) => !result.allowed).map((result) => result.id);
  const fallen = claims.filter((claim) => DEAD.has(claim.status)).map((claim) => ({ id: claim.id, takesDown: carries(claim.id) }));
  return {
    schemaVersion: 1,
    stage,
    status: blocked.length ? "hold" : "go",
    blocked,
    results,
    checkFirst,
    fallen,
    loops,
    executionAuthorized: false,
    nextAction: blocked.length
      ? checkFirst.length && checkFirst[0].carries ? `Check "${checkFirst[0].id}" first: ${checkFirst[0].carries} other claim(s) rest on it.` : "Test, label or remove the blocked claims."
      : stage === "explore" ? "Keep exploring. Give every idea you want to keep a test before the choose stage." : "No blocked claim. This is not a review of the claims themselves.",
    limitations: ["Statuses and dependencies come from you. A dependency you leave out is not seen."],
  };
}

function findLoops(claims, byId) {
  const loops = [];
  const state = new Map();
  const stack = [];
  const visit = (id) => {
    state.set(id, 1);
    stack.push(id);
    for (const parent of byId.get(id).dependsOn ?? []) {
      if (state.get(parent) === 1) loops.push(stack.slice(stack.indexOf(parent)));
      else if (!state.has(parent)) visit(parent);
    }
    stack.pop();
    state.set(id, 2);
  };
  for (const claim of claims) if (!state.has(claim.id)) visit(claim.id);
  return loops;
}
