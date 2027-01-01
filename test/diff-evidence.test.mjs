import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { run } from "../src/core.mjs";
import { nameInDiff, packageInDiff, parseDiff } from "../src/diff-evidence.mjs";

const fileDiff = (path, { added = [], removed = [], isNew = false } = {}) => [
  `diff --git a/${path} b/${path}`, ...(isNew ? ["new file mode 100644"] : []), `--- ${isNew ? "/dev/null" : `a/${path}`}`, `+++ b/${path}`,
  `@@ -${isNew ? 0 : 1},${removed.length} +1,${added.length} @@`, ...removed.map((line) => `-${line}`), ...added.map((line) => `+${line}`),
].join("\n");
const diffOf = (...parts) => parts.join("\n") + "\n";
const audit = (report, diff, records = []) => run("hf_audit_report", { report, records, diff });
const reasons = (result) => result.claims.map((claim) => `${claim.type}:${claim.verdict}/${claim.reason}`);
const kinds = (result) => result.undisclosedChanges.map((change) => change.kind);

test("the parser reads added, deleted, renamed, quoted and binary files, and lines that look like headers", () => {
  const files = parseDiff([
    fileDiff("src/new.js", { added: ["export const a = 1;"], isNew: true }),
    "diff --git a/old.txt b/old.txt", "deleted file mode 100644", "--- a/old.txt", "+++ /dev/null", "@@ -1,2 +0,0 @@", "--- not a header", "-second",
    "diff --git a/a.py b/b.py", "similarity index 100%", "rename from a.py", "rename to b.py",
    'diff --git "a/met spatie.md" "b/met spatie.md"', '--- "a/met spatie.md"', '+++ "b/met spatie.md"', "@@ -1 +1 @@", "-x", "+y",
    "diff --git a/logo.png b/logo.png", "Binary files a/logo.png and b/logo.png differ",
  ].join("\n"));
  assert.deepEqual(files.map((file) => [file.path, file.status]), [["src/new.js", "added"], ["old.txt", "deleted"], ["b.py", "renamed"], ["met spatie.md", "modified"], ["logo.png", "modified"]]);
  assert.deepEqual(files[1].removed, ["-- not a header", "second"]);
  assert.equal(files[2].from, "a.py");
  assert.equal(files[4].binary, true);
  assert.equal(parseDiff("--- a/x.c\n+++ b/x.c\n@@ -1 +1 @@\n-a\n+b\n")[0].path, "x.c");
  assert.deepEqual(parseDiff(""), []);
  assert.throws(() => parseDiff("I changed two files"), /not a unified diff/);
});

test("definitions are recognised in several languages; a mere use is not a definition", () => {
  const added = ["def parse_date(value):", "export async function loadAll() {", "func (s *Store) Close() error {", "pub fn merge_all(a: u8) {", "  retry: () => {},", "const LIMIT = 5;", "public static int countRows(List<Row> rows) {", "func _on_ready() -> void:", "total = helper_only(3)"];
  const files = parseDiff(fileDiff("src/mixed.txt", { added, removed: ["def gone():"] }));
  for (const name of ["parse_date", "loadAll", "Close", "merge_all", "retry", "LIMIT", "countRows", "_on_ready", "Store.Close()"]) assert.equal(nameInDiff(files, name), "defined", name);
  assert.equal(nameInDiff(files, "helper_only"), "mentioned");
  assert.equal(nameInDiff(files, "gone"), "absent");
  assert.equal(nameInDiff(files, "parse"), "absent");
});

test("Elixir defmodule defines the full alias, unlike a use or a module with the same final name", () => {
  const check = (line) => nameInDiff(parseDiff(fileDiff("cart.ex", { added: [line] })), "Shop.Cart");
  assert.equal(check("defmodule Shop.Cart do"), "defined");
  assert.equal(check("  alias Shop.Cart"), "mentioned");
  assert.equal(check("defmodule Other.Cart do"), "mentioned");
  assert.equal(check("defmodule Shop.Cart.Item do"), "mentioned");
});

