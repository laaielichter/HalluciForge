import assert from "node:assert/strict";
import test from "node:test";
import { run } from "../src/core.mjs";

test("hf_feedback averages the squared errors of the two glossary predictions", () => {
  const train = { id: "train", prediction: 0.8, outcome: true };
  const build = { id: "build", prediction: 0.4, outcome: false };

  assert.equal(run("hf_feedback", { cases: [train] }).brier, 0.04);
  assert.equal(run("hf_feedback", { cases: [build] }).brier, 0.16);
  assert.equal(run("hf_feedback", { cases: [train, build] }).brier, 0.1);
});
