import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../src/cli.mjs", import.meta.url));
const request = (id, method, params) => ({ jsonrpc: "2.0", id, method, params });
const initialized = { jsonrpc: "2.0", method: "notifications/initialized" };

function exchange(messages) {
  const child = spawnSync(process.execPath, [cli, "mcp"], {
    input: messages.map((message) => JSON.stringify(message)).join("\n") + "\n",
    encoding: "utf8",
    timeout: 5000,
  });
  assert.ifError(child.error);
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stderr, "");
  return child.stdout.trim().split(/\r?\n/).map((line) => JSON.parse(line));
}

for (const protocolVersion of ["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"]) {
  test(`legacy MCP negotiates ${protocolVersion}`, () => {
    const [reply] = exchange([request("init", "initialize", { protocolVersion })]);
    assert.equal(reply.jsonrpc, "2.0");
    assert.equal(reply.id, "init");
    assert.equal(reply.result.protocolVersion, protocolVersion);
    assert.equal(reply.result.serverInfo.name, "halluciforge");
    assert.deepEqual(reply.result.capabilities.tools, {});
  });
}

test("legacy MCP proposes a supported version for an unknown version", () => {
  const [reply] = exchange([request(1, "initialize", { protocolVersion: "2099-01-01" })]);
  assert.equal(reply.result.protocolVersion, "2025-11-25");
});

test("legacy MCP lists tools and reports call errors without ending the session", () => {
  const replies = exchange([
    request(1, "initialize", { protocolVersion: "2025-11-25" }),
    initialized,
    request(2, "tools/list"),
    request(3, "tools/call", { name: "hf_capture", arguments: {} }),
    request(4, "ping"),
  ]);
  assert.deepEqual(replies.map(({ id }) => id), [1, 2, 3, 4]);
  const capture = replies[1].result.tools.find(({ name }) => name === "hf_capture");
  assert.ok(capture?.inputSchema.required.includes("observation"));
  const error = replies[2].result;
  assert.equal(error.isError, true);
  assert.equal(error.content[0].type, "text");
  assert.ok(error.content[0].text.trim());
  assert.deepEqual(replies[3].result, {});
});
