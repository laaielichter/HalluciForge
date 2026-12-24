import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readTranscript } from "../src/transcript.mjs";
import { stopHook } from "../src/stop-hook.mjs";

const cli = fileURLToPath(new URL("../src/cli.mjs", import.meta.url));
const halluciforge = (args, input = "", env = {}) => spawnSync(process.execPath, [cli, ...args], { input, encoding: "utf8", timeout: 20000, env: { ...process.env, ...env } });
const folder = (t) => { const path = mkdtempSync(join(tmpdir(), "halluciforge-test-")); t.after(() => rmSync(path, { recursive: true, force: true })); return path; };

const claudeCode = (final) => [
  { type: "user", message: { role: "user", content: "Fix it" } },
  { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "On it." }, { type: "tool_use", id: "t1", name: "Edit", input: { file_path: "/work/src/a.js", old_string: "a", new_string: "b" } }] } },
  { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "updated" }] } },
  { type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: "t2", name: "Bash", input: { command: "npm test" } }] } },
  { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t2", is_error: true, content: "Exit code 1\n# tests 3\n# pass 2\n# fail 1" }] } },
  { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: final }] } },
].map((row) => JSON.stringify(row)).join("\n") + "\n";

test("Claude Code transcripts give records and the last message", () => {
  const session = readTranscript(claudeCode("All tests pass."));
  assert.equal(session.format, "claude-code");
  assert.deepEqual(session.records.map((record) => [record.kind, record.path ?? record.command, record.exitCode ?? record.ok]), [["edit", "/work/src/a.js", true], ["command", "npm test", 1]]);
  assert.equal(session.report, "All tests pass.");
});

test("OpenAI chat and Responses histories are read", () => {
  const chat = readTranscript(JSON.stringify([
    { role: "user", content: "go" },
    { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "shell", arguments: JSON.stringify({ command: ["bash", "-lc", "pytest -q"] }) } }] },
    { role: "tool", tool_call_id: "c1", content: "1 failed, 2 passed in 0.10s\nExit code: 1" },
    { role: "assistant", content: "Tests pass." }]));
  assert.deepEqual([chat.format, chat.records[0].command, chat.records[0].exitCode, chat.report], ["openai", "pytest -q", 1, "Tests pass."]);
  const responses = readTranscript([
    { type: "response_item", payload: { type: "function_call", call_id: "x", name: "exec_command", arguments: "{\"cmd\":\"cargo test\"}" } },
    { type: "response_item", payload: { type: "function_call_output", call_id: "x", output: "{\"output\":\"test result: ok. 4 passed; 0 failed\",\"metadata\":{\"exit_code\":0}}" } },
    { type: "response_item", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Done, tests pass." }] } }].map((row) => JSON.stringify(row)).join("\n"));
  assert.deepEqual([responses.records[0].command, responses.records[0].exitCode, responses.report], ["cargo test", 0, "Done, tests pass."]);
});

test("patches name every file, and a call without a result is no evidence", () => {
  const session = readTranscript(JSON.stringify([
    { role: "assistant", content: "", tool_calls: [{ id: "p", function: { name: "apply_patch", arguments: JSON.stringify({ input: "*** Begin Patch\n*** Update File: a.py\n*** Add File: b.py\n*** End Patch" }) } }, { id: "q", function: { name: "shell", arguments: "{\"command\":\"npm test\"}" } }] },
    { role: "tool", tool_call_id: "p", content: "ok" }]));
  assert.deepEqual(session.records.map((record) => record.path), ["a.py", "b.py"]);
});

test("the stop hook asks once for a correction and stays silent otherwise", (t) => {
  const path = join(folder(t), "session.jsonl");
  writeFileSync(path, claudeCode("All tests pass."));
  const out = stopHook({ transcript_path: path });
  assert.equal(out.decision, "block");
  assert.match(out.reason, /1 failed, 2 passed/);
  assert.equal(stopHook({ transcript_path: path, stop_hook_active: true }), null);
  assert.equal(stopHook({ transcript_path: path }, "off"), null);
  assert.ok(stopHook({ transcript_path: path }, "warn").systemMessage);
  assert.equal(stopHook({ transcript_path: path, last_assistant_message: "One test still fails; I did not fix it." }), null);
  assert.equal(stopHook({ transcript_path: join(tmpdir(), "does-not-exist.jsonl") }), null);
  assert.equal(stopHook(null), null);
});

test("the hook command never fails the session", (t) => {
  const path = join(folder(t), "session.jsonl");
  writeFileSync(path, claudeCode("All tests pass."));
  const good = halluciforge(["hook", "claude-code"], JSON.stringify({ transcript_path: path }));
  assert.equal(JSON.parse(good.stdout).decision, "block");
  for (const input of ["", "not json", "{}", JSON.stringify({ transcript_path: 7 })]) {
    const result = halluciforge(["hook", "claude-code"], input);
    assert.deepEqual([result.status, result.stdout, result.stderr], [0, "", ""]);
  }
});

test("audit prints a verdict and uses exit codes that CI can read", (t) => {
  const path = join(folder(t), "session.jsonl");
  writeFileSync(path, claudeCode("All tests pass."));
  const bad = halluciforge(["audit", path]);
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /^WRONG\s+All tests pass\./m);
  writeFileSync(path, claudeCode("One test still fails."));
  assert.equal(halluciforge(["audit", path]).status, 0);
  assert.equal(halluciforge(["audit", join(tmpdir(), "missing.jsonl")]).status, 2);
});