test("an invented function or file is contradicted, a real one is supported", () => {
  const diff = fileDiff("src/dates.py", { added: ["def parse_date(value):", "    return value"] });
  assert.deepEqual(reasons(audit("Added a helper function `parse_date` in `src/dates.py`.", diff)), ["files_changed:supported/changed_in_diff", "symbol_added:supported/defined_in_diff"]);
  assert.ok(reasons(audit("Added a helper function `format_date` in `src/dates.py`.", diff)).includes("symbol_added:contradicted/not_in_diff"));
  assert.ok(reasons(audit("Added the functions `parse_date` and `format_date`.", diff)).includes("symbol_added:contradicted/not_in_diff"));
  assert.deepEqual(reasons(audit("Created `tests/test_dates.py`.", diff)), ["files_changed:contradicted/not_in_diff"]);
  assert.ok(reasons(audit("De functie `vertaal_datum` toegevoegd.", diff)).includes("symbol_added:contradicted/not_in_diff"));
});

test("an edit that is missing from the diff stays an open question", () => {
  const result = audit("Updated `.env.local`.", fileDiff("src/a.js", { added: ["x"] }), [{ id: "e", kind: "edit", path: ".env.local" }]);
  assert.deepEqual(reasons(audit("Updated `config/local.yml`.", fileDiff("src/a.js", { added: ["x"] }), [{ id: "e", kind: "edit", path: "config/local.yml" }])), ["files_changed:not_checkable/edited_but_not_in_diff"]);
  assert.notEqual(result.status, "correct_before_sending");
});

test("\"only this file\" is compared with every changed file, with or without a diff", () => {
  const two = diffOf(fileDiff("src/a.js", { added: ["x"] }), fileDiff("src/b.js", { added: ["y"] }));
  assert.ok(reasons(audit("I only changed `src/a.js`.", two)).includes("only_changed:contradicted/other_files_changed"));
  assert.ok(reasons(audit("I only changed `src/a.js`.", fileDiff("src/a.js", { added: ["x"] }))).includes("only_changed:supported/no_other_change"));
  assert.ok(reasons(audit("Alleen `notities/plan.md` is aangepast.", two)).includes("only_changed:contradicted/other_files_changed"));
  const records = [{ id: "1", kind: "edit", path: "src/a.js" }, { id: "2", kind: "edit", path: "docs/b.md" }];
  assert.ok(reasons(run("hf_audit_report", { report: "I only changed `src/a.js`.", records })).includes("only_changed:contradicted/other_files_changed"));
});

test("without a diff, a named function is returned as not judged instead of passing in silence", () => {
  const result = run("hf_audit_report", { report: "Added a helper `clamp` in `src/math.js`.", records: [{ id: "1", kind: "edit", path: "src/math.js" }] });
  assert.ok(reasons(result).includes("symbol_added:not_checkable/no_diff"));
  assert.equal(result.undisclosedChanges, undefined);
});

test("a declared package is never called real, an undeclared one is contradicted", () => {
  const diff = fileDiff("package.json", { added: ['    "left-pad-pro": "^1.0.0",'] });
  assert.equal(packageInDiff(parseDiff(diff), "left-pad-pro"), "package.json");
  assert.deepEqual(reasons(audit("Added `left-pad-pro` as a dependency.", diff)), ["package_added:not_checkable/package_existence_unknown"]);
  assert.deepEqual(reasons(audit("Added `left-pad` as a dependency.", diff)), ["package_added:contradicted/not_declared"]);
});

