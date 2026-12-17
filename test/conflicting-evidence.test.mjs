import assert from "node:assert/strict";
import test from "node:test";
import { run } from "../src/core.mjs";

test("hf_provenance keeps both sides of a disputed delivery claim", () => {
  const claimId = "before-noon";
  const reports = [
    { claimId, sourceId: "log", relation: "supports", excerpt: "All parcels delivered by 11:45." },
    { claimId, sourceId: "receipt", relation: "contradicts", excerpt: "The last parcel arrived at 12:15." }
  ];
  const result = run("hf_provenance", {
    claims: [{ id: claimId, claim: "Every parcel arrived before noon." }],
    sources: [
      { id: "log", locator: "fixture:log", originCluster: "dispatch", reviewer: "driver" },
      { id: "receipt", locator: "fixture:receipt", originCluster: "warehouse", reviewer: "receiver" }
    ],
    reports,
    includeLinks: true
  });

  assert.deepEqual(result.claims[0].supportClusters, ["dispatch"]);
  assert.deepEqual(result.claims[0].counterClusters, ["warehouse"]);
  assert.equal(result.authenticated, false);
  assert.equal(result.links.length, 2);
  for (const report of reports) {
    const link = result.links.find(item => item.sourceId === report.sourceId);
    assert.equal(link.claimId, claimId);
    assert.equal(link.relation, report.relation);
    assert.equal(link.excerpt, report.excerpt);
    assert.equal(link.verified, false);
  }
});