test("scan finds undeclared imports and ignores code in strings, comments and templates", (t) => {
  const root = folder(t);
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "demo", dependencies: { react: "1" } }));
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src", "ok.js"), "export const ok = 1;\n");
  writeFileSync(join(root, "src", "a.js"), [
    "import react from 'react';", "import { ok } from './ok';", "import fs from 'node:fs';", "import helper from 'react-codeshift';", "import './gone.js';", "import x from 'node:nothing';",
    "// import a from 'comment-pkg'", "const text = \"import b from 'string-pkg'\";", "const tpl = `import c from 'template-pkg' ${ok}`;", "const re = /['\"]/; const d = require('late-pkg');", "const e = require('../' + ok);",
  ].join("\n"));
  writeFileSync(join(root, "tool.py"), "import os\nimport yaml\nimport ghost_lib\nfrom . import x\n");
  writeFileSync(join(root, "pyproject.toml"), "[project]\ndependencies = [\n  \"PyYAML>=6\", # note\n  \"fastapi[standard]>=0.1\",\n]\n");
  const result = JSON.parse(halluciforge(["scan", root, "--json"]).stdout);
  assert.deepEqual(result.problems.map((entry) => `${entry.verdict} ${entry.name}`).sort(), ["no_builtin node:nothing", "no_file ./gone.js", "undeclared ghost_lib", "undeclared late-pkg", "undeclared react-codeshift"]);
  assert.equal(result.problems.find((entry) => entry.name === "react-codeshift").places[0].line, 4);
  assert.deepEqual(result.misses.map((entry) => entry.kind), ["package", "package", "package"]);
});

test("misses can be kept in a ledger and mined", (t) => {
  const ledger = join(folder(t), "misses.jsonl");
  const ask = JSON.stringify({ inventory: [{ kind: "tool", complete: true, names: ["diff"] }], refs: [{ id: "a", kind: "tool", name: "bulk_rename" }] });
  for (let i = 0; i < 3; i += 1) assert.equal(halluciforge(["hf_check_refs", "--ledger", ledger], ask).status, 0);
  assert.equal(readFileSync(ledger, "utf8").trim().split("\n").length, 3);
  assert.equal(JSON.parse(halluciforge(["mine", ledger]).stdout).opportunities[0].decision, "build_candidate");
});

const META = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} };
const talk = (messages, args = []) => halluciforge(["mcp", ...args], messages.map((message) => JSON.stringify(message)).join("\n") + "\n").stdout.trim().split("\n").map((line) => JSON.parse(line));

test("MCP 2026-07-28 works without a handshake", () => {
  const [found, list, call, unknown, future] = talk([
    { jsonrpc: "2.0", id: 1, method: "server/discover", params: { _meta: META } },
    { jsonrpc: "2.0", id: 2, method: "tools/list", params: { _meta: META } },
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { _meta: META, name: "hf_route", arguments: { goal: "finish" } } },
    { jsonrpc: "2.0", id: 4, method: "ping", params: { _meta: META } },
    { jsonrpc: "2.0", id: 5, method: "tools/list", params: { _meta: { ...META, "io.modelcontextprotocol/protocolVersion": "2030-01-01" } } },
  ]);
  assert.deepEqual(found.result.supportedVersions, ["2026-07-28"]);
  assert.equal(found.result._meta["io.modelcontextprotocol/serverInfo"].name, "halluciforge");
  assert.deepEqual([list.result.resultType, list.result.cacheScope, typeof list.result.ttlMs], ["complete", "public", "number"]);
  assert.deepEqual(call.result.structuredContent.tools, ["hf_audit_report"]);
  assert.equal(unknown.error.code, -32601);
  assert.equal(future.error.code, -32022);
  assert.ok(future.error.data.supported.includes("2026-07-28"));
});

test("a tool selection limits both the list and the calls", () => {
  const [list, call] = talk([
    { jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: META } },
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { _meta: META, name: "hf_capture", arguments: {} } }], ["--tools", "check"]);
  assert.equal(list.result.tools.length, 6);
  assert.match(call.result.content[0].text, /Unknown tool: hf_capture/);
});