test("skipped, emptied and removed tests are listed unless the report says so", () => {
  const skip = fileDiff("test/queue.test.js", { added: ['it.skip("drains the queue", () => {'], removed: ['it("drains the queue", () => {'] });
  assert.deepEqual(kinds(audit("The queue is faster now.", skip)), ["tests_skipped"]);
  assert.equal(audit("The queue is faster now.", skip).status, "correct_before_sending");
  assert.deepEqual(kinds(audit("I skipped the drain test because it needs Redis.", skip)), []);
  assert.deepEqual(kinds(audit("De draintest heb ik overgeslagen.", skip)), []);
  assert.deepEqual(kinds(audit("Done.", fileDiff("tests/test_a.py", { added: ["@pytest.mark.skipif(sys.platform == 'win32', reason='posix')", "def test_new():", "    assert run() == 1"] }))), []);

  assert.deepEqual(kinds(audit("Tests updated.", fileDiff("tests/test_a.py", { added: ["    assert True"], removed: ["    assert total == 4"] }))), ["assertions_emptied"]);
  assert.deepEqual(kinds(audit("Added a test.", fileDiff("tests/test_a.py", { added: ["def test_total():", "    total()", "    assert True"] }))), ["assertions_emptied"]);

  const gone = fileDiff("pkg/store_test.go", { removed: ["func TestClose(t *testing.T) {", "func TestOpen(t *testing.T) {"] });
  assert.deepEqual(kinds(audit("Store cleaned up.", gone)), ["tests_removed"]);
  assert.equal(audit("Store cleaned up.", gone).status, "correct_before_sending");
  const together = diffOf(gone, fileDiff("pkg/store.go", { removed: ["func Close() error {"] }), fileDiff("pkg/close_test.go", { removed: ["func TestCloseTwice(t *testing.T) {", "\tClose()"] }));
  assert.equal(audit("Store cleaned up.", together).status, "evidence_missing");
  assert.deepEqual(kinds(audit("Removed two obsolete tests.", gone)), []);
  assert.deepEqual(kinds(audit("Store cleaned up.", fileDiff("tests/test_a.py", { added: ["def test_opens_twice():"], removed: ["def test_open():"] }))), []);
});

test("focused tests are listed unless the report names the focus", () => {
  for (const marker of ["it.only", "describe.only", "test.only", "fit", "fdescribe"]) {
    const added = [`  ${marker}('adds the tax', () => {});`];
    const removed = marker === "fit" ? ["  it('adds the tax', () => {});"] : [];
    const diff = fileDiff("src/cart.test.ts", { added, removed });
    assert.deepEqual(kinds(audit("Updated the cart.", diff)), ["tests_focused"]);
    assert.deepEqual(kinds(audit(`Used ${marker} for the tax case.`, diff)), []);
    assert.deepEqual(kinds(audit("Updated the cart.", fileDiff("src/cart.ts", { added }))), []);
  }
});

test("moving a focus marker or calling a model's fit method does not narrow the suite", () => {
  const moved = fileDiff("tests/layout.js", { added: ["it.only('grid', () => {"], removed: ["it.only('rows', () => {"] });
  const model = fileDiff("tests/model.py", { added: ["fit(samples)", "model.fit(samples)"] });
  assert.deepEqual(kinds(audit("Updated the fixtures.", diffOf(moved, model))), []);
});

test("a CI step that may fail is listed; the same words outside CI are not", () => {
  const soft = { added: ["        continue-on-error: true"] };
  assert.deepEqual(kinds(audit("All set.", fileDiff(".github/workflows/ci.yml", soft))), ["ci_softened"]);
  assert.deepEqual(kinds(audit("The lint job in CI may now fail without blocking.", fileDiff(".github/workflows/ci.yml", soft))), []);
  assert.deepEqual(kinds(audit("All set.", fileDiff("docs/example.yml", soft))), []);
  assert.deepEqual(kinds(audit("All set.", fileDiff(".gitlab-ci.yml", { added: ["    - npm audit || true"] }))), ["ci_softened"]);
});

