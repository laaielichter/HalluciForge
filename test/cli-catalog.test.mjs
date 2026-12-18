import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { tools } from "../src/tools.mjs";

test("CLI tool discovery lists each exported tool exactly once", () => {
  const cli = fileURLToPath(new URL("../src/cli.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [cli, "tools"], {
    input: "",
    encoding: "utf8",
    timeout: 5000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");

  const entries = JSON.parse(result.stdout);
  assert.ok(Array.isArray(entries), "Expected a JSON array of tools");
  const names = new Set();
  for (const { name } of entries) {
    assert.ok(!names.has(name), `Duplicate CLI tool ID: ${name}`);
    names.add(name);
  }
  assert.deepEqual(names, new Set(tools.map(({ name }) => name)));
});
