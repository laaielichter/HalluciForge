import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../src/cli.mjs", import.meta.url));

for (const [label, input] of [
  ["invalid JSON", '{"id":,}'],
  ["truncated JSON", '{"id":"fixture"'],
]) {
  test(`CLI reports ${label} passed on stdin`, () => {
    const result = spawnSync(process.execPath, [cli, "hf_capture"], {
      input, encoding: "utf8", timeout: 5000,
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, "");
    const diagnostic = result.stderr.trim();
    assert.match(diagnostic, /JSON|unexpected/i);
    assert.equal(diagnostic.split(/\r?\n/).length, 1);
  });
}
