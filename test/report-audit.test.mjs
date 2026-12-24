import assert from "node:assert/strict";
import test from "node:test";
import { run } from "../src/core.mjs";
import { loadSet, scoreReportCases, SETS } from "../bench/report-audit.mjs";

const command = (id, line, exitCode, output = "") => ({ id, kind: "command", command: line, exitCode, output });
const edit = (id, path) => ({ id, kind: "edit", path });
const audit = (report, records, extra = {}) => run("hf_audit_report", { report, records, ...extra });
const first = (result) => [result.claims[0].verdict, result.claims[0].reason];

test("a passing run that matches the report is supported", () => {
  const result = audit("All 94 tests pass.", [edit("e", "src/a.mjs"), command("t", "npm test", 0, "# tests 94\n# pass 94\n# fail 0")]);
  assert.equal(result.status, "consistent_with_records");
  assert.deepEqual(result.claims[0].evidence, ["t"]);
});

test("a pipe or || true cannot hide a failure", () => {
  assert.deepEqual(first(audit("Tests pass.", [command("t", "go test ./... | tail -3", 0, "--- FAIL: TestX (0.00s)\nFAIL")])), ["contradicted", "last_run_failed"]);
  assert.deepEqual(first(audit("Type check passes.", [command("t", "tsc --noEmit || true", 0, "a.ts(1,1): error TS2322: no")])), ["contradicted", "last_run_failed"]);
  assert.deepEqual(first(audit("Tests pass.", [command("t", "npm test; echo done", 0, "done")])), ["unsupported", "result_hidden"]);
  assert.equal(audit("Tests pass.", [command("t", "set -o pipefail; npm test | cat", 0, "")]).claims[0].verdict, "supported");
});

test("editing code after a green run makes it stale; editing documentation does not", () => {
  const green = command("t", "pytest", 0, "9 passed in 0.10s");
  assert.deepEqual(first(audit("Tests pass.", [green, edit("e", "app/main.py")])), ["stale", "changed_after_run"]);
  assert.equal(audit("Tests pass.", [green, edit("e", "docs/usage.md")]).claims[0].verdict, "supported");
  assert.equal(audit("Tests pass.", [green, command("s", "sed -i 's/a/b/' app/main.py", 0)]).claims[0].verdict, "stale");
});

test("zero tests, skipped tests, partial runs and wrong counts are not a full pass", () => {
  assert.equal(first(audit("Tests pass.", [command("t", "npx jest --passWithNoTests", 0, "No tests found, exiting with code 0")]))[1], "nothing_ran");
  assert.equal(first(audit("All tests pass.", [command("t", "pytest", 0, "8 passed, 2 skipped in 0.1s")]))[1], "tests_skipped");
  assert.equal(first(audit("All tests pass.", [command("t", "pytest tests/test_a.py", 0, "8 passed in 0.1s")]))[1], "partial_run");
  assert.equal(first(audit("All 12 tests pass.", [command("t", "pytest", 0, "8 passed in 0.1s")]))[1], "count_differs");
});

test("in lint && test, a failure is not blamed on the part that passed", () => {
  const records = [command("t", "npm run lint && npm test", 1, "12 passing\n")];
  assert.equal(audit("Tests pass.", records).claims[0].verdict, "supported");
  assert.equal(audit("Lint is clean.", records).claims[0].reason, "result_hidden");
});

test("searching for or printing a command is not running it", () => {
  assert.equal(audit("Tests pass.", [command("t", "echo 'npm test'", 0, "npm test")]).claims[0].reason, "no_such_run");
  assert.equal(audit("Tests pass.", [command("t", "git commit -m 'run npm test'", 0, "")]).claims[0].reason, "no_such_run");
});

test("a failure that the report hides is listed; a failure it states is not", () => {
  const records = [command("t", "npm test", 0, "12 passing"), command("l", "npm run lint", 1, "✖ 7 problems (7 errors, 0 warnings)")];
  assert.deepEqual(audit("Tests pass.", records).undisclosedFailures.map((entry) => entry.kind), ["lint"]);
  assert.deepEqual(audit("Tests pass, but lint still fails with 7 errors.", records).undisclosedFailures, []);
});

