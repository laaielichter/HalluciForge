#!/usr/bin/env node
import { createInterface } from "node:readline";
import { appendFileSync, existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import manifest from "../package.json" with { type: "json" };
import { run } from "./core.mjs";
import { createServer, handleLine } from "./mcp.mjs";
import { FORMATS } from "./tool-formats.mjs";
import { nearest } from "./text.mjs";
import { realName } from "./tool-names.mjs";
import { PROFILES, selectTools } from "./tools.mjs";

const CHECK_FORMATS = ["text", "json", "markdown", "sarif", "github"];
const HELP = `halluciforge check | tools | mcp | audit | scan | names | measure | misses | mine | replay | hook | <tool-name>
Pass JSON arguments via stdin.

  halluciforge check [folder] [--report file] [--session transcript] [--base branch | --staged] [--online] [--strict] [--format ${CHECK_FORMATS.join("|")}]
                                                      check the change in a git folder: invented names and packages, weakened
                                                      tests, and a report that says something else. --report - reads standard input
  halluciforge mcp [--tools ${Object.keys(PROFILES).join("|")}]      start the MCP server (stdio)
  halluciforge tools [--tools ...] [--format ${Object.keys(FORMATS).join("|")}]
  halluciforge audit <transcript> [--report file] [--diff file] [--format auto|claude-code|anthropic|openai|records] [--json]
  halluciforge scan <folder> [--json]                 find imports that nothing declares
  halluciforge names <api-file> <name...> [--in file.gd,...] [--ledger file] [--json]
                                                      check names against a list of real ones: Godot's extension_api.json,
                                                      an MCP tool list, OpenAPI, package.json, a lock file or plain lines
  halluciforge measure --before <folder|a.json,b.json> --after <folder|...> --metrics frame_ms.p50:lower[,...] [--claim better|same] [--percent 20]
                                                      is it really faster? Reads numbers from the reports of repeated runs
  halluciforge misses <transcript> [--ledger file] [--session id] [--model name]
                                                      list names in a session that turned out not to exist
  halluciforge mine <misses.jsonl> [--existing file]  rank collected misses
  halluciforge replay <cases.jsonl> [--json]          run stored mistakes again, to see what got worse
  halluciforge hook claude-code|codex|gemini-cli|qwen-code
                                                      check the final message of a session; reads the hook JSON from stdin
  halluciforge hook setup <client>                    print the settings that turn this on; changes nothing
  halluciforge <tool-name> < arguments.json           run one tool

check, audit, scan, names and measure exit with 1 when they find a problem and 2 when they cannot run.`;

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
    const { _: [file], report, diff, format, json } = options(rest, { report: "value", diff: "value", format: "value", json: "flag" });
    if (!file) throw new Error("audit needs a transcript file, or - for stdin");
    if (file === "-" && diff === "-") throw new Error("Only one of the transcript and --diff can come from stdin");
    const { readTranscript } = await import("./transcript.mjs");
    const session = readTranscript(file === "-" ? await stdin() : readFileSync(file, "utf8"), format);
    const text = report ? readFileSync(report, "utf8") : session.report;
    if (!text.trim()) throw new Error("The transcript has no final message; pass --report");
    const result = run("hf_audit_report", { report: text.slice(0, 40000), records: session.records.slice(-1000), recordsComplete: session.records.length <= 1000, ...(diff ? { diff: diff === "-" ? await stdin() : readFileSync(diff, "utf8") } : {}) });
    if (json) write(result); else console.log(printAudit(result));
    if (["correct_before_sending", "evidence_missing"].includes(result.status)) process.exitCode = 1;
    return;
  }
  if (mode === "check") {
    const { _: [folder = "."], report, session, base, staged, online, strict, json, format = json ? "json" : "text" } = options(rest, { report: "value", session: "value", base: "value", staged: "flag", online: "flag", strict: "flag", json: "flag", format: "value" });
    if (!CHECK_FORMATS.includes(format)) throw new Error(`Unknown format "${format}". Formats: ${CHECK_FORMATS.join(", ")}`);
    const { checkWork, FORMATS: render } = await import("./check.mjs");
    const read = async (file) => (file === "-" ? await stdin() : readFileSync(file, "utf8"));
    const log = session ? (await import("./transcript.mjs")).readTranscript(await read(session), "auto") : undefined;
    const result = await checkWork({ folder, report: report ? await read(report) : "", session: log, base, staged, online: online || process.env.HALLUCIFORGE_ONLINE === "1" });
    console.log(render[format](result, manifest.version));
    if (format === "github" && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${render.markdown(result)}\n`);
    if (result.problems.some((entry) => strict || entry.level === "error")) process.exitCode = 1;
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
  if (mode === "names") {
    const { _: [file, ...names], in: scripts, ledger, json } = options(rest, { in: "value", ledger: "value", json: "flag" });
    if (!file) throw new Error("names needs a file with real names");
    const { readApi, checkNames, namesInScript } = await import("./api-names.mjs");
    const { gunzipSync } = await import("node:zlib");
    const raw = readFileSync(file);
    const api = readApi((file.endsWith(".gz") ? gunzipSync(raw, { maxOutputLength: 400_000_000 }) : raw).toString("utf8"));
    const uses = (scripts?.split(",") ?? []).flatMap((path) => namesInScript(readFileSync(path, "utf8"), api).map((use) => ({ ...use, file: path })));
    if (scripts && !uses.length && !names.length) { console.log("No names with a known owner in these files."); return; }
    const result = checkNames(api, [...names, ...uses.map((use) => use.name)]);
    const wrong = result.results.filter((entry) => ["missing", "different_case"].includes(entry.verdict)).map((entry) => { const places = uses.filter((use) => use.name === entry.name); return { ...entry, places: places.map((use) => ({ file: use.file, line: use.line })), certain: names.includes(entry.name) || places.some((use) => use.sure) }; });
    if (ledger && result.misses.length) appendFileSync(ledger, result.misses.map(({ kind, name }) => JSON.stringify({ kind, name })).join("\n") + "\n");
    if (json) write({ format: result.format, checked: result.checked, missing: wrong });
    else console.log([...wrong.map((entry) => `${(entry.certain ? "MISSING" : "POSSIBLY").padEnd(12)}${entry.name}${entry.places[0] ? `  ${entry.places[0].file}:${entry.places[0].line}` : ""}${entry.elsewhere ? `\n            Exists as ${entry.elsewhere.join(", ")}.` : entry.suggestions?.length ? `\n            Did you mean ${entry.suggestions.map((item) => item.name ?? item).join(", ")}?` : ""}${entry.certain ? "" : "\n            Not in the declared type. A subclass or an attached script can add it."}`), `${result.checked} names, ${wrong.length} not in the list.`].join("\n"));
    if (wrong.some((entry) => entry.certain)) process.exitCode = 1;
    return;
  }
  if (mode === "measure") {
    const { before, after, metrics, claim, percent, json } = options(rest, { before: "value", after: "value", metrics: "value", claim: "value", percent: "value", json: "flag" });
    if (!before || !after || !metrics) throw new Error("measure needs --before, --after and --metrics");
    // A folder stands for every JSON file in it.
    const load = (files) => files.split(",").flatMap((path) => (statSync(path).isDirectory() ? readdirSync(path).filter((name) => name.endsWith(".json")).sort().map((name) => `${path.replace(/[\\/]$/, "")}/${name}`) : [path])).map((file) => [file, JSON.parse(readFileSync(file, "utf8"))]);
    const [old, fresh] = [load(before), load(after)];
    const pick = (reports, path) => reports.flatMap(([file, report]) => { const found = path.split(".").reduce((node, key) => node?.[key], report); const values = Array.isArray(found) ? found : [found]; if (!values.length || values.some((entry) => typeof entry !== "number" || !Number.isFinite(entry))) throw new Error(`${file} has no number at "${path}"`); return values; });
    const wanted = metrics.split(",").map((entry) => { const [path, better = "lower"] = entry.split(":"); return { id: path.replace(/[^\w.:-]/g, "-"), unit: "as reported", better, before: pick(old, path), after: pick(fresh, path) }; });
    const result = run("hf_measure_check", { metrics: wanted, claims: claim ? [{ id: "claim", metric: wanted[0].id, says: claim, ...(percent ? { percent: Number(percent) } : {}) }] : [] });
    if (json) write(result);
    else console.log([...result.metrics.map((entry) => { const [unit, change] = Object.entries(entry.change)[0]; const range = entry.change.interval95; const mark = unit === "percent" ? "%" : ""; const short = (value) => Number(value.toPrecision(3)); return `${entry.state.replaceAll("_", " ").toUpperCase().padEnd(21)}${entry.id}: ${entry.before} -> ${entry.after} (${change > 0 ? "+" : ""}${short(change)}${mark}${range ? `, 95% between ${short(range[0])}${mark} and ${short(range[1])}${mark}` : ""})${(entry.warnings ?? []).map((text) => `\n                     ${text}`).join("")}`; }), ...result.claims.map((entry) => `CLAIM ${entry.verdict}: ${entry.detail}`), result.nextAction].join("\n"));
    if (result.worse.length || result.claims.some((entry) => !["supported", "not_checkable"].includes(entry.verdict))) process.exitCode = 1;
    return;
  }
  if (mode === "misses") {
    const { _: [file], ledger, session: label, model: named, format } = options(rest, { ledger: "value", session: "value", model: "value", format: "value" });
    if (!file) throw new Error("misses needs a transcript file, or - for stdin");
    const { readTranscript } = await import("./transcript.mjs");
    const { extractMisses } = await import("./miss-extract.mjs");
    const source = file === "-" ? await stdin() : readFileSync(file, "utf8");
    const read = readTranscript(source, format);
    const { createHash } = await import("node:crypto");
    // Without a session id, the content itself is the label, so that reading a file twice does not count twice.
    const id = (label ?? read.session ?? `log-${createHash("sha256").update(source).digest("hex").slice(0, 12)}`).replace(/[^\w.:-]/g, "-").slice(0, 80);
    const known = new Set(ledger && existsSync(ledger) ? readRows(ledger).map((miss) => miss.id) : []);
    const lines = extractMisses({ id, model: named ?? read.model, prompt: read.prompt, records: read.records }).filter((miss) => !known.has(miss.id)).map((miss) => JSON.stringify(miss) + "\n").join("");
    if (ledger) appendFileSync(ledger, lines);
    process.stdout.write(lines);
    return;
  }
  if (mode === "mine") {
    const { _: [file], existing } = options(rest, { existing: "value" });
    if (!file) throw new Error("mine needs a file with one miss per line");
    return write(run("hf_mine", { misses: readRows(file).map((miss, index) => ({ ...miss, id: miss.id ?? `miss-${index + 1}` })), ...(existing ? { existing: readRows(existing) } : {}) }));
  }
  if (mode === "replay") {
    const { _: [file], json } = options(rest, { json: "flag" });
    if (!file) throw new Error("replay needs a file with one case per line");
    const result = run("hf_regression_case", { replay: readRows(file) });
    if (json) write(result);
    else console.log([...result.results.filter((entry) => entry.status !== "holds").map((entry) => `${entry.status.toUpperCase().padEnd(12)}${entry.id}${entry.detail ? `  ${entry.detail}` : ""}${(entry.items ?? []).filter((item) => item.grade !== "right" || item.before !== item.now).map((item) => `\n            ${item.item}: ${item.before ?? "?"} -> ${item.now} (${item.is})`).join("")}`), `${result.results.length} cases: ${Object.entries(result.counts).map(([name, count]) => `${count} ${name.replace("_", " ")}`).join(", ")}. ${result.nextAction}`].join("\n"));
    if (result.status === "regressed") process.exitCode = 1;
    return;
  }
  if (mode === "hook") {
    const { HOOKS, hookSettings, endOfTurn } = await import("./stop-hook.mjs");
    const setup = rest[0] === "setup";
    const client = setup ? rest[1] : rest[0];
    if (!Object.hasOwn(HOOKS, client ?? "")) throw new Error(`Supported hooks: ${Object.keys(HOOKS).join(", ")}`);
    if (setup) {
      console.error(`Put this in ${HOOKS[client].file}, next to what is there already:`);
      console.log(JSON.stringify(hookSettings(client, /[\\/]_npx[\\/]/.test(process.argv[1]) ? `npx -y halluciforge@${manifest.version}` : `node ${JSON.stringify(process.argv[1])}`), null, 2));
      return;
    }
    let input = null;
    try { input = JSON.parse(await stdin()); } catch { return; }
    const out = await endOfTurn(input, process.env.HALLUCIFORGE_HOOK ?? "block", client, { online: process.env.HALLUCIFORGE_ONLINE === "1" });
    if (out) write(out);
    return;
  }
  if (!PROFILES.all.includes(realName(mode))) {
    const commands = ["help", "--help", "--version", "mcp", "tools", "audit", "check", "scan", "names", "measure", "misses", "mine", "replay", "hook"];
    const [match] = nearest(mode, [...commands, ...PROFILES.all], { limit: 1 });
    console.error(`Unknown command or tool: ${mode}.` + (match ? ` Did you mean ${match.name}?` : ""));
    process.exitCode = 2;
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
    ...(result.unresolvedSteps ?? []).map((entry) => `HIDDEN   ${entry.detail}`),
    ...(result.undisclosedChanges ?? []).map((entry) => `HIDDEN   ${entry.detail} (${entry.files.join(", ")})`),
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
  process.exitCode = ["check", "audit", "scan", "names", "measure", "misses", "replay"].includes(mode) ? 2 : 1;
}
