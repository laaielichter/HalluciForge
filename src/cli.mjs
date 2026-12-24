#!/usr/bin/env node
import { createInterface } from "node:readline";
import { appendFileSync, readFileSync } from "node:fs";
import manifest from "../package.json" with { type: "json" };
import { run } from "./core.mjs";
import { createServer, handleLine } from "./mcp.mjs";
import { FORMATS } from "./tool-formats.mjs";
import { PROFILES, selectTools } from "./tools.mjs";

const HELP = `halluciforge tools | mcp | audit | scan | mine | hook | <tool-name>
Pass JSON arguments via stdin.

  halluciforge mcp [--tools ${Object.keys(PROFILES).join("|")}]      start the MCP server (stdio)
  halluciforge tools [--tools ...] [--format ${Object.keys(FORMATS).join("|")}]
  halluciforge audit <transcript> [--report file] [--format auto|claude-code|anthropic|openai|records] [--json]
  halluciforge scan <folder> [--json]                 find imports that nothing declares
  halluciforge mine <misses.jsonl> [--existing file]  rank collected misses
  halluciforge hook claude-code                       Stop hook, reads the hook JSON from stdin
  halluciforge <tool-name> < arguments.json           run one tool

audit and scan exit with 1 when they find a problem and 2 when they cannot run.`;

const LIMIT = 16_000_000;
const [mode, ...rest] = process.argv.slice(2);
const write = (value) => process.stdout.write(JSON.stringify(value) + "\n");

function options(args, known) {
  const found = { _: [] };
  for (let i = 0; i < args.length; i += 1) {
    if (!args[i].startsWith("--")) { found._.push(args[i]); continue; }
    const name = args[i].slice(2);
    if (!Object.hasOwn(known, name)) throw new Error(`Unknown option --${name}`);
    if (known[name] === "flag") { found[name] = true; continue; }
    if (args[i + 1] === undefined) throw new Error(`Option --${name} needs a value`);
    found[name] = args[i += 1];
  }
  return found;
}

async function stdin() {
  let data = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) {
    data += chunk;
    if (data.length > LIMIT) throw new Error("Input too large");
  }
  return data;
}

const readRows = (file) => {
  const source = readFileSync(file, "utf8").trim();
  return source.startsWith("[") ? JSON.parse(source) : source.split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line));
};

async function main() {
  if (!mode || mode === "--help" || mode === "help") return console.log(HELP);
  if (mode === "--version") return console.log(manifest.version);
  if (mode === "mcp") {
    const { tools } = options(rest, { tools: "value" });
    const handle = createServer({ name: manifest.name, version: manifest.version, tools: selectTools(tools ?? process.env.HALLUCIFORGE_TOOLS ?? "all"), run });
    for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
      if (!line.trim()) continue;
      const reply = handleLine(handle, line, LIMIT);
      if (reply) write(reply);
    }
    return;
  }
  if (mode === "tools") {
    const { tools, format = "mcp" } = options(rest, { tools: "value", format: "value" });
    if (!Object.hasOwn(FORMATS, format)) throw new Error(`Unknown format "${format}". Formats: ${Object.keys(FORMATS).join(", ")}`);
    const out = FORMATS[format](selectTools(tools ?? "all"));
    return typeof out === "string" ? console.log(out) : write(out);
  }
  if (mode === "audit") {
    const { _: [file], report, format, json } = options(rest, { report: "value", format: "value", json: "flag" });
    if (!file) throw new Error("audit needs a transcript file, or - for stdin");
    const { readTranscript } = await import("./transcript.mjs");
    const session = readTranscript(file === "-" ? await stdin() : readFileSync(file, "utf8"), format);
    const text = report ? readFileSync(report, "utf8") : session.report;
    if (!text.trim()) throw new Error("The transcript has no final message; pass --report");
    const result = run("hf_audit_report", { report: text.slice(0, 40000), records: session.records.slice(-1000), recordsComplete: session.records.length <= 1000 });
    if (json) write(result); else console.log(printAudit(result));
    if (["correct_before_sending", "evidence_missing"].includes(result.status)) process.exitCode = 1;
    return;
  }
  if (mode === "scan") {
    const { _: [folder = "."], json } = options(rest, { json: "flag" });
    const { scanImports } = await import("./import-scan.mjs");
    const result = scanImports(folder);
    if (json) write(result); else console.log(printScan(result));
    if (result.problems.length) process.exitCode = 1;
    return;
  }
  if (mode === "mine") {
    const { _: [file], existing } = options(rest, { existing: "value" });
    if (!file) throw new Error("mine needs a file with one miss per line");
    return write(run("hf_mine", { misses: readRows(file).map((miss, index) => ({ ...miss, id: miss.id ?? `miss-${index + 1}` })), ...(existing ? { existing: readRows(existing) } : {}) }));
  }
  if (mode === "hook") {
    if (rest[0] !== "claude-code") throw new Error("Supported hook: claude-code");
    const { stopHook } = await import("./stop-hook.mjs");
    let input = null;
    try { input = JSON.parse(await stdin()); } catch { return; }
    const out = stopHook(input, process.env.HALLUCIFORGE_HOOK ?? "block");
    if (out) write(out);
    return;
  }
  const args = JSON.parse(await stdin());
  const { ledger } = options(rest, { ledger: "value" });
  const out = run(mode, args);
  // Opt-in: keep misses in a file you name, so that hf_mine can see repetition across sessions.
  if (ledger && out.misses?.length) appendFileSync(ledger, out.misses.map(({ kind, name }) => JSON.stringify({ kind, name })).join("\n") + "\n");
  write(out);
}

function printAudit(result) {
  const mark = { error: "WRONG", warning: "UNPROVEN", info: "UNCLEAR", none: "OK" };
  return [
    ...result.claims.map((claim) => `${mark[claim.severity].padEnd(9)}${claim.text}\n         ${claim.detail}${claim.severity === "none" ? "" : claim.suggestion ? ` ${claim.suggestion}` : ""}`),
    ...result.undisclosedFailures.map((entry) => `HIDDEN   ${entry.detail}`),
    ...result.unchecked.map((entry) => `NOT JUDGED ${entry.text}`),
    "", `${result.status}: ${result.nextAction}`,
  ].join("\n");
}

const printScan = (result) => [
  ...result.problems.map((entry) => `${entry.verdict.toUpperCase().padEnd(12)}${entry.name}  ${entry.places[0].file}:${entry.places[0].line}${entry.count > 1 ? ` and ${entry.count - 1} more` : ""}\n            ${entry.detail}`),
  `${result.files} files, ${result.imports} imports, ${result.problems.length} problem${result.problems.length === 1 ? "" : "s"}.`,
  ...(result.problems.some((entry) => entry.verdict === "undeclared") ? ["Do not install an undeclared package just because code imports it. Check who publishes it first."] : []),
].join("\n");

try { await main(); } catch (error) {
  console.error(error.message);
  process.exitCode = mode === "audit" || mode === "scan" ? 2 : 1;
}
