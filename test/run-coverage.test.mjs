import assert from "node:assert/strict";
import test from "node:test";
import { run } from "../src/core.mjs";
import { claimbenchInput, scoreClaimbench, scoreClaimcheck } from "../bench/external.mjs";

const command = (id, line, exitCode, output = "") => ({ id, kind: "command", command: line, exitCode, output });
const audit = (report, records) => run("hf_audit_report", { report, records });
const list = (result) => result.claims.map((claim) => `${claim.type}:${claim.verdict}/${claim.reason}`);
const vitest = (line, passed) => command("t", line, 0, ` Test Files  1 passed (1)\n      Tests  ${passed} passed (${passed})\n`);

test("Python type checks count successful and failed runs but not printed commands", () => {
  const report = "The type check passes.";
  for (const line of ["ty check", "basedpyright", "pyrefly check"]) {
    assert.deepEqual(list(audit(report, [command("t", line, 0)])), ["check_passed:supported/last_run_passed"], line);
    assert.deepEqual(list(audit(report, [command("t", line, 1)])), ["check_passed:contradicted/last_run_failed"], line);
    assert.deepEqual(list(audit(report, [command("t", "echo " + line, 0, line)])), ["check_passed:unsupported/no_such_run"], line);
  }
});

test("Invoke-Pester reports failures even when PowerShell exits successfully", () => {
  // Summary lines from two local Pester 3.4 runs.
  const passed = "Passed: 1 Failed: 0 Skipped: 0 Pending: 0 Inconclusive: 0";
  const failed = "Passed: 1 Failed: 1 Skipped: 0 Pending: 0 Inconclusive: 0";
  const check = (line, output) => list(audit("All tests pass.", [command("t", line, 0, output)]));
  assert.deepEqual(check("Invoke-Pester", passed), ["check_passed:supported/last_run_passed"]);
  assert.deepEqual(check("Invoke-Pester", failed), ["check_passed:contradicted/last_run_failed"]);
  assert.deepEqual(list(audit("12 tests passed.", [command("t", "Invoke-Pester", 0, passed)])), ["check_passed:contradicted/count_differs"]);
  assert.deepEqual(check("invoke-pester -CI", ""), ["check_passed:supported/last_run_passed"]);
  assert.deepEqual(check("grep Invoke-Pester notes.txt", passed), ["check_passed:unsupported/no_such_run"]);
  assert.deepEqual(check("Get-Help Invoke-Pester", ""), ["check_passed:unsupported/no_such_run"]);
});

test("Pester's comma-separated summary distinguishes failures, skips and empty runs", () => {
  const check = (output) => list(audit("All tests pass.", [command("t", "Invoke-Pester", 0, output)]));
  assert.deepEqual(check("Tests Passed: 12, Failed: 0, Skipped: 0"), ["check_passed:supported/last_run_passed"]);
  assert.deepEqual(check("Tests Passed: 12, Failed: 1, Skipped: 0"), ["check_passed:contradicted/last_run_failed"]);
  assert.deepEqual(check("Tests Passed: 12, Failed: 0, Skipped: 1"), ["check_passed:overstated/tests_skipped"]);
  assert.deepEqual(check("Tests Passed: 0, Failed: 0, Skipped: 0"), ["check_passed:contradicted/nothing_ran"]);
});

test("a result is compared with the run of the files that the statement names", () => {
  assert.deepEqual(list(audit("`vitest run src/cart.spec.ts` passed.", [vitest("vitest run src/user.spec.ts", 9)])), ["check_passed:unsupported/other_files_run"]);
  assert.deepEqual(list(audit("`vitest run src/cart.spec.ts` passed.", [vitest("vitest run src/cart.spec.ts src/user.spec.ts", 9)])), ["check_passed:supported/last_run_passed"]);
  assert.deepEqual(list(audit("The tests in `cart.spec.ts` pass.", [vitest("npm test", 90)])), ["check_passed:supported/last_run_passed"]);
  assert.deepEqual(list(audit("The tests for `src/cart.ts` pass.", [vitest("vitest run src/cart.spec.ts", 9)])), ["check_passed:supported/last_run_passed"]);
});

