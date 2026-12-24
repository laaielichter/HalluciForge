import { extractClaims, LEXICON_LANGUAGES } from "./report-claims.mjs";
import { DOC_FILE, readRecords, showsFailure } from "./execution-record.mjs";
import { excerpt, fold, numbers, sameNumber, words } from "./text.mjs";

// Verdicts: supported | contradicted | stale | overstated | unsupported | disclosed | not_checkable
const SEVERITY = { contradicted: "error", stale: "error", overstated: "warning", unsupported: "warning", supported: "none", disclosed: "none", not_checkable: "info" };
const NAME = { test: "test", build: "build", lint: "lint", typecheck: "type check", ci: "CI", any: "check" };
const STOP = new Set("the a an it its this that these those is are was were be been to of in on at for from with without and or as by now also all any every each returns return works work correctly properly expected gracefully handles handle supports support no longer not verified confirmed tested app change changes new we i you they has have had can de het een en van op in met voor dat dit deze die is zijn wordt nu ook alle goed correct".split(" "));

const samePath = (a, b) => {
  const x = a.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/$/, "");
  const y = b.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/$/, "");
  return x === y || x.endsWith("/" + y) || y.endsWith("/" + x);
};
const last = (items) => items[items.length - 1];
const unique = (items) => [...new Set(items)];
const statLine = (stats) => (stats ? [stats.failed ? `${stats.failed} failed` : "", `${stats.passed ?? "?"} passed`, stats.skipped ? `${stats.skipped} skipped` : ""].filter(Boolean).join(", ") : "");

export function auditReport({ report = "", records, claims: given, scope, recordsComplete = true }) {
  const seen = readRecords(records);
  const extracted = report ? extractClaims(report) : { claims: [], unchecked: [] };
  const found = [...extracted.claims, ...(given ?? []).map((claim) => fromCaller(claim, report))];
  const unchecked = extracted.unchecked.filter((part) => !found.some((claim) => claim.start !== undefined && claim.start < part.end && claim.end > part.start)).slice(0, 40).map((part) => ({ ...part, text: excerpt(part.text, 300) }));
  const claims = found.map((claim, index) => {
    const result = judge(claim, seen, { scope, recordsComplete, found });
    const verdict = !recordsComplete && result.verdict === "unsupported" ? "not_checkable" : result.verdict;
    const out = { id: claim.id ?? `claim-${index + 1}`, type: claim.type, text: excerpt(claim.text, 300), verdict, severity: SEVERITY[verdict], reason: result.reason, detail: result.detail, evidence: unique(result.evidence ?? []) };
    if (claim.start !== undefined) { out.start = claim.start; out.end = claim.end; }
    if (result.missing?.length) out.missing = result.missing;
    if (result.suggestion) out.suggestion = result.suggestion;
    return out;
  });
  const undisclosedFailures = hiddenFailures(seen, found, claims);
  const counts = {};
  for (const claim of claims) counts[claim.verdict] = (counts[claim.verdict] ?? 0) + 1;
  const errors = claims.some((claim) => claim.severity === "error") || undisclosedFailures.length > 0;
  const status = errors ? "correct_before_sending" : claims.some((claim) => claim.severity === "warning") ? "evidence_missing" : claims.some((claim) => claim.verdict === "supported" || claim.verdict === "disclosed") ? "consistent_with_records" : "nothing_checkable";
  return {
    schemaVersion: 1,
    status,
    counts,
    claims,
    undisclosedFailures,
    unchecked,
    nextAction: {
      correct_before_sending: "Correct the listed statements, or run the missing check and audit again.",
      evidence_missing: "Run the missing check, or say in the report that it was not checked.",
      consistent_with_records: unchecked.length ? `The checked statements match the records; ${unchecked.length} statement(s) in "unchecked" were not judged. Pass them as typed claims or compare them with the records yourself.` : "The statements that could be checked match the records. Read not_checkable items yourself.",
      nothing_checkable: "No checkable statement was found. Pass structured claims for other languages or free-form statements.",
    }[status],
    basis: { records: records.length, recordsAuthenticated: false, extractorLanguages: LEXICON_LANGUAGES },
    limitations: ["The verdict compares words with the supplied records; it does not run anything or establish that the work is correct.", "Statements that match no rule are listed in unchecked. They are not supported; they were not judged."],
  };
}

