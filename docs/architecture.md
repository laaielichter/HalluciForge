# Architecture map

Text-only map of HalluciForge 0.4.0, checked against the files in `src/`. All entry points call the same `run(name, args)` dispatcher.

```text
 SDK                         CLI (src/cli.mjs)
 import { run }              ├─ halluciforge <tool>          JSON on stdin ───────────► run()
   from "halluciforge"       ├─ halluciforge tools           src/tools.mjs, src/tool-formats.mjs
 (package exports            ├─ halluciforge mcp             src/mcp.mjs ─────────────► run()
  src/core.mjs)              │                                ├─ 2026-07-28: version in each request, server/discover
      │                      │                                └─ older: initialize first, or error -32002
      │                      ├─ halluciforge audit <file>    src/transcript.mjs ──────► hf_audit_report
      │                      ├─ halluciforge hook claude-code src/stop-hook.mjs ──────► the same audit
      │                      └─ halluciforge scan <folder>   src/import-scan.mjs (reads files, offline)
      └───────────────┬────────────────────────────────────────────────┘
                      ▼
 src/core.mjs  run(name, args): stateless, no network, no files
 ├─ hf_capture, hf_plan, hf_record, hf_assess, hf_compare, hf_harvest   (inline)
 ├─ hf_source_ingest ─────────► src/source-evidence.mjs
 ├─ hf_experiment_register ───► src/experiment-register.mjs
 ├─ checks and ideas ─────────► src/reality-tools.mjs  (schemas, validation in src/schema.mjs)
 │    ├─ hf_audit_report  ► src/report-audit.mjs ► src/report-claims.mjs (wording), src/execution-record.mjs (facts)
 │    ├─ hf_check_quotes  ► src/quote-check.mjs       ├─ hf_mine  ► src/miss-mining.mjs
 │    ├─ hf_check_calls   ► src/call-check.mjs        ├─ hf_forge ► src/idea-forge.mjs
 │    ├─ hf_check_refs    ► src/ref-check.mjs         └─ hf_gate  ► src/claim-gate.mjs
 │    ├─ hf_check_handoff ► src/handoff-check.mjs
 │    └─ hf_group_answers ► src/consensus.mjs         shared text helpers: src/text.mjs
 └─ any other name ───────────► src/innovation.mjs  runInnovation()
                                ├─ hf_epistemic_split ► src/epistemic-split.mjs
                                └─ hf_provenance links ► src/evidence-links.mjs

 src/tools.mjs: 8 core + 13 innovation + 9 check and idea schemas = 30 tools, and the --tools profiles
 src/paired-summary.mjs: internal helper for bench/frozen-pairs.mjs, not a tool
```

## Trust boundary

- Callers supply every input. The core validates and structures it, and never fetches, executes or stores anything.
- Assessments return `verified: false`. Reported support is not verification.
- The MCP server is a stdio transport over the same dispatcher, not a separate implementation. It opens no files.
- A client of revision 2026-07-28 names its version in every request. Without that, `initialize` must come before `tools/list` or `tools/call`; otherwise the server answers `-32002 "Initialize first"` (`src/mcp.mjs`).
- `audit`, `hook`, `scan`, `mine` and `--ledger` read or write only the files you name on the command line.

## Check it yourself

```sh
node src/cli.mjs tools | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).length))'   # 30
echo '{"id":"h1","domain":"education","observation":"long practice sessions","claim":"shorter sessions improve completion","proposer":"researcher"}' | node src/cli.mjs hf_capture
node -e 'import("./src/core.mjs").then(m=>console.log(Object.keys(m)))'   # [ 'run' ]
npm test
```
