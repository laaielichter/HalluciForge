import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

for (const args of [[], ["--help"]]) {
  test(`CLI explains usage with ${args[0] ?? "no arguments"} and empty stdin`, () => {
    const result = spawnSync(process.execPath, ["src/cli.mjs", ...args], {
      input: "",
      encoding: "utf8",
      timeout: 5000,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    assert.match(result.stdout, /\btools\b/);
    assert.match(result.stdout, /\bmcp\b/);
    assert.match(result.stdout, /<tool-name>/);
    assert.match(result.stdout, /\bJSON\b/i);
    assert.match(result.stdout, /\bstdin\b/i);
  });
}

for (const cmd of ["check", "audit", "measure"]) {
  test(`${cmd} --help prints usage and exits 0`, () => {
    const result = spawnSync(process.execPath, ["src/cli.mjs", cmd, "--help"], {
      input: "",
      encoding: "utf8",
      timeout: 5000,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    assert.match(result.stdout, /halluciforge check \| tools \| mcp/);
    assert.match(result.stdout, /Pass JSON arguments via stdin\./);
  });
}

test("a real unknown option still fails after a command", () => {
  const result = spawnSync(process.execPath, ["src/cli.mjs", "check", "--not-a-real-flag"], {
    input: "",
    encoding: "utf8",
    timeout: 5000,
  });
  assert.ifError(result.error);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Unknown option --not-a-real-flag/);
});