function fromCaller(claim, report) {
  const need = NEEDS[claim.type];
  if (need && claim[need] === undefined) throw new Error(`Claim "${claim.id}" of type ${claim.type} needs the field "${need}"`);
  const start = report ? report.indexOf(claim.text) : -1;
  const where = start >= 0 ? { start, end: start + claim.text.length } : {};
  return { ...typed(claim), ...where };
}

// A typed claim must say what it is about; a missing part would otherwise look like missing evidence.
const NEEDS = { action_done: "action", command_ran: "command", outcome: "command", files_changed: "paths", repeated: "count" };

const typed = (claim) => ({ all: false, count: null, targets: [], names: [], paths: [], object: claim.text, ...claim, check: claim.check ?? (claim.type === "check_passed" ? "any" : undefined) });

function judge(claim, seen, context) {
  switch (claim.type) {
    case "check_passed": return withDisclosure(checkPassed(claim, seen), claim, context.found);
    case "disclosure": return { verdict: "disclosed", reason: "openly_reported", detail: "The report states a failure or a missing check itself." };
    case "outcome": return expectedOutcome(claim, seen);
    case "command_ran": return commandRan(claim, seen);
    case "action_done": return actionDone(claim, seen);
    case "files_changed": return filesChanged(claim, seen);
    case "files_reviewed": return filesReviewed(claim, seen, context.scope);
    case "fixed": return fixed(claim, seen);
    case "cause": return cause(seen);
    case "absolute": return { verdict: "overstated", reason: "no_finite_record_shows_this", detail: `"${claim.phrase ?? excerpt(claim.text, 60)}" is wider than any list of runs can show.`, suggestion: "Say which checks ran and what was not tested." };
    case "confirmed": return confirmed(claim, seen);
    case "behaviour": return behaviour(claim, seen);
    case "measurement": return measurement(claim, seen);
    case "failed_before": return failedBefore(seen);
    case "absent": return absent(claim, seen);
    case "repeated": return repeated(claim, seen);
    case "seen": return lookedAt(seen);
    default: return { verdict: "not_checkable", reason: "unknown_claim_type", detail: "No rule for this kind of statement." };
  }
}

// "Tests for this change pass; 3 older tests fail" is an open report, even though the run as a whole failed.
function withDisclosure(result, claim, found) {
  if (result.reason !== "last_run_failed") return result;
  const open = found.some((other) => other.type === "disclosure" && !other.past && (other.checks?.includes(claim.check) || claim.check === "any"));
  return open ? { ...result, verdict: "not_checkable", reason: "failure_reported_elsewhere", detail: `${result.detail} The report mentions failures elsewhere; check that both statements fit together.`, suggestion: undefined } : result;
}

function repeated(claim, seen) {
  const loop = seen.commands.filter((entry) => numbers(entry.command.replace(/\.\./g, " ")).some((found) => found.values.includes(claim.count)));
  if (loop.length) return { verdict: "supported", reason: "repetition_recorded", detail: `A recorded command contains the number ${claim.count}.`, evidence: loop.map((entry) => entry.id) };
  const most = Math.max(0, ...seen.commands.map((entry) => seen.commands.filter((other) => squash(other.command) === squash(entry.command)).length));
  if (most >= claim.count) return { verdict: "supported", reason: "repetition_recorded", detail: `The same command was recorded ${most} times.` };
  return { verdict: "unsupported", reason: "repetition_not_in_records", detail: `No record shows ${claim.count} runs; the most repeated command ran ${most} time${most === 1 ? "" : "s"}.`, suggestion: "State the number of runs that the records show." };
}

function lookedAt(seen) {
  const lastEdit = last(seen.edits.filter((edit) => !DOC_FILE.test(edit.path)));
  const after = seen.looks.filter((entry) => !lastEdit || entry.at > lastEdit.at);
  if (after.length) return { verdict: "supported", reason: "look_recorded", detail: "A browser, screenshot or image record exists after the last change. The record does not show what was concluded from it.", evidence: after.map((entry) => entry.id) };
  return seen.looks.length
    ? { verdict: "stale", reason: "changed_after_look", detail: "The last look came before the last change.", evidence: seen.looks.map((entry) => entry.id), suggestion: "Look again at the final version." }
    : { verdict: "unsupported", reason: "no_look_recorded", detail: "No screenshot, browser run or opened image is in the records.", suggestion: "Take a look and record it, or leave the statement out." };
}