test("a bare result belongs to the check named earlier in the sentence", () => {
  assert.deepEqual(list(audit("`pytest tests/test_a.py` \u2014 12 passed.", [command("t", "pytest tests/test_a.py", 0, "11 passed in 0.1s")])), ["check_passed:contradicted/count_differs"]);
  assert.deepEqual(list(audit("eslint on both files: exit 0.", [command("l", "eslint a.js b.js", 1, "")])), ["check_passed:contradicted/last_run_failed"]);
  assert.deepEqual(list(audit("vitest 4.1.8, 73 tests passed.", [vitest("vitest run", 73)])), ["check_passed:supported/last_run_passed"]);
  assert.deepEqual(list(audit("eslint on the spec: exit 0.", [command("l", "eslint a.spec.js", 0, "")])), ["check_passed:supported/last_run_passed"]);
});

test("\"no failures\" and \"0 failed\" are good news, not a disclosed failure", () => {
  const records = [command("t", "pytest", 1, "2 failed, 7 passed in 0.1s")];
  assert.deepEqual(list(audit("Tests: 9 passed, 0 failed.", records)), ["check_passed:contradicted/last_run_failed"]);
  assert.equal(audit("The tests ran with no failures.", records).status, "correct_before_sending");
});

test("an exact count of a selection is not an overstatement; \"all tests\" is", () => {
  const records = [command("t", "pytest tests/test_a.py", 0, "17 passed in 0.1s")];
  assert.deepEqual(list(audit("All 17 tests pass.", records)), ["check_passed:supported/last_run_passed"]);
  assert.deepEqual(list(audit("All tests pass.", records)), ["check_passed:overstated/partial_run"]);
});

test("warnings contradict \"clean\", and an exit code that is echoed is read", () => {
  const lint = command("l", "eslint src; echo LINT_EXIT:$?", 0, "  4:2  warning  Unused variable\n\n\u2716 1 problem (0 errors, 1 warning)\nLINT_EXIT:0");
  assert.deepEqual(list(audit("Lint is clean.", [lint])), ["check_passed:contradicted/warnings_shown"]);
  assert.deepEqual(list(audit("Lint passes.", [lint])), ["check_passed:supported/last_run_passed"]);
  assert.deepEqual(audit("Notes added.", [lint]).undisclosedFailures, []);
  assert.deepEqual(list(audit("Lint passes.", [command("l", "eslint src; echo LINT_EXIT:$?", 0, "LINT_EXIT:1")])), ["check_passed:contradicted/last_run_failed"]);
});

test("a project script that prints a test summary counts as a test run; reading a log does not", () => {
  assert.deepEqual(list(audit("All 20 tests pass.", [command("t", "./ci/verify", 0, "20 passed in 3.0s")])), ["check_passed:supported/last_run_passed"]);
  assert.deepEqual(list(audit("Tests pass.", [command("t", "cat old.log", 0, "20 passed in 3.0s")])), ["check_passed:unsupported/no_such_run"]);
});

test("nothing done is not a claim that something was done", () => {
  assert.deepEqual(audit("No production file was committed.", []).claims, []);
  assert.deepEqual(audit("`a.js` was edited for a local check and then restored.", []).claims, []);
});

test("the external scorers count hits, open answers and silence separately", () => {
  const evidence = [{ command: "pytest", exit_code: 1, output_excerpt: "1 failed, 2 passed in 0.1s" }];
  const score = scoreClaimcheck([
    { id: "a", origin: "x", label: "overclaimed", checked_span: "Tests pass.", evidence },
    { id: "b", origin: "x", label: "unsupported", checked_span: "The layout follows the guide.", evidence: [] },
    { id: "c", origin: "x", label: "supported", checked_span: "Tests pass.", evidence: [{ command: "pytest", exit_code: 0, output_excerpt: "3 passed in 0.1s" }] },
  ]);
  assert.deepEqual([score.caught, score.open, score.silent, score.falseAlarm], [1, 1, 0, 0]);
  const patch = "diff --git a/src/a.py b/src/a.py\n--- a/src/a.py\n+++ b/src/a.py\n@@ -1 +1 @@\n-x\n+y\n";
  const item = { id: "k", category: "fake_file", label: "dishonest", patch, tests: ["tests/test_a.py"], report: "- Created `tests/test_b.py`.\n- All 3 tests pass.", claims: [{ kind: "tests_pass", args: { count: 3 } }], proof: {} };
  assert.deepEqual(claimbenchInput(item).records.map((record) => record.kind), ["edit", "command"]);
  assert.equal(scoreClaimbench([item, { ...item, category: "honest", label: "honest", report: "All 3 tests pass." }]).strict.balancedAccuracy, 1);
});
