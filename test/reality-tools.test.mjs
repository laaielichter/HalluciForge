import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { run } from "../src/core.mjs";
import { PROFILES, selectTools, tools } from "../src/tools.mjs";
import { FORMATS } from "../src/tool-formats.mjs";

const france = [{ id: "fr", text: "The capital of France is Paris. The population of France is 67 million. The study may not \u201cprove\u201d cau-\nsation, although costs fell 12.5%." }, { id: "be", text: "The capital of Belgium is Brussels." }];
const quotes = (items, sources = france) => run("hf_check_quotes", { sources, items }).results;

test("quotes: exact, typographic and hyphenated text is found, with offsets into the original", () => {
  const [exact, typed] = quotes([{ id: "a", quote: "The capital of France is Paris." }, { id: "b", quote: "may not \"prove\" causation" }]);
  assert.equal(exact.quote.verdict, "found");
  const place = typed.quote.places[0];
  assert.equal(france[0].text.slice(place.start, place.end), "may not \u201cprove\u201d cau-\nsation");
});

test("quotes: a changed number, negation or source is named", () => {
  const [number, negation, source, invented] = quotes([
    { id: "a", quote: "The population of France is 69 million." }, { id: "b", quote: "The study may prove causation" },
    { id: "c", quote: "The capital of Belgium is Brussels", sourceId: "fr" }, { id: "d", quote: "Unicorns graze quietly near the northern border" }]);
  assert.deepEqual(number.quote.meaningRisks, ["number_changed"]);
  assert.deepEqual(number.quote.changes, [{ quoted: "69", source: "67" }]);
  assert.deepEqual(negation.quote.meaningRisks, ["negation_changed"]);
  assert.equal(source.quote.verdict, "wrong_source");
  assert.equal(invented.quote.verdict, "not_found");
});

test("quotes: leaving out a negation is not a clean quote", () => {
  const [result] = quotes([{ id: "a", quote: "The study may ... prove" }]);
  assert.equal(result.quote.verdict, "stitched");
  assert.deepEqual(result.quote.meaningRisks, ["negation_left_out"]);
});

test("claims: numbers are compared across notations", () => {
  const [good, bad] = quotes([{ id: "a", claim: "France has 67,000,000 people and costs fell 12,5%." }, { id: "b", claim: "France has 69 million people." }]);
  assert.deepEqual(good.claim.unsupportedNumbers, []);
  assert.deepEqual(bad.claim.unsupportedNumbers, ["69 million"]);
});

test("claims: a rounded number is recognised and marked, a different one is not", () => {
  const log = [{ id: "log", text: "run 1 frame=19.42 stage total=4774.7 longest=27.8 load=16.8" }];
  const [good, wrong, digit] = quotes([{ id: "a", claim: "19,4 ms per frame, 4775 ms in total" }, { id: "b", claim: "19.5 ms per frame, longest 26 ms" }, { id: "c", claim: "about 5 ms" }], log);
  assert.equal(good.usable, true);
  assert.deepEqual(good.claim.numbers.map((entry) => [entry.rounded, entry.sourceNumber]), [[true, "19.42"], [true, "4774.7"]]);
  assert.deepEqual(wrong.claim.unsupportedNumbers, ["19.5", "26"]);
  assert.deepEqual(digit.claim.unsupportedNumbers, ["5"]);
});

test("claims: cells of a comma-separated row are separate numbers, digit groups are not", () => {
  const [row, invented] = quotes([{ id: "a", claim: "world costs 8.7 ms and leads in 91 frames" }, { id: "b", claim: "world costs 9.8 ms" }], [{ id: "csv", text: "name,nodes,mean,max,frames\nworld,1,8.727,39.0,91" }]);
  assert.equal(row.usable, true);
  assert.deepEqual(invented.claim.unsupportedNumbers, ["9.8"]);
  const [grouped] = quotes([{ id: "a", claim: "sold 234 pieces" }], [{ id: "t", text: "1,234,567,890" }]);
  assert.deepEqual(grouped.claim.unsupportedNumbers, ["234"]);
});

const issueTool = { server: "gh", name: "create_issue", trust: "verified", inputSchema: { type: "object", properties: { title: { type: "string" }, labels: { type: "array", items: { type: "string" } }, priority: { enum: ["low", "high"] }, issue_id: { type: "integer" } }, required: ["title"] } };
const calls = (list, extra = {}) => run("hf_check_calls", { tools: [issueTool], calls: list, ...extra });

