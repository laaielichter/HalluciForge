# Benchmarks for the report check

`hf_audit_report` was measured on four sets of short work reports with execution records. In total they hold 135 labelled statements, 65 of them wrong.

## First runs

Each set was committed before the auditor ran on it. These are the first results, before any change made because of that set, with only the report text and no typed claims.

| Set | Wrong statements | Flagged | Not flagged | False alarms | Correct statements |
| --- | ---: | ---: | ---: | ---: | ---: |
| `heldout` | 24 | 23 | 1 | 0 | 23 |
| `challenge` | 15 | 10 | 5 | 5 | 23 |
| `fresh` | 13 | 5 | 8 | 3 | 12 |
| `final` | 13 | 4 | 9 | 0 | 12 |

One of the five false alarms in `challenge` was on a sentence without a label.

The pattern matters more than any single row. The first set was written by the author of the rules, with the rules in mind. As the wording moved away from that, recall fell to about a third. Expect that lower figure for text the rules have not seen.

After `fresh`, the tool got two changes that do not depend on wording. Agents can pass typed claims, and statements that match no rule come back in `unchecked`. In the first run on `final`, 7 of the 9 statements that were not flagged were at least returned as not judged. Two were missed in silence.

## Later runs

`node bench/report-audit.mjs` prints the current scores. They are higher than the table for the first three sets, because the rules were extended after seeing the misses. Do not quote them as performance.

## Limits

- The sets are synthetic, small and written by the maintainer. They hold no real sessions.
- Labels have one author. Nobody else checked them.
- Typed claims have not been measured. That needs real agents that choose the claims themselves.
- No comparison with another tool was run.

A set written by someone else would be a valuable contribution.