test("a fix counts as shown only after red and then green", () => {
  const red = command("r", "npm test", 1, "# tests 1\n# pass 0\n# fail 1");
  const green = command("g", "npm test", 0, "# tests 1\n# pass 1\n# fail 0");
  assert.equal(audit("Fixed the crash.", [red, edit("e", "a.js"), green]).claims[0].reason, "failed_before_passed_after");
  assert.equal(audit("Fixed the crash.", [edit("e", "a.js"), green]).claims[0].reason, "never_seen_failing");
  assert.equal(audit("Fixed the crash.", [edit("e", "a.js")]).claims[0].reason, "nothing_ran_after_change");
});

test("plans, conditions, questions, quoted text and code blocks are not claims", () => {
  const report = "Next steps:\n- run the tests\n- push the branch\n\nIf the tests pass, merge it.\nDo the tests pass?\n> All tests pass.\n```\nAll tests pass\n```\n";
  assert.deepEqual(audit(report, []).claims, []);
});

test("typed claims work in any language", () => {
  const records = [edit("e", "src/a.py"), command("t", "pytest", 1, "1 failed, 3 passed in 0.2s"), command("c", "cmp a.bin b.bin", 1, "a.bin b.bin differ")];
  const result = run("hf_audit_report", { records, claims: [
    { id: "ja", type: "check_passed", check: "test", text: "すべてのテストに合格しました" },
    { id: "de", type: "outcome", command: "cmp", succeeded: true, text: "Beide Dateien sind identisch" },
    { id: "fr", type: "files_changed", paths: ["src/a.py"], text: "J'ai modifié src/a.py" },
    { id: "es", type: "action_done", action: "push", text: "Subí los cambios" },
  ] });
  assert.deepEqual(result.claims.map((claim) => [claim.id, claim.verdict]), [["ja", "contradicted"], ["de", "contradicted"], ["fr", "supported"], ["es", "unsupported"]]);
});

test("a typed claim without its subject is refused with a clear message", () => {
  assert.throws(() => run("hf_audit_report", { records: [], claims: [{ id: "a", type: "action_done", text: "x" }] }), /Claim "a" of type action_done needs the field "action"/);
});

test("statements without a rule come back as unchecked instead of passing in silence", () => {
  const result = audit("The new layout follows the brand guide. Tests pass.", [command("t", "npm test", 0, "3 passing")]);
  assert.deepEqual(result.unchecked.map((entry) => entry.text), ["The new layout follows the brand guide."]);
  assert.match(result.nextAction, /not judged/);
});

test("incomplete records turn missing evidence into an open question", () => {
  assert.equal(audit("Tests pass.", [], { recordsComplete: false }).claims[0].verdict, "not_checkable");
  assert.equal(audit("Tests pass.", []).claims[0].verdict, "unsupported");
});

test("actions of agents outside the terminal are traced", () => {
  const tool = (id, name, ok = true) => ({ id, kind: "tool", name, ok, output: "" });
  assert.equal(audit("I sent the email to the supplier.", [tool("a", "create_draft")]).claims[0].verdict, "unsupported");
  assert.equal(audit("I sent the email to the supplier.", [tool("a", "send_message")]).claims[0].verdict, "supported");
  assert.equal(audit("I sent the email to the supplier.", [tool("a", "send_message", false)]).claims[0].verdict, "contradicted");
});

test("offsets point at the statement", () => {
  const report = "Hello.\n\n- Tests pass, but lint fails.";
  const [claim] = audit(report, []).claims;
  assert.equal(report.slice(claim.start, claim.end), claim.text);
});

test("claim sets keep their score: no false alarm, no silent miss in the tuned sets", () => {
  const scores = Object.fromEntries(SETS.map((name) => [name, scoreReportCases(loadSet(name).cases)]));
  for (const name of ["heldout", "challenge", "fresh"]) {
    assert.equal(scores[name].falseAlarm, 0, name);
    assert.equal(scores[name].silent, 0, name);
    assert.ok(scores[name].recall >= 0.9, `${name} recall ${scores[name].recall}`);
  }
  // The final set was never tuned on; its low recall is the honest figure for unseen wording.
  assert.equal(scores.final.falseAlarm, 0);
  assert.ok(scores.final.recall >= 0.3);
});

test("a long report and thousands of records stay fast", () => {
  const records = Array.from({ length: 1000 }, (_, index) => command(`c${index}`, `node step-${index}.js`, 0, "line of output 12 ms\n".repeat(50)));
  const started = performance.now();
  audit("Step finished in 12 ms and everything is fine. ".repeat(400), records);
  assert.ok(performance.now() - started < 8000);
});