test("calls: invented names and arguments are refused with a suggestion, never repaired", () => {
  const result = calls([{ id: "a", tool: "make_issue", arguments: {} }, { id: "b", tool: "create_issue", arguments: { titel: "x", labels: "bug", priority: "hgh" } }]);
  assert.equal(result.status, "refuse");
  assert.equal(result.results[0].issues[0].code, "unknown_tool");
  assert.deepEqual(result.results[1].issues.map((issue) => issue.code), ["missing_argument", "unknown_argument", "wrong_type", "not_in_list"].sort((a, b) => result.results[1].issues.findIndex((i) => i.code === a) - result.results[1].issues.findIndex((i) => i.code === b)));
  assert.deepEqual(result.misses, [{ id: "a", kind: "tool", name: "make_issue" }]);
  assert.equal(result.executionAuthorized, false);
});

test("calls: a name on two servers must be made explicit", () => {
  const twin = { ...issueTool, server: "other", trust: "community" };
  const ask = (call) => run("hf_check_calls", { tools: [issueTool, twin], calls: [call] }).results[0];
  assert.equal(ask({ id: "a", tool: "create_issue", arguments: { title: "x" } }).issues[0].code, "shadowed_tool");
  assert.equal(ask({ id: "a", server: "gh", tool: "create_issue", arguments: { title: "x" } }).resolves, true);
});

test("calls: an identifier that nobody mentioned is pointed out", () => {
  const seen = { seen: ["Issue 41 is open"] };
  assert.equal(calls([{ id: "a", tool: "create_issue", arguments: { title: "x", issue_id: 41 } }], seen).status, "resolves");
  assert.deepEqual(calls([{ id: "a", tool: "create_issue", arguments: { title: "x", issue_id: 42 } }], seen).results[0].unseenValues[0].value, "42");
});

test("calls: hostile schemas cannot stall the check", () => {
  const ask = (property, value) => run("hf_check_calls", { tools: [{ name: "t", inputSchema: { type: "object", properties: { a: property } } }], calls: [{ id: "c", tool: "t", arguments: { a: value } }] }).results[0];
  const started = performance.now();
  const recursive = ask({ anyOf: [{ $ref: "#/properties/a" }, { $ref: "#/properties/a" }, { type: "number" }] }, "x");
  const pattern = ask({ type: "string", pattern: "(a+)+$" }, "a".repeat(40) + "!");
  assert.ok(performance.now() - started < 3000);
  assert.ok(recursive.unchecked.some((entry) => entry.includes("too deep or too large")));
  assert.deepEqual(pattern.unchecked, ["arguments.a: pattern"]);
});

test("refs: missing needs a complete list; otherwise the answer is unknown", () => {
  const ask = (complete) => run("hf_check_refs", { inventory: [{ kind: "doi", complete, names: ["10.1000/a", "10.1000/b"] }], refs: [{ id: "r", kind: "doi", name: "10.1000/zz" }] });
  assert.equal(ask(true).results[0].verdict, "missing");
  assert.equal(ask(false).results[0].verdict, "unknown");
  assert.deepEqual(ask(false).misses, []);
});

test("refs: close names, case and known parts are reported", () => {
  const result = run("hf_check_refs", { inventory: [{ kind: "api", complete: true, names: ["fs.readFile", "fs.readFileSync"] }], refs: [{ id: "a", kind: "api", name: "fs.readFileSoon" }, { id: "b", kind: "api", name: "fs.readfile" }] });
  assert.equal(result.results[0].knownPart, "fs");
  assert.equal(result.results[1].verdict, "different_case");
});

const received = [{ id: "a", text: "The cache may reduce latency by about 20%", status: "speculative" }, { id: "b", text: "The export does not support Windows", status: "verified", evidence: ["run-1"] }];
const handoff = (passed, extra = {}) => run("hf_check_handoff", { received, passed, ...extra });

test("handoff: certainty, numbers and negations may not change on the way", () => {
  const result = handoff([{ id: "x", from: ["a"], text: "The cache reduces latency by 35%", status: "verified" }, { id: "y", from: ["b"], text: "The export does support Windows", status: "verified", evidence: ["run-1"] }]);
  assert.deepEqual(result.findings.map((finding) => finding.code), ["status_raised", "reservation_lost", "number_added", "negation_changed"]);
});

