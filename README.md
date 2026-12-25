# HalluciForge

**Catch what your agent made up. Keep what was worth inventing.**

Agents report tests that never ran, quote text that is not in the source, and call functions that do not exist. HalluciForge compares those claims with what really happened. When something turns out to be invented, it helps you find out whether the need behind it is real.

It runs on your computer, needs no model, key or network, and works with any agent and any LLM. MIT, no dependencies.

```text
$ node src/cli.mjs audit examples/session.json      (shortened)

OK       I added the rate limiter in `src/limiter.ts`.
WRONG    All 88 tests pass
         The last test run failed (2 failed, 86 passed). The exit code was hidden by the shell line.
WRONG    the build succeeds.
         src/index.ts changed after the last build run. Run the build again on the final version.
UNPROVEN Pushed to `main`.
         The records contain no push command.
NOT JUDGED The limiter follows the design document.
```

## Start

Claude Code, with a skill, the tools and a check on every final message:

```text
/plugin install halluciforge --marketplace laaielichter/halluciforge
```

Any other MCP client: clone this repository and start `node /path/to/HalluciForge/src/cli.mjs mcp --tools essential`. [Setup for Codex, Cursor, VS Code, Gemini CLI and agents without MCP](docs/agents.md).

You need Node.js 22 or newer. This page describes version 0.4.0 with 30 tools. Until 0.4.0 is on npm, use the plugin or a clone; npm still has 0.3.0.

## What it checks

| When | Tool | What you get |
| --- | --- | --- |
| Before "done" | `hf_audit_report` | Each statement in your report against the steps you took: failed, never ran, ran before the last edit, ran partly, never pushed, not mentioned. |
| Before a quote | `hf_check_quotes` | Found, altered (with the changed words), stitched, wrong source or not found. Numbers are compared across notations. |
| Before a tool call | `hf_check_calls` | Invented tools and arguments, wrong types, one name on two servers, ids that nobody mentioned. |
| Before using a name | `hf_check_refs` | Whether a function, file, package, DOI or case number is in the list of real names, or merely unknown. |
| At a handoff | `hf_check_handoff` | Doubt that disappeared, numbers that were added and warnings that were dropped between two agents. |
| When unsure | `hf_group_answers` | Whether repeated answers agree. Agreement is reported as repeatable, not as true. |

`halluciforge scan <folder>` also finds imports that nothing declares, in JavaScript, TypeScript and Python. It is offline.

## What it does with an invention

