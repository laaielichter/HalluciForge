import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => JSON.parse(readFileSync(root + path, "utf8"));

test("every manifest carries the package version and starts a file that exists", () => {
  const { version } = read("package.json");
  for (const path of ["plugin.json", ".claude-plugin/plugin.json", "gemini-extension.json"]) assert.equal(read(path).version, version, path);
  const starts = [read("mcp.json"), read(".claude-plugin/plugin.json"), read("gemini-extension.json")].map((manifest) => manifest.mcpServers.halluciforge.args);
  for (const args of starts) assert.deepEqual([args[0].replace(/^\$\{\w+\}\//, ""), ...args.slice(1)], ["src/cli.mjs", "mcp", "--tools", "essential"]);
  assert.match(read("hooks/hooks.json").hooks.Stop[0].hooks[0].command, /src\/cli\.mjs" hook claude-code$/);
});

test("the shared plugin format keeps to its closed schema", () => {
  assert.deepEqual(Object.keys(read("mcp.json")).sort(), ["$schema", "mcpServers"]);
  assert.equal(read("plugin.json").$schema.match(/\d+\.\d+\.\d+/)[0], read("mcp.json").$schema.match(/\d+\.\d+\.\d+/)[0]);
  assert.deepEqual(Object.keys(read("mcp.json").mcpServers.halluciforge).sort(), ["args", "command", "type"]);
});

test("the skill names only tools that exist", async () => {
  const { tools } = await import("../src/tools.mjs");
  const known = new Set(tools.map((tool) => tool.name));
  const skill = readFileSync(root + "skills/halluciforge/SKILL.md", "utf8");
  for (const [name] of skill.matchAll(/\bhf_\w+/g)) assert.ok(known.has(name), name);
  assert.match(skill, /^---\nname: halluciforge\ndescription: .{40,1024}\n---\n/);
});

test("links in the documentation lead to files", () => {
  for (const path of ["README.md", "docs/agents.md", "docs/hard-problems.md", "docs/benchmarks.md", "docs/architecture.md"]) {
    const folder = path.includes("/") ? "docs/" : "";
    for (const [, target] of readFileSync(root + path, "utf8").matchAll(/\]\((?!https?:|#)([^)#\s]+)/g)) assert.ok(existsSync(root + folder + target), `${path}: ${target}`);
  }
});