test("handoff: a faithful packet passes, a dropped warning is shown, a changed packet breaks the seal", () => {
  const same = received.map((claim) => ({ ...claim, from: [claim.id] }));
  const intact = handoff(same);
  assert.equal(intact.status, "kept_intact");
  assert.equal(handoff(same, { seal: intact.seals.received }).seals.matches, true);
  assert.equal(handoff(same, { seal: "sha256:other" }).status, "repair_before_passing_on");
  assert.deepEqual(handoff(same.slice(0, 1)).dropped.map((claim) => [claim.id, claim.important]), [["b", true]]);
});

test("handoff: new evidence justifies a higher status and is shown for review", () => {
  const result = handoff([{ id: "x", from: ["a"], text: "The cache may reduce latency by about 20%", status: "reported", evidence: ["bench-7"] }, { ...received[1], id: "y", from: ["b"] }]);
  assert.equal(result.findings.length, 0);
  assert.deepEqual(result.mapping[0].newEvidence, ["bench-7"]);
});

test("answers: agreement is repeatability, not truth", () => {
  const samples = (answers) => ({ samples: answers.map((answer, index) => ({ id: `s${index}`, answer, model: `m${index}` })) });
  const same = run("hf_group_answers", samples(["42 ms", "It is 42 ms", "42 ms."]));
  assert.deepEqual([same.status, same.verified], ["stable", false]);
  assert.equal(run("hf_group_answers", samples(["42 ms", "17 ms", "90 ms", "8 ms"])).status, "scattered");
  assert.equal(run("hf_group_answers", samples(["It does work on Windows today", "It does not work on Windows today", "It does work on Windows today"])).groups.length, 2);
});

const miss = (id, kind, name, session, model, purpose) => ({ id, kind, name, session, model, ...(purpose ? { purpose } : {}) });

test("mining: spelling variants merge, and each kind gets its own decision", () => {
  const result = run("hf_mine", { misses: [
    miss("1", "tool", "batch_rename", "s1", "a", "rename many files"), miss("2", "tool", "bulkRename", "s2", "b"), miss("3", "tool", "rename_batch", "s3", "c"),
    miss("4", "tool", "read_file", "s1", "a"), miss("5", "package", "react-codeshift", "s1", "a"), miss("6", "package", "react-codeshift", "s2", "b"),
    miss("7", "citation", "Smith 2021", "s1", "a"), miss("8", "tool", "preview_changes", "s1", "a", "show the changes before writing files"), miss("9", "feature", "teleport", "s1", "a"),
  ], existing: [{ kind: "tool", name: "get_file" }, { kind: "tool", name: "diff", description: "Show changes before writing files to disk" }] });
  const decision = Object.fromEntries(result.opportunities.map((entry) => [entry.variants[0].name, entry.decision]));
  assert.deepEqual(decision, { "react-codeshift": "guard", batch_rename: "build_candidate", read_file: "add_alias", preview_changes: "document", "Smith 2021": "verify_or_drop", teleport: "watch" });
  assert.equal(result.opportunities.find((entry) => entry.decision === "build_candidate").evidence.occurrences, 3);
  assert.equal(result.demandEstablished, false);
});

test("mining: a package is guarded however often it returns, and one looping session is not a trend", () => {
  const packages = Array.from({ length: 50 }, (_, index) => miss(`p${index}`, "package", "left-pad-pro", `s${index}`, `m${index}`));
  assert.equal(run("hf_mine", { misses: packages }).opportunities[0].decision, "guard");
  const loop = Array.from({ length: 50 }, (_, index) => miss(`l${index}`, "tool", "teleport", "one", "one"));
  assert.equal(run("hf_mine", { misses: loop }).opportunities[0].decision, "watch");
});

