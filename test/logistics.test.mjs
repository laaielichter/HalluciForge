import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {run} from "../src/core.mjs";

test("the logistics example transfers batching, not the print shop's constraints", () => {
  const input = JSON.parse(readFileSync(new URL("../docs/logistics.json", import.meta.url), "utf8"));
  const {matches, verified} = run("hf_analogize", input);
  assert.equal(verified, false);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].id, "print-queue");
  assert.deepEqual(matches[0].sharedMotifs, ["batching"]);
  assert.ok(matches[0].hypothesis.includes(input.target));
  assert.equal(matches[0].transferBoundary, input.analogues[0].boundary);
});
