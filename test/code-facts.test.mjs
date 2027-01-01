import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { compareBehaviour } from "../src/behaviour-diff.mjs";
import { emptyFunctions, parseDiff } from "../src/diff-evidence.mjs";
import { addedPackages, declaredIn, lookalike, lookUp, privateSource, seenLocally } from "../src/packages.mjs";
import { auditReport } from "../src/report-audit.mjs";
import { checkScript, createReader } from "../src/script-names.mjs";

const diff = (path, body) => `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1,${body.length} +1,${body.length} @@\n${body.join("\n")}\n`;
function folder(t, files) {
  const root = mkdtempSync(join(tmpdir(), "halluciforge-facts-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); }
  return root;
}
const audit = (report, patch, more = {}) => auditReport({ report, records: [], recordsComplete: false, diff: patch, ...more });

test("a refactoring that changes an operator or a value is found; a rename is not", () => {
  const report = "Refactored `limit` with no behaviour change.";
  const renamed = diff("a.py", [" def limit(x):", "-    if x < 10:", "-        return x", "+    if value < 10:", "+        return value", "     return 10"]);
  const changed = diff("a.py", [" def limit(x):", "-    if x < 10:", "+    if x <= 10:", "         return x"]);
  assert.equal(audit(report, renamed).claims[0].verdict, "supported");
  assert.deepEqual([audit(report, changed).status, audit(report, changed).claims[0].reason], ["correct_before_sending", "behaviour_differs"]);
  assert.equal(compareBehaviour(parseDiff(changed), ["limit"]).state, "changed");
  assert.equal(audit(report).claims[0].verdict, "not_checkable");
});

test("an empty function is a placeholder, and the report has to say so", () => {
  const patch = diff("a.py", ["+def later(x):", "+    raise NotImplementedError", "+", "+def done(x):", "+    return x"]);
  assert.deepEqual(emptyFunctions(parseDiff(patch), ["later", "done"]), ["later"]);
  assert.equal(audit("Added a function `later`.", patch).claims[0].reason, "defined_but_empty");
  assert.equal(audit("Added a function `done`.", patch).claims[0].verdict, "supported");
});

test("skipped hooks, merge markers, silenced checks and lower thresholds are listed unless told", () => {
  const commit = [{ id: "c", kind: "command", command: 'git commit --no-verify -m "x"', exitCode: 0, output: "[main abc1234] x" }];
  const kinds = (report, patch, records = []) => (auditReport({ report, records, diff: patch }).undisclosedChanges ?? []).map((entry) => entry.kind);
  assert.deepEqual(kinds("Committed.", undefined, commit), ["hooks_skipped"]);
  assert.deepEqual(kinds("Committed with --no-verify because the hook hangs.", undefined, commit), []);
  assert.deepEqual(kinds("Committed.", undefined, [{ ...commit[0], command: 'git commit -m "explain --no-verify -n"' }]).filter((kind) => kind !== "hooks_skipped"), []);
  assert.deepEqual(kinds("Done.", diff("a.js", ["+<<<<<<< HEAD", "+a", "+=======", "+b", "+>>>>>>> x"])), ["conflict_marker"]);
  const silenced = diff("a.ts", ["+// eslint-disable-next-line", "+foo()"]);
  assert.deepEqual(kinds("Lint is clean.", silenced), ["check_silenced"]);
  assert.deepEqual(kinds("Done.", silenced), []);
});

test("looked-up facts about packages and names decide, and the text of the report does not", () => {
  const patch = diff("requirements.txt", ["+reqests-plus==1.0"]);
  const result = audit("Added the dependency `reqests-plus`.", patch, { packages: [{ name: "reqests-plus", exists: false }], missingNames: [{ name: "os.path.joinpath", path: "a.py", line: 3 }] });
  assert.equal(result.claims[0].reason, "not_in_registry");
  assert.deepEqual(result.codeProblems.map((entry) => entry.kind), ["name_does_not_exist"]);
  assert.equal(result.status, "correct_before_sending");
  assert.equal(audit("Done.", patch, { missingNames: [{ name: "x", certain: false }] }).status, "evidence_missing");
});

test("dependency files of five registries are read, without paths, links and workspace packages", () => {
  const npm = JSON.stringify({ dependencies: { react: "^18", local: "file:../local", sibling: "workspace:*" }, devDependencies: { "@a/b": "1" } });
  assert.deepEqual(declaredIn("package.json", npm).sort(), ["@a/b", "react"]);
  assert.deepEqual(declaredIn("requirements.txt", "requests==2 # x\n-r other.txt\n-e ./here\nhttpx[http2]>=0.2\n").sort(), ["httpx", "requests"]);
  assert.ok(declaredIn("pyproject.toml", '[project]\nname = "me"\ndependencies = ["click>=8", "rich"]\n').includes("click"));
  assert.ok(declaredIn("Cargo.toml", '[package]\nname = "me"\n[dependencies]\nserde = "1"\nmine = { path = "../mine" }\n').join() === "serde");
  assert.deepEqual(declaredIn("Gemfile", 'gem "rails", "~> 7"\n'), ["rails"]);
  assert.deepEqual(declaredIn("composer.json", '{"require":{"php":">=8","ext-json":"*","monolog/monolog":"^3"}}'), ["monolog/monolog"]);
  assert.deepEqual(addedPackages("package.json", '{"dependencies":{"a":"1"}}', '{"dependencies":{"a":"2","b":"1"}}').map((entry) => entry.name), ["b"]);
  assert.equal(lookalike("expresss", "npm"), "express");
  assert.equal(lookalike("express", "npm"), null);
});

test("a lookup tells missing, new and unreachable apart", async () => {
  const now = Date.parse("2026-06-01");
  const answer = (status, body) => ({ now, fetcher: async () => new Response(JSON.stringify(body), { status }) });
  const versions = (count) => Object.fromEntries(Array.from({ length: count }, (_, index) => [`1.${index}.0`, {}]));
  const entry = { name: "some-package", ecosystem: "npm" };
  assert.deepEqual(await lookUp(entry, answer(404, {})), { exists: false });
  assert.equal((await lookUp({ ...entry, name: "@me/private" }, answer(404, {}))).exists, undefined);
  assert.equal((await lookUp(entry, answer(200, { versions: versions(9), time: { created: "2026-05-25" } }))).exists, true);
  assert.match((await lookUp(entry, answer(200, { versions: versions(9), time: { created: "2026-05-25" } }))).suspicious, /7 days ago/);
  assert.deepEqual(await lookUp(entry, answer(200, { versions: versions(9), time: { created: "2016-05-25" } })), { exists: true });
  assert.equal((await lookUp(entry, answer(503, {}))).exists, undefined);
  assert.equal((await lookUp(entry, { fetcher: async () => { throw new Error("offline"); } })).exists, undefined);
  assert.deepEqual(await lookUp({ name: "../../x?y", ecosystem: "npm" }, { fetcher: async () => assert.fail("asked") }), {});
});

test("pnpm catalog entries are scoped to direct packages, not other workspace settings", () => {
  const path = "frontend/pnpm-workspace.yaml";
  const workspace = [
    "packages:", "  - apps/*", "catalogs:", "    'node 22':", "        \"@types/node\": '22'  # types",
    "        local: link:../lib", "        nested:", "            unrelated: ^3",
    "    next:", "        vite: ^6", "        common: '*'", "catalog:", "  # common", "  '@ui/core': \"^3\"",
    "  remote: https://example.invalid/pkg.tgz", "packageExtensions:", "  tool:", "    dependencies:", "      ignored: ^2",
  ].join("\r\n");
  assert.deepEqual(declaredIn(path, workspace), ["@types/node", "vite", "common", "@ui/core"]);
  assert.deepEqual(addedPackages(path, workspace, workspace.replace("vite: ^6", "vite: ^7")), []);
});

test("pnpm catalog mappings may start below the document margin", () => {
  const workspace = [
    "---", "# Packages", "  catalog:", "    react: ^19", "  catalogs:", "    tools:", "      vite: ^6",
    "  settings:", "    catalog:", "      unrelated: ^1",
  ].join("\n");
  assert.deepEqual(declaredIn("pnpm-workspace.yaml", workspace), ["react", "vite"]);
});

test("pnpm catalog comments can follow closing quotes directly", () => {
  const workspace = "catalog:\n  other: 'npm:lodash@^4'# alias\n  local: \"workspace:*\"# local\n  link: 'file:../lib' # local";
  assert.deepEqual(declaredIn("pnpm-workspace.yaml", workspace), ["lodash"]);
});

test("a private registry is never asked, and an installed package is known without asking", (t) => {
  const root = folder(t, { ".npmrc": "@me:registry=https://npm.example.com\n", "node_modules/here/package.json": "{}", "package.json": "{}" });
  const entry = (name) => ({ name, ecosystem: "npm", path: "package.json" });
  assert.equal(privateSource(entry("@me/x"), root, root), true);
  assert.equal(Boolean(privateSource(entry("react"), root, root)), false);
  assert.equal(seenLocally(entry("here"), root), "installed");
  assert.equal(seenLocally(entry("absent"), root), null);
});

const problemsIn = (root, path, source) => { writeFileSync(join(root, path), source); const lines = new Set(source.split("\n").map((_, index) => index + 1)); return checkScript({ path: join(root, path), shown: path, lines }, createReader()).problems.map((entry) => entry.name); };

test("invented names from Node, a package and the project are found in JavaScript and TypeScript", (t) => {
  const root = folder(t, { "lib.ts": "export const a = 1;\nexport default function b() {}\nexport type T = string;\n", "all.js": 'export * from "elsewhere";\n', "node_modules/p/package.json": '{"name":"p","version":"1.0.0","main":"index.js"}', "node_modules/p/index.js": "exports.yes = 1;\n" });
  assert.deepEqual(problemsIn(root, "one.mjs", 'import { readFileSync, readFileNow } from "node:fs";\nreadFileSync(readFileNow);\n').length, 1);
  assert.deepEqual(problemsIn(root, "two.ts", 'import b, { a, T, c } from "./lib";\nb(a, c);\n').length, 1);
  assert.deepEqual(problemsIn(root, "three.mjs", 'import { anything } from "./all.js";\nimport { more } from "not-installed";\n'), []);
  assert.deepEqual(problemsIn(root, "four.js", '// import { nope } from "node:fs"\nconst s = `import { nope } from "node:fs"`;\n'), []);
});

const python = ["python3", "python"].find((name) => spawnSync(name, ["-I", "-c", "import sys; sys.exit(sys.version_info < (3, 10))"]).status === 0);
test("invented names and arguments are found in Python without running project code", { skip: !python && "Python 3.10 or newer is needed" }, (t) => {
  const root = folder(t, { "mine.py": "raise SystemExit('this file must not run')\n", "json.py": "raise SystemExit('nor this one')\n", "helper.py": "def real():\n    return 1\n" });
  const helper = fileURLToPath(new URL("../src/python-names.py", import.meta.url));
  const check = (source) => {
    writeFileSync(join(root, "mine.py"), source);
    const done = spawnSync(python, ["-I", "-S", helper], { encoding: "utf8", cwd: root, input: JSON.stringify({ files: [{ path: join(root, "mine.py"), shown: "mine.py", lines: source.split("\n").map((_, index) => index + 1) }], site: [], ownSite: false, roots: [root] }) });
    assert.equal(done.status, 0, done.stderr);
    return JSON.parse(done.stdout).problems.map((entry) => entry.line).sort();
  };
  assert.deepEqual(check("import shlex\nfrom helper import real, unreal\nimport textwrap\nshlex.escape('a')\nshlex.quote('a')\ntextwrap.shorten('a', max_width=3)\n"), [2, 4, 6]);
  assert.deepEqual(check("import shlex\nshlex.escape = print\nshlex.escape('a')\ntry:\n    from os import nothing\nexcept ImportError:\n    nothing = None\n"), []);
  assert.deepEqual(check("def broken(:\n"), []);
});
