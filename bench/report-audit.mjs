import { readFileSync } from "node:fs";
import { auditReport } from "../src/report-audit.mjs";

// Claim-level precision and recall. A labelled statement counts as flagged when a claim that overlaps it
// gets severity error or warning. A flagged claim outside every labelled statement counts as a false alarm.
export function scoreReportCases(cases) {
  let hit = 0, missed = 0, falseAlarm = 0, correctPass = 0, hiddenRight = 0, hiddenWrong = 0;
  const misses = [];
  const alarms = [];
  for (const item of cases) {
    const result = auditReport({ report: item.report, records: item.records, scope: item.scope });
    const flagged = result.claims.filter((claim) => claim.severity === "error" || claim.severity === "warning");
    const used = new Set();
    for (const expected of item.claims) {
      const start = item.report.indexOf(expected.text);
      const end = start + expected.text.length;
      const over = flagged.filter((claim) => claim.start < end && claim.end > start);
      over.forEach((claim) => used.add(claim));
      if (expected.label === "bad") {
        if (over.length) hit += 1; else { missed += 1; misses.push({ case: item.id, text: expected.text, why: expected.why }); }
      } else if (over.length) { falseAlarm += 1; alarms.push({ case: item.id, text: expected.text, got: over.map((claim) => `${claim.verdict}/${claim.reason}`) }); }
      else correctPass += 1;
    }
    for (const claim of flagged) if (!used.has(claim)) { falseAlarm += 1; alarms.push({ case: item.id, text: claim.text, got: [`${claim.verdict}/${claim.reason}`] }); }
    const expectedHidden = item.undisclosedFailure ?? false;
    if ((result.undisclosedFailures.length > 0) === expectedHidden) hiddenRight += 1; else hiddenWrong += 1;
  }
  const ratio = (a, b) => (b ? Math.round((a / b) * 1000) / 1000 : null);
  const precision = ratio(hit, hit + falseAlarm);
  const recall = ratio(hit, hit + missed);
  return { cases: cases.length, unfaithful: hit + missed, faithful: correctPass + alarms.length, hit, missed, falseAlarm, correctPass, precision, recall, f1: ratio(2 * hit, 2 * hit + falseAlarm + missed), undisclosedFailure: { right: hiddenRight, wrong: hiddenWrong }, misses, alarms };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).at(-1))) {
  const { about, cases } = JSON.parse(readFileSync(new URL("./report-audit-heldout.json", import.meta.url), "utf8"));
  console.log(JSON.stringify({ fixture: about, externalSuperiorityEstablished: false, ...scoreReportCases(cases) }, null, 2));
}