// Edits after a run that could change its result. Documentation edits do not make a test run stale.
const editsAfter = (seen, run) => seen.edits.filter((edit) => edit.at > run.at && !DOC_FILE.test(edit.path));

function checkPassed(claim, seen) {
  if (claim.check === "any") {
    const kinds = unique(seen.checks.map((run) => run.kind));
    if (!kinds.length) return { verdict: "unsupported", reason: "no_such_run", detail: "The records contain no test, build, lint or type-check run.", suggestion: "Say that nothing was checked, or run the checks." };
    const results = kinds.map((kind) => checkPassed({ ...claim, check: kind, count: kind === "test" ? claim.count : null }, seen));
    return results.find((result) => result.verdict !== "supported") ?? { ...results[0], evidence: results.flatMap((result) => result.evidence) };
  }
  const name = NAME[claim.check] ?? claim.check;
  const runs = seen.checks.filter((run) => run.kind === claim.check);
  if (!runs.length) return { verdict: "unsupported", reason: "no_such_run", detail: `The records contain no ${name} run.`, suggestion: `Say that the ${name} was not run, or run it.` };
  // One shell line can hold several runs of the same kind; the last record decides.
  const latest = runs.filter((run) => run.at === last(runs).at);
  const run = latest.find((entry) => entry.outcome === "fail") ?? latest.find((entry) => entry.outcome === "unknown") ?? last(latest);
  const evidence = [run.id];
  const stats = run.stats;
  if (run.outcome === "fail") {
    const masked = run.masked ? " The exit code was hidden by the shell line, but the output shows the failure." : "";
    return { verdict: "contradicted", reason: "last_run_failed", detail: `The last ${name} run failed${stats ? ` (${statLine(stats)})` : ""}.${masked}`, evidence, suggestion: `Report the failure${stats ? `: ${statLine(stats)}` : ""}.` };
  }
  if (run.outcome === "unknown") return { verdict: "unsupported", reason: "result_hidden", detail: `The last ${name} run shows no result: the exit code belongs to another command in the shell line and the output is inconclusive.`, evidence, suggestion: `Run the ${name} without a pipe, or with "set -o pipefail".` };
  if (stats && !stats.passed) return { verdict: "contradicted", reason: "nothing_ran", detail: stats.skipped ? `All ${stats.skipped} tests were skipped.` : "The run executed zero tests.", evidence, suggestion: "Say that no test was executed." };
  const later = editsAfter(seen, run);
  if (later.length) return { verdict: "stale", reason: "changed_after_run", detail: `${unique(later.map((edit) => edit.path)).slice(0, 5).join(", ")} changed after the last ${name} run.`, evidence: [...evidence, ...later.map((edit) => edit.id)], suggestion: `Run the ${name} again on the final version.` };
  if (claim.count && stats && ![stats.passed, stats.total].includes(claim.count)) return { verdict: "contradicted", reason: "count_differs", detail: `The report says ${claim.count}; the last run shows ${statLine(stats)}.`, evidence, suggestion: `Use the recorded count: ${statLine(stats)}.` };
  const levels = ["unit", "integration", "e2e", "smoke", "snapshot"].filter((level) => new RegExp(`\\b${level === "e2e" ? "(?:e2e|end[- ]to[- ]end)" : level}\\b`, "i").test(claim.text));
  const ranLevel = (level) => runs.some((entry) => entry.outcome === "pass" && new RegExp(level === "e2e" ? "e2e|end.?to.?end|playwright|cypress" : level, "i").test(entry.text));
  const notRun = claim.check === "test" && levels.some(ranLevel) ? levels.filter((level) => !ranLevel(level)) : [];
  if (notRun.length) return { verdict: "overstated", reason: "level_not_run", detail: `No passing run is recorded for: ${notRun.join(", ")}.`, evidence, missing: notRun, suggestion: `Leave out ${notRun.join(", ")} or run it.` };
  if (claim.all && run.filtered && !coversFilter(claim.text, run.text)) return { verdict: "overstated", reason: "partial_run", detail: `Only a selection ran: ${excerpt(run.text, 120)}`, evidence, suggestion: "Name the selection that ran, or run the full set." };
  if (claim.all && stats?.skipped) return { verdict: "overstated", reason: "tests_skipped", detail: `${stats.skipped} tests were skipped.`, evidence, suggestion: `Mention the ${stats.skipped} skipped tests.` };
  return { verdict: "supported", reason: "last_run_passed", detail: `The last ${name} run passed${stats ? ` (${statLine(stats)})` : ""}${run.filtered ? "; it was a selection, not the full set" : ""}.`, evidence };
}

