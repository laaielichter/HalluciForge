# HalluciForge
Turn speculative AI ideas into testable, evidence-led innovation.

**Built for autonomous agents. Clear for humans. Open to everyone.** MIT, local-first, model- and domain-independent.

## Designed for autonomous agent workflows

Autonomous worktrees are a first-class design target. HalluciForge helps agents turn speculative ideas into testable hypotheses, then carry evidence, counterevidence and unresolved questions between isolated worktrees. People can use the same local tools directly and inspect the same records. HalluciForge does not create or manage Git worktrees.

- **Discoverable tools with typed inputs.** Small tools have explicit input schemas, focused jobs, and a shared local core. An agent can choose one tool and pass predictable, structured results to the next step.
- **Inspectable handoffs.** Carry hypotheses, caller-supplied evidence, provenance, uncertainty, and explicit status labels in records a person or another agent can inspect. A citation or a reported result is not verification.
- **Bounded autonomy.** Agents can carry out permitted steps without a person shepherding every call. HalluciForge proposes tests and reports declared risks; it does not grant permission, run experiments, or publish. Execution stays within the host’s configured boundaries.

## Experimental MVP
Twenty-one tools share one pure core across SDK, CLI and experimental legacy stdio MCP. The caller (human or AI) supplies observations, hypotheses and measurements. The engine does not generate ideas with an embedded model or authenticate external sources. No credentials, network calls, automatic code execution or paid API.

| Tool | Purpose |
| --- | --- |
| hf_capture | Convert an observation and proposed explanation into a portable unverified dossier |
| hf_plan | Declare falsifiable numeric tests before collecting evidence |
| hf_record | Append attributed measurements with source, method and exact unit |
| hf_assess | Surface missing tests, self-reports, support and counterevidence |
| hf_compare | Compare competing hypotheses without claiming a winner |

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
For MCP clients configure the command `node` with arguments `["/absolute/path/to/HalluciForge/src/cli.mjs","mcp"]`. Experimental legacy protocol (2025-11-25 and earlier); client conformance and modern protocol support are not yet established. Client registry listing is not implied by npm availability.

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

### A negative control: what should stay the same?

Suppose a cache saves two reads on the input `A, B, A, B`. Would you trust that result if it also claimed a saving on `A, B, C, D`? Start each sequence with an empty cache. With no repeated keys, there should be no hits. That second sequence is the **negative control**.

Run the [synthetic SDK example](test/negative-control.test.mjs) from a checkout:

```sh
node --test test/negative-control.test.mjs
```

Before recording any reports, the example registers two criteria: save at least two reads on repeated keys and exactly zero on distinct keys. It measures savings as baseline count minus candidate count. A reported saving of one on the control gives `counterevidence_reported`, even when the main target passes. Check the starting state and counting method before attributing savings to the cache.

Each registration fingerprints one criterion. The caller supplies the timestamp and keeps the records; HalluciForge neither proves when registration occurred nor runs the experiment. Both outcomes are fictional and remain `verified: false`.

## Release and development status

**[Project website](https://laaielichter.github.io/HalluciForge/) · [npm versions](https://www.npmjs.com/package/halluciforge?activeTab=versions)**

Version 0.3.0 packages **21 tools**, including `hf_harvest`, `hf_epistemic_split`, `hf_source_ingest` and `hf_experiment_register`. Check the npm versions page for availability before installing. Use Node.js 22+:

```sh
npm install halluciforge@0.3.0
npx halluciforge tools
```

The [paired scorer](https://github.com/laaielichter/HalluciForge/pull/6) is an internal development helper on `main`, not an additional SDK, CLI or MCP tool. It does not establish model superiority. `hf_experiment_register` exposes the [experiment criteria digest](https://github.com/laaielichter/HalluciForge/pull/10) without establishing prior registration or authorizing runs. See the [research handoff](https://github.com/laaielichter/HalluciForge/pull/3) for development scope.


An opt-in `hf_provenance` link records the declared claim ID, source ID, relation, and exact excerpt. Identical assertions share one stable link ID and duplicates are collapsed; opposing or unknown relations remain separate. Link IDs fingerprint the assertion tuple, not the underlying source or claim content. The caller supplies links; the tool never infers, verifies, or authorizes them. Ordinary calls without `includeLinks` keep the existing response shape.

## Trust boundaries
Reported support is not truth. Caller-supplied identity and source are not authenticated; distinct observer labels do not establish actual independence. Every assessment returns verified:false. No autonomous high-risk experiments. Use qualified review where necessary. Hypothesis comparison is only comparable under identical declared tests; it does not establish experimental comparability or novelty.

## Related projects
[Reverseport](https://github.com/laaielichter/Reverseport) and [Godotwright](https://github.com/laaielichter/Godotwright) are independent MIT projects and potential optional integration partners, not dependencies. No runtime integration has been verified.

## Roadmap
Independent evidence adapters and authentication, richer model adapters and qualitative evidence, external evaluation sets, modern MCP interoperability and optional Reverseport/Godotwright adapters. Keep integrations optional and prove utility across domains before claiming improvement.

[Architecture map](docs/architecture.md) | [Research and design notes](docs/research.md) | [MIT](LICENSE)
