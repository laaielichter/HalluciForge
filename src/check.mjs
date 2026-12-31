import { auditReport } from "./report-audit.mjs";
import { inspectWorkspace } from "./workspace.mjs";

// One command for the whole check: what is in the repository, compared with what the report says about it.
export async function checkWork({ folder = ".", report = "", session, base, online = false, fetcher }) {
  const work = await inspectWorkspace(folder, { base, online, fetcher });
  const text = (report || session?.report || "").slice(0, 40000);
  const records = session?.records.slice(-1000) ?? [];
  // Without the log of the session nothing is known about commands, so their absence proves nothing.
  const result = auditReport({ report: text.trim() ? text : " ", records, recordsComplete: Boolean(session) && session.records.length <= 1000, diff: work.diff, packages: work.packages, missingNames: work.missingNames, repository: { hidden: work.hidden } });
  const problems = findings(result);
  const errors = problems.filter((entry) => entry.level === "error").length;
  const status = errors ? "correct_before_sending" : problems.length ? "look_again" : "nothing_found";
  return {
    schemaVersion: 1, status, problems,
    confirmed: result.claims.filter((claim) => claim.severity === "none").map((claim) => ({ text: claim.text, detail: claim.detail })),
    notJudged: [...result.claims.filter((claim) => claim.severity === "info").map((claim) => ({ text: claim.text, detail: claim.detail })), ...result.unchecked.map((entry) => ({ text: entry.text }))],
    basis: { from: work.from, filesInDiff: work.files.length, namesChecked: work.checkedNames, packagesAdded: work.packages.length, registryAsked: online, report: Boolean(text.trim()), session: Boolean(session) },
    notes: work.notes,
    nextAction: errors ? "Repair these, or correct the report. Then run the check again." : problems.length ? "Look at each one: repair it, or name it in the report." : "Nothing was found. That is not proof that the work is right.",
  };
}

// One flat list, so that an agent can walk through it.
export function findings(result) {
  const level = (severity) => (severity === "error" ? "error" : "warning");
  return [
    ...result.claims.filter((claim) => ["error", "warning"].includes(claim.severity)).map((claim) => ({ level: level(claim.severity), kind: claim.reason, claim: claim.text, detail: claim.detail, fix: claim.suggestion })),
    ...[...(result.codeProblems ?? []), ...(result.undisclosedChanges ?? [])].map((entry) => ({ level: level(entry.severity), kind: entry.kind, ...(entry.files.length ? { path: entry.files[0] } : {}), ...(entry.line ? { line: entry.line } : {}), ...(entry.files.length > 1 ? { paths: entry.files } : {}), detail: entry.detail, fix: entry.suggestion })),
    ...result.undisclosedFailures.map((entry) => ({ level: "error", kind: "hidden_failure", detail: entry.detail, fix: "Report the failure." })),
    ...(result.unresolvedSteps ?? []).map((entry) => ({ level: "warning", kind: "unresolved_step", detail: entry.detail, fix: "Say what happened with this step." })),
  ].sort((a, b) => (a.level === b.level ? 0 : a.level === "error" ? -1 : 1));
}