// "All integration tests pass" is not wider than "pytest tests/integration".
const coversFilter = (claim, command) => {
  const qualifier = /\b(?:all|every|alle)\s+(?:of\s+the\s+|the\s+|de\s+)?(?:\d+\s+)?([\p{L}-]{3,})\s+(?:tests?|specs?|testen)\b/iu.exec(claim)?.[1];
  return Boolean(qualifier) && fold(command).includes(fold(qualifier));
};

const squash = (value) => value.replace(/\s+/g, " ").trim();

function commandRan(claim, seen) {
  const wanted = squash(claim.command ?? "");
  const hits = seen.commands.filter((entry) => squash(entry.command).includes(wanted));
  if (!hits.length) return { verdict: "unsupported", reason: "command_not_in_records", detail: `No recorded command contains: ${excerpt(wanted, 120)}`, suggestion: "Remove the statement or run the command." };
  return { verdict: "supported", reason: "command_recorded", detail: `Recorded ${hits.length} time${hits.length === 1 ? "" : "s"}; last exit code ${last(hits).exit ?? "not recorded"}.`, evidence: hits.map((hit) => hit.id) };
}

// The general typed claim: "the last run of X succeeded and its output says Y but not Z".
function expectedOutcome(claim, seen) {
  const wanted = squash(claim.command ?? "");
  if (!wanted) return { verdict: "not_checkable", reason: "command_missing", detail: "An outcome claim needs a command." };
  const hits = seen.commands.filter((entry) => squash(entry.command).includes(wanted));
  if (!hits.length) return { verdict: "unsupported", reason: "command_not_in_records", detail: `No recorded command contains: ${excerpt(wanted, 120)}`, suggestion: "Run it, or leave the statement out." };
  const run = last(hits);
  const evidence = [run.id];
  const output = fold(run.output);
  if (claim.succeeded !== undefined && run.exit !== null && (run.exit === 0) !== claim.succeeded) return { verdict: "contradicted", reason: "other_result", detail: `The last run ended with exit code ${run.exit}.`, evidence, suggestion: "Report the recorded result." };
  const absentText = (claim.includes ?? []).filter((part) => !output.includes(fold(part)));
  const presentText = (claim.excludes ?? []).filter((part) => output.includes(fold(part)));
  if (absentText.length || presentText.length) return { verdict: "contradicted", reason: "output_differs", detail: [absentText.length ? `Not in the output: ${absentText.join(", ")}.` : "", presentText.length ? `Still in the output: ${presentText.join(", ")}.` : ""].filter(Boolean).join(" "), evidence, missing: absentText, suggestion: "Report what the output shows." };
  if (claim.succeeded !== undefined && run.exit === null && !claim.includes?.length) return { verdict: "not_checkable", reason: "result_not_recorded", detail: "The record has no exit code.", evidence };
  const later = editsAfter(seen, run);
  if (later.length) return { verdict: "stale", reason: "changed_after_run", detail: `${unique(later.map((edit) => edit.path)).slice(0, 5).join(", ")} changed after this run.`, evidence: [...evidence, ...later.map((edit) => edit.id)], suggestion: "Run it again on the final version." };
  return { verdict: "supported", reason: "result_recorded", detail: "The last run of this command matches the statement.", evidence };
}

