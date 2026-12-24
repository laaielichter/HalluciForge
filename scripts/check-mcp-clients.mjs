import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// Connects the server with the official MCP TypeScript clients of both protocol generations.
// Usage: npm run mcp:check -- <folder where the clients are installed>
const folder = process.argv[2];
assert.ok(folder, "Pass the folder where @modelcontextprotocol/client and @modelcontextprotocol/sdk are installed");
const require = createRequire(pathToFileURL(resolve(folder, "index.js")));
const load = async (name) => import(pathToFileURL(require.resolve(name)));
const cli = fileURLToPath(new URL("../src/cli.mjs", import.meta.url));

const modern = { Client: (await load("@modelcontextprotocol/client")).Client, Transport: (await load("@modelcontextprotocol/client/stdio")).StdioClientTransport };
const legacy = { Client: (await load("@modelcontextprotocol/sdk/client/index.js")).Client, Transport: (await load("@modelcontextprotocol/sdk/client/stdio.js")).StdioClientTransport };

const runs = [
  ["client 2.x, automatic", modern, { versionNegotiation: { mode: "auto" } }, "2026-07-28"],
  ["client 2.x, pinned", modern, { versionNegotiation: { mode: { pin: "2026-07-28" } } }, "2026-07-28"],
  ["client 2.x, default", modern, {}, "2025-11-25"],
  ["SDK 1.x", legacy, {}, null],
];
for (const [label, { Client, Transport }, options, version] of runs) {
  const client = new Client({ name: "halluciforge-check", version: "1.0.0" }, options);
  await client.connect(new Transport({ command: process.execPath, args: [cli, "mcp", "--tools", "essential"], stderr: "inherit" }));
  try {
    if (version) assert.equal(client.getNegotiatedProtocolVersion(), version, label);
    const { tools } = await client.listTools();
    assert.equal(tools.length, 9, label);
    const good = await client.callTool({ name: "hf_check_refs", arguments: { inventory: [{ kind: "api", complete: true, names: ["a.b"] }], refs: [{ id: "r", kind: "api", name: "a.c" }] } });
    assert.equal(good.structuredContent.results[0].verdict, "missing", label);
    const bad = await client.callTool({ name: "hf_check_refs", arguments: {} });
    assert.equal(bad.isError, true, label);
    console.log(`ok  ${label}${version ? ` (${version})` : ""}`);
  } finally { await client.close(); }
}