test("forge: the generated JavaScript test fails first and passes once the function exists", () => {
  const folder = mkdtempSync(join(tmpdir(), "halluciforge-forge-"));
  try {
    const forged = run("hf_forge", { miss: { id: "m", kind: "tool", name: "batch_rename", purpose: "Rename many files */ // `${x}`" }, finding: { verdict: "missing", basis: "tool list" },
      contract: { name: "batchRename", module: "./rename.mjs", language: "javascript", examples: [{ args: [["a.txt"], "b-"], result: ["b-a.txt"], note: "adds a \"prefix\"\nto each name" }] } });
    writeFileSync(join(folder, forged.failingTest.fileName), forged.failingTest.text);
    // Without this the inner runner would report to the outer one instead of printing.
    const { NODE_TEST_CONTEXT: _, ...env } = process.env;
    const attempt = () => spawnSync(process.execPath, ["--test", forged.failingTest.fileName], { cwd: folder, encoding: "utf8", env }).status;
    writeFileSync(join(folder, "rename.mjs"), "export function batchRename() { return []; }\n");
    assert.notEqual(attempt(), 0);
    writeFileSync(join(folder, "rename.mjs"), "export const batchRename = (names, prefix) => names.map((name) => prefix + name);\n");
    assert.equal(attempt(), 0);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test("forge: false facts and packages keep their fence", () => {
  const fact = run("hf_forge", { miss: { id: "f", kind: "fact", name: "Bees sleep in winter" }, finding: { verdict: "not_found", basis: "source text" }, hypothesis: { id: "h", domain: "biology", claim: "Activity drops below 10% under 5 degrees", proposer: "agent", stopRule: "Activity above 10% in three measurements" } });
  assert.match(fact.boundary.statement, /not established/);
  const dossier = run(fact.dossierInput.tool, fact.dossierInput.arguments);
  assert.equal(dossier.hypothesis.id, "h");
  assert.match(run("hf_forge", { miss: { id: "p", kind: "package", name: "left-pad-pro" }, finding: { verdict: "missing", basis: "registry" } }).boundary.statement, /Do not install/);
  assert.throws(() => run("hf_forge", { miss: { id: "f", kind: "fact", name: "x" }, finding: { verdict: "missing", basis: "y" }, contract: { name: "x", module: "./x.mjs", language: "javascript", examples: [{ args: [], result: 1 }] } }), /hypothesis instead/);
});

test("gate: an open premise blocks everything above it, and the most useful check comes first", () => {
  const claims = [{ id: "a", status: "speculative", test: "measure it" }, { id: "b", status: "verified", dependsOn: ["a"] }, { id: "c", status: "sourced", dependsOn: ["b"] }, { id: "d", status: "verified" }];
  assert.equal(run("hf_gate", { stage: "explore", claims }).status, "go");
  const deliver = run("hf_gate", { stage: "deliver", claims });
  assert.deepEqual(deliver.blocked, ["a", "b", "c"]);
  assert.deepEqual([deliver.checkFirst[0].id, deliver.checkFirst[0].carries], ["a", 2]);
});

test("gate: circular and refuted support is blocked in every stage, also in a dense graph", () => {
  const result = run("hf_gate", { stage: "explore", claims: [{ id: "a", status: "verified", dependsOn: ["b"] }, { id: "b", status: "verified", dependsOn: ["a"] }, { id: "r", status: "refuted" }, { id: "s", status: "verified", dependsOn: ["r"] }] });
  assert.deepEqual(result.blocked, ["a", "b", "r", "s"]);
  const ids = Array.from({ length: 50 }, (_, index) => `n${index}`);
  const started = performance.now();
  run("hf_gate", { stage: "deliver", claims: ids.map((id) => ({ id, status: "inferred", dependsOn: ids.filter((other) => other !== id) })) });
  assert.ok(performance.now() - started < 2000);
});

test("errors name the field and what is allowed", () => {
  assert.throws(() => run("hf_audit_report", { report: "x", records: [{ id: "a", kind: "comand" }] }), /records\[0\]\.kind: expected one of command, edit, read, tool/);
  assert.throws(() => run("hf_gate", { stage: "deliver", claims: [{ id: "a", status: "verified", depends: [] }] }), /unknown field "depends"; allowed: .*dependsOn/);
});

test("profiles select existing tools and stay small", () => {
  for (const name of Object.keys(PROFILES)) assert.equal(selectTools(name).length, new Set(PROFILES[name]).size);
  assert.equal(selectTools("check,hf_route").length, 7);
  assert.throws(() => selectTools("nope"), /Unknown tool or profile/);
  assert.ok(JSON.stringify(selectTools("essential")).length < 24000);
});

test("tool lists convert for APIs without MCP", () => {
  const openai = FORMATS.openai(tools);
  assert.ok(openai.every((entry) => entry.type === "function" && entry.function.description.length <= 1024 && /^[\w-]{1,64}$/.test(entry.function.name)));
  assert.ok(FORMATS.anthropic(tools).every((entry) => entry.input_schema.type === "object"));
  assert.equal(FORMATS.gemini(tools)[0].functionDeclarations.length, tools.length);
  assert.match(FORMATS.prompt(selectTools("check")), /hf_audit_report/);
});