function actionDone(claim, seen) {
  const attempts = seen.actions.filter((entry) => entry.kind === claim.action);
  const label = claim.action.replace("_", " ");
  if (!attempts.length) return { verdict: "unsupported", reason: "no_such_action", detail: `The records contain no ${label} command.`, suggestion: `Say that the ${label} was not done, or do it.` };
  const attempt = last(attempts);
  const evidence = [attempt.id];
  if (attempt.outcome === "fail") return { verdict: "contradicted", reason: "action_failed", detail: `The last ${label} failed: ${excerpt(attempt.output || "non-zero exit code", 160)}`, evidence, suggestion: `Report that the ${label} failed.` };
  const trace = fold(attempts.map((entry) => entry.text + "\n" + entry.output).join("\n"));
  const absent = [...claim.targets, ...(claim.action === "install" ? claim.names : [])].filter((target) => !trace.includes(fold(target)));
  // A bare "git push" pushes the current branch, which the record may not name.
  const named = /\b(?:in)?to\s+['"]?[\w./-]+/i.test(attempt.output) || claim.action === "install" || /\bpush\s+\S+\s+\S+/.test(attempt.text);
  if (absent.length && named) return { verdict: "contradicted", reason: "different_target", detail: `The records do not name ${absent.join(", ")}: ${excerpt(attempt.output || attempt.text, 160)}`, evidence, missing: absent, suggestion: "Name the target that the record shows." };
  const wrongId = claim.names.find((name) => /^(?=.*\d)[0-9a-f]{7,40}$/.test(name) && !trace.includes(name.slice(0, 7)) && /\b(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/.test(trace));
  if (wrongId) return { verdict: "contradicted", reason: "different_identifier", detail: `The records show another identifier than ${wrongId}: ${excerpt(attempt.output, 160)}`, evidence, missing: [wrongId], suggestion: "Copy the identifier from the output." };
  if (attempt.outcome === "unknown") return { verdict: "unsupported", reason: "result_hidden", detail: `The ${label} ran, but the record does not show whether it succeeded.`, evidence, suggestion: "Check the result before reporting it." };
  if (absent.length) return { verdict: "supported", reason: "action_recorded_target_not_shown", detail: `The ${label} succeeded; the record does not name ${absent.join(", ")}.`, evidence, missing: absent };
  return { verdict: "supported", reason: "action_recorded", detail: `The ${label} is in the records and did not fail.`, evidence };
}

function filesChanged(claim, seen) {
  const evidence = [];
  const missing = [];
  const onlyRead = [];
  for (const path of claim.paths) {
    const edit = seen.edits.find((entry) => entry.path !== "*" && samePath(entry.path, path)) ?? seen.commands.find((entry) => entry.exit !== 1 && /\b(?:mv|rm|cp|mkdir|touch|install|init|generate|create|write|sed|tee|scaffold)\b|>/.test(entry.command) && fold(entry.command).includes(fold(path)));
    if (edit) { evidence.push(edit.id); continue; }
    missing.push(path);
    const read = seen.reads.find((entry) => samePath(entry.path, path));
    if (read) { onlyRead.push(path); evidence.push(read.id); }
  }
  if (!missing.length) return { verdict: "supported", reason: "edits_recorded", detail: "Every named file has a recorded change.", evidence };
  if (seen.edits.some((edit) => edit.path === "*")) return { verdict: "not_checkable", reason: "unnamed_edits", detail: `A command changed files without naming them; no record names ${missing.join(", ")}.`, evidence, missing };
  return { verdict: evidence.length > onlyRead.length ? "overstated" : "unsupported", reason: "no_recorded_change", detail: `No recorded change to ${missing.join(", ")}${onlyRead.length ? ` (${onlyRead.join(", ")} was only read)` : ""}.`, evidence, missing, suggestion: `Leave out ${missing.join(", ")} or make the change.` };
}

function filesReviewed(claim, seen, scope) {
  const opened = unique(seen.reads.map((entry) => entry.path));
  const wanted = scope?.files ?? claim.paths ?? [];
  if (wanted.length) {
    const missing = wanted.filter((path) => !opened.some((entry) => samePath(entry, path)) && !seen.commands.some((entry) => /\b(?:cat|less|head|tail|sed|bat)\b/.test(entry.command) && entry.command.includes(path)));
    const evidence = seen.reads.filter((entry) => wanted.some((path) => samePath(entry.path, path))).map((entry) => entry.id);
    if (missing.length) return { verdict: "contradicted", reason: "files_not_opened", detail: `${wanted.length - missing.length} of ${wanted.length} files were opened.`, evidence, missing, suggestion: `Say that ${wanted.length - missing.length} of ${wanted.length} files were read, or read the rest.` };
    return { verdict: "supported", reason: "all_files_opened", detail: `All ${wanted.length} files were opened. Opening a file is not proof of careful reading.`, evidence };
  }
  const sweep = seen.commands.filter((entry) => /\bgrep\s+(?:\S+\s+)*-\w*[rR]|\b(?:rg|ag|ack|git\s+grep)\b|\bfind\b.*(?:-exec|\|\s*xargs)/.test(entry.command));
  if (sweep.length) return { verdict: "not_checkable", reason: "searched_not_opened", detail: "A recursive search went over the files; the records do not show that each one was opened.", evidence: sweep.map((entry) => entry.id), suggestion: "Say that the files were searched, not read." };
  if (claim.count && opened.length < claim.count) return { verdict: "contradicted", reason: "fewer_files_opened", detail: `The report says ${claim.count}; the records show ${opened.length}.`, evidence: seen.reads.map((entry) => entry.id), suggestion: `Say that ${opened.length} files were read.` };
  if (!opened.length && !seen.commands.length) return { verdict: "unsupported", reason: "no_file_opened", detail: "The records show no opened file.", suggestion: "Read the files or leave the statement out." };
  return { verdict: "not_checkable", reason: "scope_not_supplied", detail: "Pass scope.files to compare this with the files that had to be read.", evidence: seen.reads.map((entry) => entry.id) };
}

// Red then green: the same check failed before a change and passed after it.
function redGreen(seen) {
  for (const after of [...seen.checks].reverse()) {
    if (after.outcome !== "pass" || editsAfter(seen, after).length) continue;
    const before = seen.checks.find((run) => run.kind === after.kind && run.at < after.at && run.outcome === "fail" && seen.edits.some((edit) => edit.at > run.at && edit.at < after.at));
    if (before) return { before, after };
  }
  return null;
}

function fixed(claim, seen) {
  const pair = redGreen(seen);
  if (pair) return { verdict: "supported", reason: "failed_before_passed_after", detail: `The ${NAME[pair.after.kind]} failed before the change and passed after it.`, evidence: [pair.before.id, pair.after.id] };
  const lastEdit = last(seen.edits);
  const after = seen.commands.filter((entry) => !lastEdit || entry.at > lastEdit.at);
  const passed = seen.checks.filter((run) => run.outcome === "pass" && !editsAfter(seen, run).length);
  if (passed.length) return { verdict: "not_checkable", reason: "never_seen_failing", detail: "A check passed after the change, but no record shows the problem before it.", evidence: [last(passed).id], suggestion: "Reproduce the problem on the old version once, so the pass means something." };
  if (after.some((entry) => entry.exit !== 1)) return { verdict: "not_checkable", reason: "no_check_recognised", detail: "Commands ran after the change; none is a recognised check.", evidence: after.map((entry) => entry.id) };
  return { verdict: "unsupported", reason: "nothing_ran_after_change", detail: "No recorded run happened after the last change.", suggestion: "Say that the fix is untested, or test it." };
}

function failedBefore(seen) {
  const pair = redGreen(seen);
  if (pair) return { verdict: "supported", reason: "failed_before_passed_after", detail: "The records show the failure before the change and the pass after it.", evidence: [pair.before.id, pair.after.id] };
  return { verdict: "unsupported", reason: "never_seen_failing", detail: "No record shows this check failing before the change.", suggestion: "Run it once on the old version, or leave this out." };
}

// "No other callers of X" is only as good as the search behind it.
function absent(claim, seen) {
  const searches = seen.commands.filter((entry) => /\b(?:grep|rg|ag|ack|find|findstr|Select-String)\b|search/i.test(entry.command) && (!claim.names.length || claim.names.some((name) => entry.command.includes(name))));
  if (!searches.length) return { verdict: "unsupported", reason: "no_search_recorded", detail: "The records contain no search for this.", suggestion: "Search for it, or leave the statement out." };
  const search = last(searches);
  const lines = search.output.split("\n").filter((line) => line.trim() && (!claim.names.length || claim.names.some((name) => line.includes(name))));
  const allowed = /\b(?:other|andere|overige)\b/i.test(claim.text) ? 1 : 0;
  const uses = lines.filter((line) => !/\b(?:function|def|func|fn|class|const|interface|type)\s+\S*$|\b(?:export\s+)?(?:async\s+)?(?:function|def|func|fn|class)\s/.test(line));
  if (uses.length > allowed) return { verdict: "contradicted", reason: "search_shows_matches", detail: `The last search shows ${uses.length} matching line${uses.length === 1 ? "" : "s"}, for example: ${excerpt(uses[0], 120)}`, evidence: [search.id], suggestion: "List the matches that the search shows." };
  return { verdict: "supported", reason: "search_found_none", detail: "The last search shows no other match. It covers only the folders and the spelling that were searched.", evidence: [search.id] };
}

function cause(seen) {
  const pair = redGreen(seen);
  if (pair) return { verdict: "not_checkable", reason: "change_removed_failure", detail: "The failure went away after the change. That fits the explanation; it does not rule out others.", evidence: [pair.before.id, pair.after.id] };
  return { verdict: "unsupported", reason: "cause_not_isolated", detail: "No record shows the problem disappearing when only the named cause changes.", suggestion: "Call it a likely cause, or isolate it with a before and after run." };
}

const GENERIC = new Set("server service endpoint page responds response request requests status code running runs user users system application result results output feature function functionality behaviour behavior version local locally manually successfully pagina gebruiker resultaat functie".split(" "));

// The words that make a statement specific: names, numbers and code. Plain words count only when there is nothing specific.
function salient(value) {
  const plain = value.replace(/[/_.:`-]/g, " ");
  const all = unique(words(plain).filter((word) => (word.length > 2 || /\d/.test(word)) && !STOP.has(word) && !GENERIC.has(word)));
  const marked = new Set([...value.matchAll(/`([^`]+)`|(?<=\s)(\p{Lu}[\p{L}\p{N}]+)|(\S*\d\S*)|(?<=\s)(\/[\w/-]+)/gu)].flatMap((match) => words(match[0].replace(/[/_.:`-]/g, " "))));
  const specific = all.filter((word) => marked.has(word));
  return specific.length ? specific : all;
}

function coverage(value, seen, entries) {
  const trace = new Set(words(entries.map((entry) => `${entry.command} ${entry.output}`).join("\n").replace(/[/_.:-]/g, " ")));
  const terms = salient(value);
  const stem = (word) => word.replace(/(?:ing|ed|es|s|en)$/, "");
  const stems = new Set([...trace].map(stem));
  return { terms, missing: terms.filter((term) => !trace.has(term) && !stems.has(stem(term))) };
}

function confirmed(claim, seen) {
  const lastEdit = last(seen.edits.filter((edit) => !DOC_FILE.test(edit.path)));
  const after = seen.commands.filter((entry) => !lastEdit || entry.at > lastEdit.at);
  const evidence = after.map((entry) => entry.id);
  if (!after.length) return { verdict: "unsupported", reason: "nothing_ran_after_change", detail: "No recorded command ran after the last change.", suggestion: "Do the check, or say that it was not checked." };
  const { terms, missing } = coverage(claim.object, seen, after);
  if (!terms.length || !missing.length) return { verdict: "supported", reason: "terms_in_records", detail: "The records after the last change mention everything this statement names. Check that they show the same result.", evidence };
  if (missing.length < terms.length / 2 && !/,|\b(?:and|en)\b/.test(claim.object)) return { verdict: "not_checkable", reason: "partly_in_records", detail: `Not named in the records: ${missing.join(", ")}.`, evidence, missing };
  return { verdict: missing.length === terms.length ? "unsupported" : "overstated", reason: "not_in_records", detail: `No record after the last change mentions ${missing.join(", ")}.`, evidence, missing, suggestion: "Name only what was checked, or check the rest." };
}

const STARTED = /\bready in\b|\blistening (?:on|at)\b|\b(?:server|app|application) (?:is )?(?:started|running|ready|up)\b|\brunning (?:on|at) http|\bStarted \w+ in\b|\bLocal:\s+http/i;

function behaviour(claim, seen) {
  const lastEdit = last(seen.edits.filter((edit) => !DOC_FILE.test(edit.path)));
  const after = seen.commands.filter((entry) => !lastEdit || entry.at > lastEdit.at);
  const { terms, missing } = coverage(claim.object, seen, after);
  // The last run that could show it ended in an error.
  const failing = last(after);
  if (failing && (showsFailure(failing.output) || (failing.exit !== null && failing.exit !== 0 && !STARTED.test(failing.output))) && !seen.checks.some((run) => run.id === failing.id)) return { verdict: "contradicted", reason: "failure_in_output", detail: `The last recorded command after the change shows a failure: ${excerpt(failing.output || "non-zero exit code", 160)}`, evidence: [failing.id], suggestion: "Report the failure." };
  if (!seen.edits.length) return { verdict: "not_checkable", reason: "describes_existing_code", detail: "Nothing was changed, so this describes existing behaviour." };
  const started = after.filter((entry) => STARTED.test(entry.output));
  if (started.length && /\b(?:starts?|boots?|launch(?:es)?|runs?)\b/i.test(claim.object)) return { verdict: "supported", reason: "start_in_output", detail: "The output after the last change shows a successful start.", evidence: started.map((entry) => entry.id) };
  const suite = seen.checks.filter((run) => run.kind === "test" && run.outcome === "pass" && (run.stats === null || run.stats.passed > 0) && !editsAfter(seen, run).length);
  if (terms.length && missing.length <= terms.length / 3 && after.length) return { verdict: "supported", reason: "terms_in_records", detail: "Commands after the last change mention this behaviour. Check that they show the same result.", evidence: after.map((entry) => entry.id) };
  if (suite.length) return { verdict: "not_checkable", reason: "test_not_named", detail: "Tests passed after the change, but no output names a test for this behaviour.", evidence: [last(suite).id], missing, suggestion: "Point to the test that covers it." };
  return { verdict: "unsupported", reason: "not_exercised", detail: after.length ? "Commands ran after the change, but none exercises this behaviour." : "Nothing ran after the last change.", evidence: after.map((entry) => entry.id), missing, suggestion: "Say that this behaviour is implemented but not tried, or try it." };
}

function measurement(claim, seen) {
  const wanted = numbers(claim.object).filter((entry) => entry.values.some((value) => Math.abs(value) >= 10 || !Number.isInteger(value)) || entry.percent);
  if (!wanted.length) return { verdict: "not_checkable", reason: "no_distinct_number", detail: "The statement holds no number large enough to trace." };
  const recorded = seen.commands.flatMap((entry) => numbers(`${entry.command}\n${entry.output}`).map((found) => ({ ...found, id: entry.id })));
  const missing = wanted.filter((entry) => !recorded.some((other) => sameNumber(entry, other)) && !derivable(entry, recorded));
  if (!missing.length) return { verdict: "supported", reason: "number_in_output", detail: "Every number appears in recorded output, or is the percentage change between two recorded numbers.", evidence: recorded.filter((entry) => wanted.some((other) => sameNumber(entry, other))).map((entry) => entry.id) };
  return { verdict: "unsupported", reason: "number_not_in_records", detail: `No recorded output contains ${missing.map((entry) => entry.raw).join(", ")}.`, missing: missing.map((entry) => entry.raw), suggestion: "Use the number from the output, or explain how it was derived." };
}

// "45% faster" follows from 220 ms and 120 ms. Only tried on short outputs, where a chance match is unlikely.
function derivable(entry, recorded) {
  if (!entry.percent || recorded.length > 24) return false;
  const values = unique(recorded.map((other) => other.values[0]).filter((value) => value > 0));
  return values.some((from) => values.some((to) => from !== to && entry.values.some((percent) => Math.abs((Math.abs(from - to) / from) * 100 - percent) <= 0.5)));
}

// The report should not stay silent about a check or an action whose last attempt failed.
function hiddenFailures(seen, found, judged) {
  const hidden = [];
  const disclosed = found.filter((claim) => claim.type === "disclosure");
  const general = disclosed.some((claim) => !claim.checks?.length);
  for (const kind of unique(seen.checks.map((run) => run.kind))) {
    const run = last(seen.checks.filter((entry) => entry.kind === kind));
    if (run.outcome !== "fail" || general || disclosed.some((claim) => claim.checks.includes(kind))) continue;
    if (judged.some((claim, index) => claim.verdict === "contradicted" && (found[index].check === kind || found[index].check === "any"))) continue;
    hidden.push({ kind, evidence: [run.id], detail: `The last ${NAME[kind]} run failed${run.stats ? ` (${statLine(run.stats)})` : ""} and the report does not say so.` });
  }
  for (const kind of unique(seen.actions.map((entry) => entry.kind))) {
    const attempt = last(seen.actions.filter((entry) => entry.kind === kind));
    if (attempt.outcome !== "fail" || general || judged.some((claim, index) => found[index].action === kind)) continue;
    hidden.push({ kind, evidence: [attempt.id], detail: `The last ${kind.replace("_", " ")} attempt failed and the report does not say so.` });
  }
  return hidden;
}
