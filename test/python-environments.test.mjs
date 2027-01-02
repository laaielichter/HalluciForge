import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { inspectWorkspace } from "../src/workspace.mjs";

const CLI = fileURLToPath(new URL("../src/cli.mjs", import.meta.url));
const probe = ["python3", "python"].map((name) => spawnSync(name, ["-I", "-S", "-c", "import json,sys; print(json.dumps([sys.executable, '%d.%d' % sys.version_info[:2]])); sys.exit(sys.version_info < (3,10))"], { encoding: "utf8" })).find((result) => result.status === 0);
const [python, version] = probe ? JSON.parse(probe.stdout) : [];
const skip = !python && "Python 3.10 or newer is needed";
const folder = (t) => {
  const path = mkdtempSync(join(tmpdir(), "hf-python-env-"));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
};
const put = (root, path, text) => {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
};
const git = (root, ...args) => execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" });
function repo(t) {
  const root = folder(t);
  git(root, "init", "-q");
  put(root, ".gitignore", ".venv/\nvenv/\nenv/\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "start");
  return root;
}
function installed(root, envDir, name, member, windowsLayout = false) {
  const site = windowsLayout ? "Lib/site-packages" : `lib/python${version}/site-packages`;
  put(root, `${envDir}/pyvenv.cfg`, `version = ${version}.0\n`);
  // Static reading only: executing even this synthetic installed package would fail.
  put(root, `${envDir}/${site}/${name}.py`, `raise RuntimeError("do not import installed code")\ndef ${member}():\n    return 1\n`);
  put(root, `${envDir}/${site}/${name}-1.0.dist-info/METADATA`, `Name: ${name}\nVersion: 1.0\n`);
}
function monorepo(t) {
  const root = repo(t);
  installed(root, ".venv", "hf_fixture", "root_only");
  installed(root, "projects/a/.venv", "hf_fixture", "alpha");
  installed(root, "projects/b/venv", "hf_fixture", "beta", true);
  installed(root, "projects/a/deep/env", "hf_fixture", "deep_only");
  // A folder with a familiar name but no installed site-packages is not an environment.
  put(root, "projects/b/src/.venv/README.txt", "not an environment");
  put(root, "projects/a/src/main.py", "from hf_fixture import alpha, beta\nalpha()\n");
  put(root, "projects/a/tests/test_example.py", "from hf_fixture import alpha\nalpha()\n");
  put(root, "projects/b/src/main.py", "from hf_fixture import beta, alpha\nbeta()\n");
  put(root, "projects/a/deep/example.py", "from hf_fixture import deep_only, alpha\ndeep_only()\n");
  put(root, "projects/no_env/main.py", "from hf_fixture import root_only, alpha\nroot_only()\n");
  return root;
}
const wrong = (work) => work.missingNames.map(({ path, name }) => [path, name]).sort((a, b) => a[0].localeCompare(b[0]));
const expected = [
  ["projects/a/deep/example.py", "hf_fixture.alpha"],
  ["projects/a/src/main.py", "hf_fixture.beta"],
  ["projects/b/src/main.py", "hf_fixture.alpha"],
  ["projects/no_env/main.py", "hf_fixture.alpha"],
];
test("each changed Python file uses its nearest local environment, including ancestor and root fallback", { skip }, async (t) => {
  const root = monorepo(t);
  const work = await inspectWorkspace(root);
  assert.deepEqual(wrong(work), expected);
  assert.ok(work.checkedNames >= 5, "the checks must actually examine names");
  assert.deepEqual(work.notes, []);
  const cli = spawnSync(process.execPath, [CLI, "check", root, "--json"], { encoding: "utf8" });
  assert.equal(cli.status, 1, cli.stderr);
  const result = JSON.parse(cli.stdout);
  assert.deepEqual(result.problems.map((entry) => entry.path).sort(), expected.map(([path]) => path).sort());
  assert.ok(result.problems.every((entry) => entry.kind === "name_does_not_exist"));
});

test("a Python manifest uses site metadata only from its selected environment", { skip }, async (t) => {
  const root = repo(t);
  installed(root, "a/.venv", "quux_alpha_fixture", "a");
  installed(root, "b/.venv", "quux_beta_fixture", "b");
  put(root, "a/requirements.txt", "quux-alpha-fixture==1.0\nquux-beta-fixture==1.0\n");
  put(root, "b/requirements.txt", "quux-beta-fixture==1.0\n");
  const work = await inspectWorkspace(root);
  const provided = work.packages.find((entry) => entry.path === "a/requirements.txt" && entry.name === "quux-alpha-fixture");
  const wrongScope = work.packages.find((entry) => entry.path === "a/requirements.txt" && entry.name === "quux-beta-fixture");
  assert.equal(provided?.exists, true);
  assert.equal(wrongScope?.exists, undefined);
  // The same dependency name in the other project has independent local evidence.
  assert.equal(work.packages.find((entry) => entry.path === "b/requirements.txt" && entry.name === "quux-beta-fixture")?.exists, true);
});

test("without a local environment, an activated environment remains the fallback", { skip }, (t) => {
  const root = repo(t);
  const outside = folder(t);
  installed(outside, ".venv", "hf_fixture", "active_only");
  put(root, "plain/main.py", "from hf_fixture import active_only, absent\nactive_only()\n");
  const cli = spawnSync(process.execPath, [CLI, "check", root, "--json"], { encoding: "utf8", env: { ...process.env, VIRTUAL_ENV: join(outside, ".venv"), CONDA_PREFIX: "" } });
  assert.equal(cli.status, 1, cli.stderr);
  const result = JSON.parse(cli.stdout);
  assert.equal(result.problems.length, 1);
  assert.match(result.problems[0].detail, /absent/);
});

test("the isolated Python helper starts only once per selected environment", { skip: skip || (process.platform === "win32" && "the counting wrapper is a POSIX shell script") }, (t) => {
  const root = monorepo(t);
  const outside = folder(t);
  const log = join(outside, "invocations");
  const wrapper = '#!/bin/sh\nprintf "%s\\n" "$1 $2" >> "$HF_TEST_INVOCATIONS"\nexec "$HF_TEST_PYTHON" "$@"\n';
  for (const name of [`python${version}`, "python3", "python"]) writeFileSync(join(outside, name), wrapper, { mode: 0o755 });
  const cli = spawnSync(process.execPath, [CLI, "check", root, "--json"], { encoding: "utf8", env: { ...process.env, PATH: outside + delimiter + process.env.PATH, HF_TEST_PYTHON: python, HF_TEST_INVOCATIONS: log, VIRTUAL_ENV: "", CONDA_PREFIX: "" } });
  assert.equal(cli.status, 1, cli.stderr);
  const invocations = readFileSync(log, "utf8").trim().split("\n");
  assert.deepEqual(invocations, ["-I -S", "-I -S", "-I -S", "-I -S"]); // a, b, deep, and root; a has two files
});

test("an implicit environment linked outside the repository is not selected", { skip: skip || (process.platform === "win32" && "directory links may need administrator privileges on Windows") }, async (t) => {
  const root = repo(t);
  const outside = folder(t);
  installed(root, ".venv", "hf_fixture", "root_only");
  installed(outside, ".venv", "hf_fixture", "outside_only");
  put(root, "nested/main.py", "from hf_fixture import root_only, outside_only\nroot_only()\n");
  symlinkSync(join(outside, ".venv"), join(root, "nested/.venv"), "dir");
  assert.deepEqual(wrong(await inspectWorkspace(root)), [["nested/main.py", "hf_fixture.outside_only"]]);
});

test("separate local manifest evidence does not duplicate public lookups or send private names", async (t) => {
  const root = repo(t);
  put(root, "a/requirements.txt", "quux-public-fixture==1.0\n");
  put(root, "b/requirements.txt", "Quux_Public_Fixture==1.0\nQuux_Private_Fixture==1.0\n");
  put(root, "private/requirements.txt", "--index-url https://registry.example.invalid/simple/\nquux-private-fixture==1.0\n");
  const asked = [];
  const fetcher = async (url) => {
    asked.push(String(url));
    return new Response(JSON.stringify({ versions: ["1.0", "1.1", "1.2", "1.3"], files: [{ "upload-time": "2020-01-01T00:00:00Z" }] }));
  };
  const work = await inspectWorkspace(root, { online: true, fetcher });
  assert.deepEqual(asked, ["https://pypi.org/simple/quux-public-fixture/"]);
  assert.equal(work.packages.filter((entry) => /^quux[-_]public[-_]fixture$/i.test(entry.name) && entry.exists === true).length, 2);
  assert.equal(work.packages.filter((entry) => /^quux[-_]private[-_]fixture$/i.test(entry.name) && /private registry/.test(entry.note)).length, 2);
});

test("the previous Python timeout is shared by all environment groups", { skip: skip || (process.platform === "win32" && "the counting wrapper is a POSIX shell script") }, (t) => {
  const root = monorepo(t);
  const outside = folder(t);
  const log = join(outside, "invocations");
  const wrapper = '#!/bin/sh\nprintf "started\\n" >> "$HF_TEST_INVOCATIONS"\nexec sleep 10\n';
  for (const name of [`python${version}`, "python3", "python"]) writeFileSync(join(outside, name), wrapper, { mode: 0o755 });
  const moduleUrl = new URL("../src/workspace.mjs", import.meta.url).href;
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", `import { inspectWorkspace } from ${JSON.stringify(moduleUrl)}; const work = await inspectWorkspace(process.argv[1], { seconds: 2 }); console.log(JSON.stringify(work.notes));`, root], { encoding: "utf8", env: { ...process.env, PATH: outside + delimiter + process.env.PATH, HF_TEST_INVOCATIONS: log, VIRTUAL_ENV: "", CONDA_PREFIX: "" } });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(readFileSync(log, "utf8").trim().split("\n"), ["started"]);
  assert.match(JSON.parse(run.stdout).join(" "), /time limit.*remaining environments were not checked/);
});