const place = (entry) => (entry.path ? `${entry.path}${entry.line ? `:${entry.line}` : ""}` : "");
export const FORMATS = {
  text: (result) => [
    ...result.problems.map((entry) => `${entry.level === "error" ? "WRONG" : "UNPROVEN"}  ${place(entry) || `"${entry.claim ?? entry.kind}"`}\n          ${entry.detail}${entry.fix ? `\n          -> ${entry.fix}` : ""}`),
    ...result.confirmed.map((entry) => `OK        "${entry.text}"\n          ${entry.detail}`),
    ...result.notJudged.map((entry) => `NOT JUDGED "${entry.text}"`),
    ...result.notes.map((note) => `NOTE      ${note}`),
    `\n${result.status}: ${result.basis.filesInDiff} changed file${result.basis.filesInDiff === 1 ? "" : "s"}, ${result.basis.namesChecked} names checked, ${result.problems.length} problem${result.problems.length === 1 ? "" : "s"}. ${result.nextAction}`,
  ].join("\n"),
  json: (result) => JSON.stringify(result),
  markdown: (result) => {
    const cell = (value) => clean(value).replace(/\|/g, "\\|").slice(0, 400);
    return [
      `### HalluciForge: ${result.problems.length ? `${result.problems.length} problem${result.problems.length === 1 ? "" : "s"}` : "nothing found"}`, "",
      ...(result.problems.length ? ["| | Where | What | What to do |", "| --- | --- | --- | --- |", ...result.problems.map((entry) => `| ${entry.level === "error" ? "Wrong" : "Unproven"} | ${cell(place(entry) || entry.claim || "")} | ${cell(entry.detail)} | ${cell(entry.fix ?? "")} |`), ""] : []),
      `${result.basis.filesInDiff} changed files, ${result.basis.namesChecked} names checked. ${result.notJudged.length ? `${result.notJudged.length} statement${result.notJudged.length === 1 ? " was" : "s were"} not judged. ` : ""}${result.nextAction}`,
      ...result.notes.map((note) => `\n_${clean(note)}_`),
    ].join("\n");
  },
  // Annotations for GitHub Actions. Escaped, so that text from a report cannot start a workflow command.
  github: (result) => [
    ...result.problems.map((entry) => `::${entry.level} title=HalluciForge${entry.path ? `,file=${property(entry.path)},line=${entry.line ?? 1}` : ""}::${message(`${entry.claim ? `"${entry.claim}": ` : ""}${entry.detail}${entry.fix ? ` ${entry.fix}` : ""}`)}`),
    `HalluciForge: ${result.status}, ${result.basis.filesInDiff} changed files, ${result.basis.namesChecked} names checked, ${result.problems.length} problems.`,
  ].join("\n"),
  // Test-report readers treat a finding as a failed case. Keep its error/unproven distinction in the failure.
  junit: (result) => [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuite name="HalluciForge" tests="${result.problems.length}" failures="${result.problems.length}" errors="0" skipped="0">`,
    ...result.problems.flatMap((entry, index) => {
      const where = place(entry) || entry.claim;
      const name = `${index + 1}. ${entry.kind}${where ? `: ${where}` : ""}`;
      const summary = `${entry.level === "error" ? "Wrong" : "Unproven"}: ${entry.detail}`;
      const detail = [entry.claim, entry.detail, entry.fix].filter(Boolean).join("\n");
      return [
        `  <testcase classname="HalluciForge" name="${xml(name)}">`,
        `    <failure type="${xml(entry.level)}" message="${xml(summary)}">${xml(detail)}</failure>`,
        "  </testcase>",
      ];
    }),
    "</testsuite>",
  ].join("\n"),
  sarif: (result, version) => JSON.stringify({
    $schema: "https://json.schemastore.org/sarif-2.1.0.json", version: "2.1.0",
    runs: [{
      tool: { driver: { name: "HalluciForge", version, informationUri: "https://github.com/laaielichter/HalluciForge", rules: [...new Set(result.problems.map((entry) => entry.kind))].map((id) => ({ id, shortDescription: { text: id.replaceAll("_", " ") } })) } },
      results: result.problems.map((entry) => ({ ruleId: entry.kind, level: entry.level, message: { text: `${entry.claim ? `"${entry.claim}": ` : ""}${entry.detail}${entry.fix ? ` ${entry.fix}` : ""}` }, ...(entry.path ? { locations: [{ physicalLocation: { artifactLocation: { uri: encodeURI(entry.path) }, region: { startLine: entry.line ?? 1 } } }] } : {}) })),
    }],
  }),
};
// XML 1.0 cannot represent some code points, even as character references. Replace those before escaping;
// use references for whitespace too, so attribute values survive XML's whitespace normalization.
const xml = (value) => String(value)
  .replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "\uFFFD")
  .replace(/[&<>"'\t\r\n]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;", "\t": "&#9;", "\r": "&#13;", "\n": "&#10;" })[char]);
const message = (value) => String(value).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const property = (value) => message(value).replace(/:/g, "%3A").replace(/,/g, "%2C");
// Words from a report or a file name are shown as text: no links, mentions or HTML of somebody else in a comment.
const clean = (value) => String(value).replace(/[\r\n]+/g, " ").replace(/[<>&]/g, (char) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[char]).replace(/([[\]*_`~\\])/g, "\\$1").replace(/@/g, "@\u200b").replace(/\bhttps?:\/\//g, (all) => all.replace("://", "\u200b://"));
