# Guide: hypotheses, evidence and the other 21 tools

The [README](../README.md) covers the nine tools for checks and ideas. This page covers the rest: writing down a hypothesis, testing it, and keeping the evidence with it.

## Hypothesis dossiers
The tools in this section share one core with the checks above, across SDK, CLI and MCP. The caller (human or AI) supplies observations, hypotheses and measurements. The engine does not generate ideas with an embedded model or authenticate external sources. No credentials, network calls, automatic code execution or paid API.

| Tool | Purpose |
| --- | --- |
| `hf_capture` | Convert an observation and proposed explanation into a portable unverified dossier |
| `hf_plan` | Declare falsifiable numeric tests before collecting evidence |
| `hf_record` | Append attributed measurements with source, method and exact unit |
| `hf_assess` | Surface missing tests, self-reports, support and counterevidence |
| `hf_compare` | Compare competing hypotheses without claiming a winner |

## Agentic expansion

| Tool | Purpose |
| --- | --- |
| `hf_epistemic_split` | Validate six caller-proposed fragment labels. Citations are unverified references, and proposed actions are never authorized. It does not classify free-form text automatically. |
| `hf_harvest` | Separate an unverified premise, a caller-reported correction, and an optional speculative hypothesis with a support criterion. A failed criterion counts against the hypothesis. Pass in a candidate mechanism; HalluciForge does not invent or verify it in this step. |
| `hf_generate` | Generate bounded speculative candidates by combining caller-supplied mechanisms and predictions; optional external model proposals remain unverified. |
| `hf_abduce` | Order candidate explanations by declared observation coverage and contradictions; no truth ranking. |
| `hf_analogize` | Find structural motif overlaps and propose explicit cross-domain transfer hypotheses. |
| `hf_experiment_register` | Return declared experiment criteria and a reproducible SHA-256 digest. `registeredAt` is caller-supplied, not a trusted timestamp; nothing is stored, authorized or executed. |
| `hf_source_ingest` | Fingerprint caller-supplied canonical base64 bytes locally (up to 128 KiB). An optional expected SHA-256 checks byte identity, not truth, origin or license. No fetching or persistence. |
| `hf_provenance` | Map claims to caller-reported source clusters and identify missing or conflicting evidence. Set `includeLinks: true` to retain explicit links. |
| `hf_verify` | Triage declared evidence with source-cluster and reviewer diversity checks; does not authenticate. |
| `hf_counter` | Build falsification, alternative mechanism, confounder and boundary test requests. |
| `hf_novelty` | Compute transparent lexical overlap with supplied prior-art descriptions, not legal or scientific novelty. |
| `hf_feasibility` | Separate criterion estimates, confidence, unknowns and blockers without a truth score. |
| `hf_route` | Choose a compact sequence of tools for an explicit research goal. |
| `hf_preflight` | Review declared workflow side effects and risks; advisory only, no execution or authority grant. |
| [`hf_feedback`](#calibration-and-brier-score) | Compute Brier score and a bounded calibration suggestion from labeled predictions. |
| `hf_benchmark` | Compare paired candidate and baseline labels against supplied expected outcomes. |

The expansion provides bounded hypothesis generation, abductive reasoning, cross-domain transfer, provenance, verification and falsification triage, novelty, feasibility, advisory workflow checks, calibration and paired evaluation. Caller-supplied reports are never authenticated by the engine. No network or code is executed; preflight does not grant authorization. `npm run benchmark` runs a synthetic comparison, not a performance or superiority claim.

## Local use
Requires Node.js 22+; no runtime dependencies.
```sh
npm test
node src/cli.mjs tools
echo '{"id":"h1","domain":"education","observation":"long practice sessions","claim":"shorter sessions improve completion","proposer":"researcher"}' | node src/cli.mjs hf_capture
node src/cli.mjs mcp
```
For MCP clients configure the command `node` with arguments `["/absolute/path/to/HalluciForge/src/cli.mjs","mcp"]`. The server speaks MCP 2026-07-28 and the older handshake versions back to 2024-11-05. CI connects it with the official TypeScript clients of both generations; other clients have not been tested here. Client registry listing is not implied by npm availability.

SDK: `import { run } from "./src/core.mjs";` then `run("hf_capture", input)`. Pass returned dossier into the next call; the server does not retain state.

### Calibration and Brier score

**Calibration** asks how often an event happens when you give it a particular probability. Across many predictions of 80%, you would expect the event to happen about 80% of the time.

The **Brier score** for binary predictions is the mean squared difference between each probability and its outcome (`true` = 1, `false` = 0). Lower is better. Consider two synthetic predictions:

| Event | Prediction | Outcome | Squared error |
| --- | ---: | --- | ---: |
| The train arrives on time | 0.8 | `true` | (0.8 − 1)² = 0.04 |
| The build passes | 0.4 | `false` | (0.4 − 0)² = 0.16 |

The score is **(0.04 + 0.16) / 2 = 0.10**. Try the same cases with `hf_feedback` from a checkout:

```sh
node src/cli.mjs hf_feedback <<'JSON'
{"cases":[
  {"id":"train","prediction":0.8,"outcome":true},
  {"id":"build","prediction":0.4,"outcome":false}
]}
JSON
```

Look for `"brier":0.1`. Two cases illustrate the calculation but cannot establish calibration. The caller supplies the labels. Check any suggested offset on held-out data before using it.

### Find a tool and its input schema

From a checkout, list the tool catalog with `node src/cli.mjs tools`. The
command returns a JSON array. Find a tool by `name` and read its
`inputSchema` to see which fields and types it accepts. For example, to
print only the schema for `hf_capture` without installing another tool:

```sh
node src/cli.mjs tools | node --input-type=module -e '
import { readFileSync } from "node:fs";
const catalog = JSON.parse(readFileSync(0, "utf8"));
const { inputSchema } = catalog.find((tool) => tool.name === "hf_capture");
console.log(JSON.stringify(inputSchema, null, 2));
'
```

This reads the local catalog; it does not run the tool, fetch sources or verify
anything about the caller's evidence.

### A negative control: what should stay the same?

Suppose a cache saves two reads on the input `A, B, A, B`. Would you trust that result if it also claimed a saving on `A, B, C, D`? Start each sequence with an empty cache. With no repeated keys, there should be no hits. That second sequence is the **negative control**.

Run the [synthetic SDK example](../test/negative-control.test.mjs) from a checkout:

```sh
node --test test/negative-control.test.mjs
```

Before recording any reports, the example registers two criteria: save at least two reads on repeated keys and exactly zero on distinct keys. It measures savings as baseline count minus candidate count. A reported saving of one on the control gives `counterevidence_reported`, even when the main target passes. Check the starting state and counting method before attributing savings to the cache.

Each registration fingerprints one criterion. The caller supplies the timestamp and keeps the records; HalluciForge neither proves when registration occurred nor runs the experiment. Both outcomes are fictional and remain `verified: false`.

## Use it from JavaScript

Save the following as `assess.mjs` in the project where you installed the package,
then run `node assess.mjs`. The assessment runs offline.

```js
import { run } from "halluciforge";

const dossier = run("hf_capture", {
  id: "shelf-1",
  domain: "storage",
  observation: "One fictional shelf was warmer during a spot check.",
  claim: "The top shelf usually runs warmer than the bottom shelf.",
  proposer: "researcher",
});
const { status, verified } = run("hf_assess", { dossier });
console.log(JSON.stringify({ status, verified }));
```

The output is `{"status":"insufficient_evidence","verified":false}`. The
dossier has no reports that test the claim. Its temperature difference
remains unknown until someone supplies relevant measurements.

## Which version am I looking at?

| What are you checking? | Where to run the command | Command |
| --- | --- | --- |
| Version installed as a direct dependency | Your consuming project | `npm ls halluciforge --depth=0` |
| Versions published to npm | Anywhere with registry access | `npm view halluciforge versions --json` |
| Version declared by the source and exact commit | A clean, up-to-date checkout of `main` | `npm pkg get version` and `git rev-parse HEAD` |

The version in `package.json` can stay the same while `main` gains new features. A matching version number does not mean the published package includes those changes. When reporting a difference, include the installed version and the commit you compared it with.

## Links between claims and evidence

An opt-in `hf_provenance` link records the declared claim ID, source ID, relation, and exact excerpt. Identical assertions share one stable link ID and duplicates are collapsed; opposing or unknown relations remain separate. Link IDs fingerprint the assertion tuple, not the underlying source or claim content. The caller supplies links; the tool never infers, verifies, or authorizes them. Ordinary calls without `includeLinks` keep the existing response shape.

### When two reports disagree

Suppose a dispatch log says every parcel arrived before noon, but the receiving log puts the last delivery at 12:15. Keep both excerpts on the same claim. Label the dispatch report `supports` and the receiving report `contradicts`.

Run the [synthetic SDK example](../test/conflicting-evidence.test.mjs) from a checkout:

```sh
node --test test/conflicting-evidence.test.mjs
```

With `includeLinks: true`, `hf_provenance` returns both relations in `links`. Follow each `sourceId` back to its excerpt to investigate the discrepancy. Both links remain `verified: false`, even when the reports come from different declared origins.

## Trust boundaries
See [the digest examples](digests.md)
for byte identity and declared experiment criteria.

Reported support is not truth. Caller-supplied identity and source are not authenticated; distinct observer labels do not establish actual independence. Every assessment returns verified:false. No autonomous high-risk experiments. Use qualified review where necessary. Hypothesis comparison is only comparable under identical declared tests; it does not establish experimental comparability or novelty.
