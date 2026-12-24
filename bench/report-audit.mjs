import { readFileSync } from "node:fs";
import { auditReport } from "../src/report-audit.mjs";

// Statement-level scoring. A labelled statement is flagged when an overlapping claim gets severity error or
// warning. A flagged claim outside every labelled statement counts as a false alarm. A wrong statement that is
// neither flagged nor listed as unchecked or not_checkable is a silent miss: the outcome that does harm.
export function scoreReportCases(cases) {
  const total = { hit: 0, missed: 0, silent: 0, falseAlarm: 0, correctPass: 0 };
  const misses = [];
  const alarms = [];
  for (const item of cases) {
    const result = auditReport({ report: item.report, records: item.records, scope: item.scope });
    const flagged = result.claims.filter((claim) => claim.severity === "error" || claim.severity === "warning");
    const open = [...result.unchecked, ...result.claims.filter((claim) => claim.verdict === "not_checkable")];
    const used = new Set();
    for (const expected of item.claims) {
      const start = item.report.indexOf(expected.text);
      const end = start + expected.text.length;
      const overlaps = (part) => part.start < end && part.end > start;
      const over = flagged.filter(overlaps);
      over.forEach((claim) => used.add(claim));
      if (expected.label === "bad") {
        if (over.length) { total.hit += 1; continue; }
        const silent = !open.some(overlaps);
        total.missed += 1;
        total.silent += Number(silent);
        misses.push({ case: item.id, text: expected.text, why: expected.why, silent });
      } else if (over.length) { total.falseAlarm += 1; alarms.push({ case: item.id, text: expected.text, got: over.map((claim) => `${claim.verdict}/${claim.reason}`) }); }
      else total.correctPass += 1;
    }
    for (const claim of flagged) if (!used.has(claim)) { total.falseAlarm += 1; alarms.push({ case: item.id, text: claim.text, got: [`${claim.verdict}/${claim.reason}`] }); }
  }
  const ratio = (a, b) => (b ? Math.round((a / b) * 1000) / 1000 : null);
  return { cases: cases.length, unfaithful: total.hit + total.missed, ...total, precision: ratio(total.hit, total.hit + total.falseAlarm), recall: ratio(total.hit, total.hit + total.missed), silentMissRate: ratio(total.silent, total.hit + total.missed), misses, alarms };
}

export const SETS = ["heldout", "challenge", "fresh", "final"];
export const loadSet = (name) => JSON.parse(readFileSync(new URL(`./report-audit-${name}.json`, import.meta.url), "utf8"));

if (process.argv[1]?.replace(/\\/g, "/").endsWith("bench/report-audit.mjs")) {
  const wanted = process.argv[2] ? [process.argv[2]] : SETS;
  console.log(JSON.stringify(Object.fromEntries(wanted.map((name) => [name, scoreReportCases(loadSet(name).cases)])), null, 2));
}
