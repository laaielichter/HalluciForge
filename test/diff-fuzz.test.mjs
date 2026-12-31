import assert from "node:assert/strict";
import test from "node:test";
import { randomFrom } from "../bench/random.mjs";
import { parseDiff } from "../src/diff-evidence.mjs";

const SEED = 0x185;
const CASES = 4096;

// A fresh generator for each invocation, with bounded input sizes. Start with
// real unified-diff shapes so the fuzzer reaches the parser's hunk handling as
// well as its early rejection of inputs that are not diffs.
function* patches(seed) {
  const { uniform } = randomFrom(seed);
  const integer = (limit) => Math.floor(uniform() * limit);
  const pick = (items) => items[integer(items.length)];
  const paths = ["src/solver.py", "pkg/graph.go", "docs/field notes.md", "lib/conta.js", "café.txt"];
  const content = ["ordinary text", "", "++ not a file header", "-- not a file header", "@@ not a hunk", "\\ No newline at end of file", "💬\ttext", "a ".repeat(256)];
  const noise = ["diff --git a/x b/y", "--- /dev/null", "+++ b/other", "@@ -0,0 +1,1 @@", "@@ -x +1 @@", "new file mode 100644", "deleted file mode 100644", "rename from old", "rename to new", "Binary files x and y differ", "\\ No newline at end of file", "\0", "", "\r", "+", "-", " ]", "@@" + "9".repeat(400)];
  const extreme = ["0", "1", "9007199254740991", "9007199254740992", "9".repeat(400)];

  for (let index = 0; index < CASES; index++) {
    const path = `${index}-${pick(paths)}`;
    const quote = (value) => value.includes(" ") ? `"${value}"` : value;
    const from = quote(`a/${path}`);
    const to = quote(`b/${path}`);
    const old = pick(content);
    const added = pick(content);
    const lines = [`diff --git ${from} ${to}`, `--- ${from}`, `+++ ${to}`, "@@ -1,2 +1,2 @@ context", " context", `-${old}`, `+${added}`];
    const pos = integer(lines.length);
    switch (index % 10) {
      case 0: yield { diff: lines.join("\n"), expected: { path, old, added } }; continue;
      case 1: lines.splice(pos, 1 + integer(3)); break;
      case 2: lines.splice(pos, 0, lines[pos], lines[pos]); break;
      case 3: lines.splice(pos, 0, pick(noise), pick(noise)); break;
      case 4: lines.splice(pos, 2, ...lines.slice(pos, pos + 2).reverse()); break;
      case 5: lines[3] = `@@ -${pick(extreme)},${pick(extreme)} +${pick(extreme)},${pick(extreme)} @@ malformed`; break;
      case 6: lines[3] = pick(noise); break;
      case 7: lines.unshift(pick(noise)); lines.push(pick(noise)); break;
      case 8: { const joined = lines.join("\n"); yield { diff: joined.slice(0, integer(joined.length + 1)) }; continue; }
      case 9: lines.splice(0, lines.length, ...Array.from({ length: 1 + integer(8) }, () => pick(noise))); break;
    }
    yield { diff: lines.join(uniform() < 0.5 ? "\n" : "\r\n") };
  }
}

function outcome(diff, label) {
  let files;
  try { files = parseDiff(diff); } catch (error) {
    // Rejection of non-diffs is part of the public contract; a TypeError,
    // RangeError or any unrecognised error is not an acceptable outcome.
    assert.equal(error.constructor, Error, label);
    assert.match(error.message, /^Invalid arguments: "diff" (?:is not a unified diff|contains unsupported hunk coordinates)\b/, label);
    return { error: error.message };
  }
  for (const file of files) {
    const lines = file.hunks.flatMap((hunk) => hunk.lines);
    assert.equal(typeof file.path, "string", label);
    assert.ok(["added", "deleted", "modified", "renamed"].includes(file.status), label);
    assert.equal(typeof file.binary, "boolean", label);
    assert.deepEqual(file.added, lines.filter((line) => line.op === "+").map((line) => line.text), label);
    assert.deepEqual(file.removed, lines.filter((line) => line.op === "-").map((line) => line.text), label);
    for (const line of lines) {
      assert.ok(["+", "-", " "].includes(line.op), label);
      assert.equal(typeof line.text, "string", label);
      if (line.op !== "-") assert.ok(Number.isSafeInteger(line.line) && line.line >= 0, label);
    }
  }
  return { files };
}

test("thousands of seeded malformed diffs terminate with consistent evidence or the documented rejection", (t) => {
  const started = performance.now();
  const replay = patches(SEED);
  let controls = 0;
  let recognised = 0;
  let rejected = 0;
  for (const [index, example] of Array.from(patches(SEED)).entries()) {
    const label = `seed ${SEED}, case ${index}`;
    const repeated = replay.next().value;
    assert.deepEqual(example, repeated, label);
    const result = outcome(example.diff, label);
    assert.deepEqual(result, outcome(repeated.diff, label), label);
    if (result.files?.length) recognised++;
    if (result.error) rejected++;
    if (example.expected) {
      const { path, old, added } = example.expected;
      assert.equal(result.files?.length, 1, label);
      assert.equal(result.files[0].path, path, label);
      assert.deepEqual(result.files[0].removed, [old], label);
      assert.deepEqual(result.files[0].added, [added], label);
      assert.deepEqual(result.files[0].hunks[0].lines.map((line) => line.line), [1, undefined, 2], label);
      controls++;
    }
  }
  assert.equal(controls, 410);
  assert.ok(recognised > CASES / 2, "the corpus must exercise the recognised-diff path");
  assert.ok(rejected > 0, "the corpus must exercise invalid argument rejection");
  assert.equal(replay.next().done, true);
  t.diagnostic(`${CASES} inputs: ${controls} intact controls, ${recognised} recognised diffs, ${rejected} rejected inputs, ${CASES - recognised - rejected} empty results (each parsed twice)`);
  assert.ok(performance.now() - started < 5000, "the bounded corpus should finish in a few seconds");
});

test("unsupported hunk coordinates cannot fabricate non-integer line evidence", () => {
  const patch = (coordinates) => ["--- a/src/math.py", "+++ b/src/math.py", coordinates, "+x", "+y"].join("\n");
  for (const coordinates of [
    `@@ -0,0 +${"9".repeat(400)},2 @@`,
    "@@ -0,0 +9007199254740992,2 @@",
    "@@ -0,0 +9007199254740991,2 @@",
    `@@ -0,0 +1,${"9".repeat(400)} @@`,
    "@@ -9007199254740991,2 +1,2 @@",
    "@@ -1,2 +9007199254740991,1 @@", // malformed extra added line exceeds the declared range
  ]) assert.throws(() => parseDiff(patch(coordinates)), /unsupported hunk coordinates/);
  assert.deepEqual(parseDiff(patch("@@ -0,0 +9007199254740990,2 @@"))[0].hunks[0].lines.map((line) => line.line), [Number.MAX_SAFE_INTEGER - 1, Number.MAX_SAFE_INTEGER]);
  assert.deepEqual(parseDiff(patch("@@ -0,0 +1,2 @@"))[0].hunks[0].lines, [
    { op: "+", text: "x", line: 1 }, { op: "+", text: "y", line: 2 },
  ]);
});
