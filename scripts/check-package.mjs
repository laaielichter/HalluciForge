import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));
const npm = process.env.npm_execpath;
assert.ok(npm, "Run this check via npm run pack:check");
const manifest = JSON.parse(readFileSync(join(repo, "package.json"), "utf8"));
assert.equal(manifest.name, "halluciforge");
assert.equal(manifest.private, undefined);
assert.equal(manifest.publishConfig?.access, "public");
assert.ok(manifest.files.every((path) => /^src\/[a-z][a-z-]+\.mjs$/u.test(path)));
assert.equal(new Set(manifest.files).size, manifest.files.length);

function node(args, cwd = repo, input) {
  const result = spawnSync(process.execPath, args, { cwd, encoding: "utf8", timeout: 60_000, input });
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  return result.stdout;
}

const work = mkdtempSync(join(tmpdir(), "halluciforge-package-"));
try {
  const [packed] = JSON.parse(node([npm, "pack", "--json", "--ignore-scripts", "--pack-destination", work]));
  assert.equal(packed.name, manifest.name);
  assert.equal(packed.version, manifest.version);
  assert.deepEqual(packed.files.map(({ path }) => path).sort(), [
    "LICENSE",
    "README.md",
    "package.json",
    ...manifest.files,
  ].sort());

  const consumer = join(work, "consumer");
  mkdirSync(consumer);
  writeFileSync(join(consumer, "package.json"), '{"private":true,"type":"module"}\n');
  node([npm, "install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", join(work, packed.filename)], consumer);

  node(["--input-type=module", "-e",
    'import * as sdk from "halluciforge"; if (Object.keys(sdk).length === 0) throw new Error("Missing SDK exports");'], consumer);
  const cli = join(consumer, "node_modules", manifest.name, manifest.bin[manifest.name]);
  const catalog = node([cli, "tools"], consumer);
  assert.match(catalog, /hf_capture/u);
  assert.match(catalog, /hf_experiment_register/u);
  assert.match(catalog, /hf_audit_report/u);
  const initialization = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }) + "\n";
  const firstResponse = JSON.parse(node([cli, "mcp"], consumer, initialization).trim());
  assert.equal(firstResponse.id, 1);
  assert.equal(firstResponse.result.serverInfo.name, manifest.name);
  assert.equal(firstResponse.result.serverInfo.version, manifest.version);
  const links = JSON.parse(node([cli, "hf_provenance"], consumer, JSON.stringify({
    claims: [{ id: "c", claim: "A fixture shelf is warmer." }],
    sources: [{ id: "s", locator: "fixture", originCluster: "fixture", reviewer: "fixture" }],
    reports: [{ claimId: "c", sourceId: "s", relation: "supports", excerpt: "20 compared with 19." }],
    includeLinks: true,
  })));
  assert.equal(links.links.length, 1);
  assert.match(links.links[0].linkId, /^link-v1-[a-f0-9]{64}$/u);
  assert.equal(links.links[0].verified, false);
  const session = join(consumer, "session.json");
  writeFileSync(session, JSON.stringify({ report: "Tests pass.", records: [{ id: "t", kind: "command", command: "npm test", exitCode: 0, output: "3 passing" }] }));
  assert.match(node([cli, "audit", session], consumer), /consistent_with_records/u);
  console.log(`Verified ${manifest.name}@${manifest.version}: exact archive, offline install, SDK, CLI and MCP.`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