A false statement stays false. The need behind it can still be useful: in 2025 the music site Soundslice [built a feature](https://techcrunch.com/2025/07/09/chatgpt-hallucinated-about-music-app-soundslice-so-often-the-founder-made-the-lie-come-true) because ChatGPT kept sending people there for it.

| Step | Tool | What you get |
| --- | --- | --- |
| Rank | `hf_mine` | Collected misses with a decision each: guard, build candidate, add alias, document, correct a misconception, verify or drop, watch. |
| Work out | `hf_forge` | Questions with a stop rule, and for code a failing test you can save and run. |
| Decide | `hf_gate` | Which conclusions rest on something unproven, and which single check frees the most work. |

```text
guard            react-codeshift           Never install it.
build_candidate  batch_rename, bulkRename  Work it out with hf_forge and test the need with a real user.
add_alias        read_file                 Accept the name as an alias of get_file.
```

Invented package names always get `guard`, however often they come back: attackers register the names that models repeat.

## How well it works

The report check reads English and Dutch with fixed rules. On its last claim set, frozen before the first run, it gave no false alarm on 12 correct statements. It flagged 4 of 13 wrong ones, returned 7 as "not judged", and missed 2 without a word. On an earlier set it did raise false alarms: 3 on 12.

So treat a clean result as "nothing found", not as proof, and read the `unchecked` list. When your agent passes its statements as typed claims, the wording and the language no longer matter; that mode has not been measured yet. All sets are synthetic and written by the maintainer. [Sets, first runs and method](docs/benchmarks.md).

## Compared with other tools

HalluciForge compares words, numbers, names and records. It does not understand meaning.

- [LettuceDetect](https://github.com/KRLabsOrg/LettuceDetect) uses trained models and can judge whether a paraphrase follows from a source. Use it when you need that and can run a model.
- [SigMap](https://github.com/manojmallick/sigmap) indexes the symbols of a codebase in 38 languages. Use it to look up code; feed its names to `hf_check_refs` if you like.
- [Desire Path](https://github.com/intigraph/desire-path) records failed tool calls through hooks and ranks them. Its log is a good source of misses for `hf_mine`.

[What the research says, with sources](docs/hard-problems.md)

## Designed for autonomous agent workflows

Autonomous worktrees are a first-class design target. HalluciForge helps agents turn speculative ideas into testable hypotheses, then carry evidence, counterevidence and unresolved questions between isolated worktrees. People can use the same local tools directly and inspect the same records. HalluciForge does not create or manage Git worktrees.

- **Discoverable tools with typed inputs.** Small tools have explicit input schemas, focused jobs, and a shared local core. An agent can choose one tool and pass predictable, structured results to the next step.
- **Inspectable handoffs.** Carry hypotheses, caller-supplied evidence, provenance, uncertainty, and explicit status labels in records a person or another agent can inspect. A citation or a reported result is not verification.
- **Bounded autonomy.** Agents can carry out permitted steps without a person shepherding every call. HalluciForge proposes tests and reports declared risks; it does not grant permission, run experiments, or publish. Execution stays within the host’s configured boundaries.

## Hypothesis dossiers
The tools in this section share one core with the checks above, across SDK, CLI and MCP. The caller (human or AI) supplies observations, hypotheses and measurements. The engine does not generate ideas with an embedded model or authenticate external sources. No credentials, network calls, automatic code execution or paid API.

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

Run the [synthetic SDK example](test/negative-control.test.mjs) from a checkout:

```sh
node --test test/negative-control.test.mjs
```

Before recording any reports, the example registers two criteria: save at least two reads on repeated keys and exactly zero on distinct keys. It measures savings as baseline count minus candidate count. A reported saving of one on the control gives `counterevidence_reported`, even when the main target passes. Check the starting state and counting method before attributing savings to the cache.

Each registration fingerprints one criterion. The caller supplies the timestamp and keeps the records; HalluciForge neither proves when registration occurred nor runs the experiment. Both outcomes are fictional and remain `verified: false`.

## Release and development status

**[Project website](https://laaielichter.github.io/HalluciForge/) · [npm versions](https://www.npmjs.com/package/halluciforge?activeTab=versions)**

| What are you checking? | Where to run the command | Command |
| --- | --- | --- |
| Version installed as a direct dependency | Your consuming project | `npm ls halluciforge --depth=0` |
| Versions published to npm | Anywhere with registry access | `npm view halluciforge versions --json` |
| Version declared by the source and exact commit | A clean, up-to-date checkout of `main` | `npm pkg get version` and `git rev-parse HEAD` |

The version in `package.json` can stay the same while `main` gains new features. A matching version number does not mean the published package includes those changes. When reporting a difference, include the installed version and the commit you compared it with.

Version 0.3.0 packages **21 tools**, including `hf_harvest`, `hf_epistemic_split`, `hf_source_ingest` and `hf_experiment_register`. Check the npm versions page for availability before installing. Use Node.js 22+:

```sh
npm install halluciforge@0.3.0
npx halluciforge tools
```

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

The [paired scorer](https://github.com/laaielichter/HalluciForge/pull/6) is an internal development helper on `main`, not an additional SDK, CLI or MCP tool. It does not establish model superiority. `hf_experiment_register` exposes the [experiment criteria digest](https://github.com/laaielichter/HalluciForge/pull/10) without establishing prior registration or authorizing runs. See the [research handoff](https://github.com/laaielichter/HalluciForge/pull/3) for development scope.


An opt-in `hf_provenance` link records the declared claim ID, source ID, relation, and exact excerpt. Identical assertions share one stable link ID and duplicates are collapsed; opposing or unknown relations remain separate. Link IDs fingerprint the assertion tuple, not the underlying source or claim content. The caller supplies links; the tool never infers, verifies, or authorizes them. Ordinary calls without `includeLinks` keep the existing response shape.

### When two reports disagree

Suppose a dispatch log says every parcel arrived before noon, but the receiving log puts the last delivery at 12:15. Keep both excerpts on the same claim. Label the dispatch report `supports` and the receiving report `contradicts`.

Run the [synthetic SDK example](test/conflicting-evidence.test.mjs) from a checkout:

```sh
node --test test/conflicting-evidence.test.mjs
```

With `includeLinks: true`, `hf_provenance` returns both relations in `links`. Follow each `sourceId` back to its excerpt to investigate the discrepancy. Both links remain `verified: false`, even when the reports come from different declared origins.

## Trust boundaries
See [the digest examples](https://github.com/laaielichter/HalluciForge/blob/main/docs/digests.md)
for byte identity and declared experiment criteria.

Reported support is not truth. Caller-supplied identity and source are not authenticated; distinct observer labels do not establish actual independence. Every assessment returns verified:false. No autonomous high-risk experiments. Use qualified review where necessary. Hypothesis comparison is only comparable under identical declared tests; it does not establish experimental comparability or novelty.

## Related projects
[Reverseport](https://github.com/laaielichter/Reverseport) and [Godotwright](https://github.com/laaielichter/Godotwright) are independent MIT projects and potential optional integration partners, not dependencies. No runtime integration has been verified.

## Roadmap
A measurement of typed claims with real agents, evaluation sets written by others, independent evidence adapters and authentication, qualitative evidence, and optional Reverseport/Godotwright adapters. Keep integrations optional and prove utility across domains before claiming improvement.

[Architecture map](docs/architecture.md) | [Research and design notes](docs/research.md) | [MIT](LICENSE)