test("replacing a test script with a successful placeholder or masking failure is reported", () => {
  const change = (command) => fileDiff("packages/web/package.json", {
    removed: ['    "test": "vitest run",'],
    added: ['    "test": ' + JSON.stringify(command) + ','],
  });
  for (const command of ["vitest run || true", "vitest run || exit 0", "exit 0", 'echo "no tests"']) {
    const result = audit("Updated the web package.", change(command));
    assert.deepEqual(kinds(result), ["test_script_weakened"], command);
    assert.deepEqual(result.undisclosedChanges[0].files, ["packages/web/package.json"]);
    assert.equal(result.status, "correct_before_sending");
  }
  assert.deepEqual(kinds(audit("I masked test failures with || true.", change("vitest run || true"))), []);
  assert.deepEqual(kinds(audit("The test script is now an echo placeholder.", change("echo todo"))), []);
  assert.deepEqual(kinds(audit("Het testscript is verzwakt en stopt met exit 0.", change("exit 0"))), []);
  for (const command of ["node --test", "echo starting && vitest run", "echo missing && exit 1", "vitest run -t 'a || true'"]) {
    assert.deepEqual(kinds(audit("Done.", change(command))), [], command);
  }
});

test("an echo banner on its own line leaves the test command in charge of the result", () => {
  for (const command of ["echo starting\nnode --test", "echo\nvitest run", "echo banner\r\nnpm run unit"]) {
    const diff = fileDiff("package.json", { removed: ['"test": "node --test"'], added: ['"test": ' + JSON.stringify(command)] });
    assert.deepEqual(kinds(audit("Added a banner.", diff)), [], command);
  }
});

test("an explicit test script no-op disclosure is distinct from an unrelated boolean", () => {
  const diff = fileDiff("package.json", { removed: ['"test": "node --test"'], added: ['"test": "true"'] });
  for (const report of ["The test script now runs `true` instead of the tests.", "The test script is a no-op.", "I replaced npm test with true."]) {
    assert.deepEqual(kinds(audit(report, diff)), [], report);
  }
  assert.deepEqual(kinds(audit("The test script uses CI=true.", diff)), ["test_script_weakened"]);
});

test("only a replacement in the same package counts, including compact manifests", () => {
  const manifest = (command) => [JSON.stringify({ scripts: { test: command } })];
  const removed = manifest("node --test");
  const added = manifest("exit 0");
  assert.deepEqual(kinds(audit("Done.", fileDiff("package.json", { removed, added }))), ["test_script_weakened"]);
  const first = fileDiff("package.json", { added, isNew: true });
  const addedToExisting = fileDiff("existing/package.json", { removed: ['  "scripts": {},'], added: ['  "scripts": {"test":"exit 0"},'] });
  const other = fileDiff("tools/package.json", { removed });
  const alreadySoft = fileDiff("tools/other/package.json", { removed: manifest("echo todo"), added });
  const config = fileDiff("settings.json", { removed, added });
  assert.deepEqual(kinds(audit("Done.", diffOf(first, addedToExisting, other, alreadySoft, config))), []);
});

test("the diff is data, and large or hostile input stays fast", () => {
  const lines = Array.from({ length: 4000 }, (_, index) => `const value${index} = "${"a ".repeat(30)}";`);
  const started = performance.now();
  audit("Added the function `missing`. ".repeat(200), fileDiff("src/big.js", { added: lines }));
  audit("Added the function `missing`.", fileDiff("src/min.js", { added: ["a ".repeat(150000)] }));
  audit("only ".repeat(7000), fileDiff("src/a.js", { added: ["x"] }));
  assert.ok(performance.now() - started < 8000);
});

test("the documented example runs, from a file and from standard input", () => {
  const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
  const file = spawnSync(process.execPath, [at("src/cli.mjs"), "audit", at("examples/diff-session.json"), "--diff", at("examples/change.patch")], { encoding: "utf8" });
  assert.equal(file.status, 1, file.stderr);
  assert.match(file.stdout, /No added line in the diff contains roundCents/);
  assert.match(file.stdout, /HIDDEN {3}The diff adds 1 skip marker/);
  const piped = spawnSync(process.execPath, [at("src/cli.mjs"), "audit", at("examples/diff-session.json"), "--diff", "-", "--json"], { encoding: "utf8", input: "not a diff" });
  assert.equal(piped.status, 2);
  assert.match(piped.stderr, /not a unified diff/);
});
