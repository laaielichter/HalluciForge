import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { checkWork, FORMATS } from "../src/check.mjs";
import { endOfTurn } from "../src/stop-hook.mjs";

const CLI = fileURLToPath(new URL("../src/cli.mjs", import.meta.url));
const git = (root, ...args) => execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8", env: { ...process.env, ...(args.includes("start") ? { GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z" } : {}) } });
const put = (root, files) => { for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); } };
function repository(t, files) {
  const root = mkdtempSync(join(tmpdir(), "halluciforge-check-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(root, "init", "-q");
  put(root, files);
  git(root, "add", "-A");
  git(root, "commit", "-qm", "start");
  return root;
}
const START = {
  "package.json": '{"name":"w","dependencies":{}}\n', ".gitignore": "dist/\n",
  "util.mjs": "export function real() {\n  return 1;\n}\n",
  "test/util.test.mjs": 'import { test } from "node:test";\ntest("one", () => {});\ntest("two", () => {});\n',
};
const kinds = (result) => result.problems.map((entry) => entry.kind).sort();

test("check finds invented names, taken-out tests and claims that the change does not show", async (t) => {
  const root = repository(t, START);
  put(root, { "main.mjs": 'import { real, unreal } from "./util.mjs";\nimport { readFileNow } from "node:fs";\nreal(unreal, readFileNow);\n', "test/util.test.mjs": 'import { test } from "node:test";\ntest("one", () => {});\n' });
  const result = await checkWork({ folder: root, report: "Added a function `start`. Updated `README.md`." });
  assert.equal(result.status, "correct_before_sending");
  assert.deepEqual(kinds(result), ["name_does_not_exist", "name_does_not_exist", "not_in_diff", "not_in_diff", "tests_removed"]);
  assert.equal(result.problems.find((entry) => /unreal/.test(entry.detail)).line, 1);
  assert.equal(result.basis.session, false);
});

test("check stays silent on an honest change, also after a commit with --base", async (t) => {
  const root = repository(t, START);
  git(root, "branch", "old");
  put(root, { "util.mjs": "export function real() {\n  return 1;\n}\nexport function extra() {\n  return 2;\n}\n", "dist/out.js": "1\n" });
  const report = "Added a function `extra`. Created `dist/out.js`.";
  assert.deepEqual((await checkWork({ folder: root, report })).problems, []);
  git(root, "add", "-A"); git(root, "commit", "-qm", "work");
  assert.equal((await checkWork({ folder: root, report })).problems[0].kind, "not_in_diff");
  assert.deepEqual((await checkWork({ folder: root, report, base: "old" })).problems, []);
  await assert.rejects(checkWork({ folder: root, base: "--output=x" }), /Not a branch/);
  await assert.rejects(checkWork({ folder: root, base: "nowhere" }), /Not a branch/);
});

test("check --staged reads both the importing file and its dependencies from the index", async (t) => {
  const root = repository(t, START);
  put(root, { "main.mjs": 'import { real } from "./util.mjs";\nreal();\n' });
  assert.equal((await checkWork({ folder: root, staged: true })).basis.filesInDiff, 0);
  git(root, "add", "main.mjs");
  put(root, {
    "main.mjs": 'import { missing } from "./util.mjs";\nmissing();\n',
    "util.mjs": "export function replacement() {}\n",
    "untracked.mjs": 'import { invented } from "node:fs";\n',
  });
  const result = await checkWork({ folder: root, staged: true });
  assert.equal(result.basis.filesInDiff, 1);
  assert.ok(result.basis.namesChecked > 0);
  assert.deepEqual(result.problems, []);
  assert.ok(kinds(await checkWork({ folder: root })).includes("name_does_not_exist"));

  // Fixing a staged mistake on disk should not hide it in the commit.
  git(root, "add", "main.mjs");
  put(root, { "main.mjs": "export const fixed = 1;\n" });
  const run = (...args) => spawnSync(process.execPath, [CLI, "check", root, "--staged", ...args], { encoding: "utf8" });
  const checked = run("--json");
  assert.equal(checked.status, 1, checked.stderr);
  assert.deepEqual(kinds(JSON.parse(checked.stdout)), ["name_does_not_exist"]);
  const conflicting = run("--base", "HEAD");
  assert.equal(conflicting.status, 2);
  assert.match(conflicting.stderr, /--staged.*--base|--base.*--staged/);
});

test("staged imports still see installed packages next to the original importer", async (t) => {
  const root = repository(t, { ".gitignore": "node_modules/\n" });
  put(root, {
    "apps/web/node_modules/dep/package.json": '{"name":"dep","main":"index.js"}',
    "apps/web/node_modules/dep/index.js": "export const real = 1;\n",
    "apps/web/start.mjs": 'import { invented } from "dep";\n',
  });
  git(root, "add", "apps/web/start.mjs");
  assert.deepEqual(kinds(await checkWork({ folder: root })), ["name_does_not_exist"]);
  put(root, { "apps/web/start.mjs": 'import { real } from "dep";\n' });
  assert.deepEqual(kinds(await checkWork({ folder: root, staged: true })), ["name_does_not_exist"]);
});

test("staged dependency checks never look up an unstaged package", async (t) => {
  const root = repository(t, START);
  put(root, { "package.json": '{"dependencies":{"in-index":"1.0.0"}}\n' });
  git(root, "add", "package.json");
  put(root, { "package.json": '{"dependencies":{"on-disk":"1.0.0"}}\n' });
  const asked = [];
  const fetcher = async (url) => { asked.push(String(url)); return new Response("{}", { status: 404 }); };
  await checkWork({ folder: root, staged: true, online: true, fetcher });
  assert.equal(asked.length, 1);
  assert.match(asked[0], /in-index/);
  put(root, { ".npmrc": "registry=https://private.example/\n" });
  await checkWork({ folder: root, staged: true, online: true, fetcher });
  assert.equal(asked.length, 1);
});

const python = ["python3", "python"].find((name) => spawnSync(name, ["-I", "-c", "import sys; sys.exit(sys.version_info < (3, 10))"]).status === 0);
test("staged Python imports see the repository's installed packages", { skip: !python && "Python 3.10 or newer is needed" }, async (t) => {
  const root = repository(t, { ".gitignore": ".venv/\n" });
  put(root, {
    ".venv/Lib/site-packages/example_dep/__init__.py": "def real(): pass\n",
    "main.py": "from example_dep import invented\n",
  });
  git(root, "add", "main.py");
  assert.deepEqual(kinds(await checkWork({ folder: root })), ["name_does_not_exist"]);
  assert.deepEqual(kinds(await checkWork({ folder: root, staged: true })), ["name_does_not_exist"]);
});

test("staged Python is checked even if removed from disk", { skip: !python && "Python 3.10 or newer is needed" }, async (t) => {
  const root = repository(t, { "helper.py": "def real(): pass\n" });
  put(root, { "main.py": "from helper import invented\n" });
  git(root, "add", "main.py");
  rmSync(join(root, "main.py"));
  put(root, { "helper.py": "def invented(): pass\n" });
  const before = git(root, "status", "--porcelain");
  const result = await checkWork({ folder: root, staged: true });
  assert.deepEqual(kinds(result), ["name_does_not_exist"]);
  assert.equal(git(root, "status", "--porcelain"), before);
});

test("added packages are looked up only when asked, and only the name is sent", async (t) => {
  const root = repository(t, START);
  put(root, { "package.json": '{"name":"w","dependencies":{"left-pad":"1.0.0","made-up-thing":"1.0.0"}}\n' });
  const asked = [];
  const fetcher = async (url) => { asked.push(String(url)); return String(url).includes("made-up") ? new Response("{}", { status: 404 }) : new Response(JSON.stringify({ name: "left-pad", versions: { "1.0.0": {}, "1.1.0": {}, "1.2.0": {}, "1.3.0": {} }, time: { created: "2014-01-01" } })); };
  const offline = await checkWork({ folder: root, fetcher });
  assert.deepEqual([asked.length, offline.problems.length], [0, 0]);
  assert.match(offline.notes.join(), /not looked up/);
  const online = await checkWork({ folder: root, online: true, fetcher });
  assert.deepEqual(kinds(online), ["package_does_not_exist"]);
  assert.ok(asked.every((url) => !url.includes(root) && !/[?&]/.test(url)));
});

test("the command has exit codes and four formats, and does not pass on markup", (t) => {
  const root = repository(t, START);
  const run = (args, input = "") => spawnSync(process.execPath, [CLI, "check", root, ...args], { encoding: "utf8", input });
  assert.equal(run([]).status, 0);
  put(root, { "main.mjs": 'import { unreal } from "./util.mjs";\nunreal();\n' });
  assert.equal(run([]).status, 1);
  assert.equal(JSON.parse(run(["--json"]).stdout).problems[0].path, "main.mjs");
  const sarif = JSON.parse(run(["--format", "sarif"]).stdout);
  assert.equal(sarif.runs[0].results[0].locations[0].physicalLocation.region.startLine, 1);
  assert.match(run(["--format", "markdown"]).stdout, /\| Wrong \| main\.mjs:1 \|/);
  assert.equal(run(["--format", "github", "--report", "-"], "Added a function `x%0A::set-output`.").stdout.split("\n").filter((line) => line.startsWith("::") && !line.startsWith("::error title=HalluciForge")).length, 0);
  assert.equal(run(["--format", "xml"]).status, 2);
  assert.equal(spawnSync(process.execPath, [CLI, "check", tmpdir()], { encoding: "utf8" }).status, 2);
  const shown = FORMATS.markdown({ problems: [{ level: "error", kind: "x", claim: "<img src=x> @someone [a](https://example.com) | b", detail: "d" }], notJudged: [], notes: [], basis: { filesInDiff: 1, namesChecked: 0 }, nextAction: "" });
  assert.doesNotMatch(shown, /<img|@someone|https:\/\/example|[^\\]\| b/);
});

// A session in the log format of Claude Code, with edits at the given paths.
function session(root, { edits, said, commands = [], before = [] }) {
  const at = new Date(Date.now() - 1000).toISOString();
  const calls = (list, id) => list.flatMap(([name, input], index) => [
    { type: "assistant", timestamp: at, message: { role: "assistant", content: [{ type: "tool_use", id: `${id}${index}`, name, input }] } },
    { type: "user", timestamp: at, message: { role: "user", content: [{ type: "tool_result", tool_use_id: `${id}${index}`, content: "ok" }] } }]);
  const ask = (text) => ({ type: "user", timestamp: at, message: { role: "user", content: text } });
  const rows = [ask("Do it"), ...calls(before, "a"), ...(before.length ? [{ type: "assistant", timestamp: at, message: { role: "assistant", content: [{ type: "text", text: "Did the first part." }] } }, ask("Go on")] : []),
    ...calls([...edits.map((path) => ["Write", { file_path: join(root, path), content: "x" }]), ...commands.map((command) => ["Bash", { command }])], "b")];
  const path = join(root, ".git", "session.jsonl");
  writeFileSync(path, rows.map((row) => JSON.stringify(row)).join("\n"));
  return { transcript_path: path, cwd: root, last_assistant_message: said };
}

test("the hook compares the last message with git, and blames only files of this turn", async (t) => {
  const root = repository(t, START);
  const wrong = { "main.mjs": 'import { unreal } from "./util.mjs";\nunreal();\n', "test/util.test.mjs": 'import { test } from "node:test";\ntest("one", () => {});\n' };
  put(root, wrong);
  const mine = await endOfTurn(session(root, { edits: Object.keys(wrong), said: "Done." }));
  assert.equal(mine.decision, "block");
  assert.match(mine.reason, /main\.mjs:1: .*unreal/);
  assert.match(mine.reason, /removes 1 test/);
  assert.equal(await endOfTurn(session(root, { edits: Object.keys(wrong), said: "I removed the test two; main.mjs is unfinished." })).then((out) => /removes 1 test/.test(out?.reason ?? "")), false);
  put(root, { "other.mjs": "export const a = 1;\n" });
  // The same files, changed by the user or in an earlier turn.
  assert.equal(await endOfTurn(session(root, { edits: ["other.mjs"], said: "I only changed `other.mjs`." })), null);
  assert.equal(await endOfTurn(session(root, { before: Object.keys(wrong).map((path) => ["Write", { file_path: join(root, path), content: "x" }]), edits: ["other.mjs"], said: "Done." })), null);
  const gone = await endOfTurn(session(root, { edits: ["other.mjs"], said: "Added a function `sendMail`." }));
  assert.match(gone.reason, /No added line in the diff contains sendMail/);
});

test("the hook does not call something missing when the work may be elsewhere", async (t) => {
  const root = repository(t, START);
  put(root, { "other.mjs": "export const a = 1;\n" });
  const said = "Added a function `sendMail` in `mail.mjs`.";
  assert.ok(await endOfTurn(session(root, { edits: ["other.mjs"], said })));
  for (const extra of [{ edits: ["../elsewhere/mail.mjs"] }, { commands: ["cd /somewhere/else && make"] }, { commands: ["git checkout main"] }, { commands: ["git -C ../x commit -m y"] }]) assert.equal(await endOfTurn(session(root, { edits: ["other.mjs"], said, ...extra })), null, JSON.stringify(extra));
  assert.ok(await endOfTurn(session(root, { edits: ["other.mjs"], commands: ["git checkout -b new"], said })));
  // Work that was committed in the session still counts as done.
  put(root, { "mail.mjs": "export function sendMail() {\n  return 1;\n}\n" });
  const input = session(root, { edits: ["mail.mjs"], said });
  git(root, "add", "-A"); git(root, "commit", "-qm", "work");
  assert.equal(await endOfTurn(input), null);
});

test("without git the hook keeps working as before", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "halluciforge-plain-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, ".git"));
  assert.equal(await endOfTurn(session(root, { edits: ["a.mjs"], said: "Done." })), null);
  const failing = session(root, { edits: ["a.mjs"], said: "Committed and pushed the change to origin." });
  assert.equal(await endOfTurn(failing), null);
  assert.equal(await endOfTurn(null), null);
});
