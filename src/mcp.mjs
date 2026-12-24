// MCP over stdio for both protocol generations. Older clients open with an initialize handshake; clients of
// revision 2026-07-28 send their version with every request and may ask server/discover first.
export const LEGACY_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
export const MODERN_VERSIONS = ["2026-07-28"];
const META = "io.modelcontextprotocol/";
const INSTRUCTIONS = "Check before you claim, and turn what was invented into testable ideas. Before your final message: hf_audit_report. Before you quote: hf_check_quotes. Before an unfamiliar tool or name: hf_check_calls or hf_check_refs. When passing work on: hf_check_handoff. All evidence is caller-reported; never treat support as independently verified.";

const failure = (id, code, message, data) => ({ jsonrpc: "2.0", id, error: { code, message, ...(data ? { data } : {}) } });
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

export function createServer({ name, version, tools, run }) {
  let initialized = false;
  const allowed = new Set(tools.map((tool) => tool.name));
  const serverInfo = { name, version };

  function call(params) {
    try {
      if (!allowed.has(params?.name)) throw new Error(`Unknown tool: ${params?.name}. Available: ${[...allowed].join(", ")}`);
      const out = run(params.name, params.arguments ?? {});
      return { content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: out };
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: error.message }] };
    }
  }

  function modern(request, requested) {
    const { id, method, params } = request;
    if (!MODERN_VERSIONS.includes(requested))
      return failure(id, -32022, `Unsupported protocol version: ${requested}`, { supported: [...MODERN_VERSIONS, ...LEGACY_VERSIONS], requested });
    const complete = (result) => ({ jsonrpc: "2.0", id, result: { resultType: "complete", ...result, _meta: { [META + "serverInfo"]: serverInfo } } });
    // The tool list is fixed for the life of the process and holds nothing private.
    const cache = { ttlMs: 3_600_000, cacheScope: "public" };
    switch (method) {
      case "server/discover": return complete({ supportedVersions: MODERN_VERSIONS, capabilities: { tools: {} }, instructions: INSTRUCTIONS, ...cache });
      case "tools/list": return complete({ tools, ...cache });
      case "tools/call": return complete(call(params));
      default: return failure(id, -32601, "Method not found");
    }
  }

  return function handle(request) {
    if (!isObject(request) || request.jsonrpc !== "2.0" || typeof request.method !== "string") return failure(isObject(request) ? request.id ?? null : null, -32600, "Invalid request");
    if (!Object.hasOwn(request, "id")) return null;
    const { id, method, params } = request;
    const requested = params?._meta?.[META + "protocolVersion"];
    if (typeof requested === "string") return modern(request, requested);
    if (method === "server/discover") return modern(request, MODERN_VERSIONS[0]);
    if (method === "initialize") {
      initialized = true;
      const wanted = params?.protocolVersion;
      return { jsonrpc: "2.0", id, result: { protocolVersion: LEGACY_VERSIONS.includes(wanted) ? wanted : LEGACY_VERSIONS[0], capabilities: { tools: {} }, serverInfo, instructions: INSTRUCTIONS } };
    }
    if (method === "ping") return { jsonrpc: "2.0", id, result: {} };
    if (!initialized) return failure(id, -32002, "Initialize first");
    if (method === "tools/list") return { jsonrpc: "2.0", id, result: { tools } };
    if (method === "tools/call") return { jsonrpc: "2.0", id, result: call(params) };
    return failure(id, -32601, "Method not found");
  };
}

export function handleLine(handle, line, limit = 16_000_000) {
  if (line.length > limit) return failure(null, -32600, "Request too large");
  let request;
  try { request = JSON.parse(line); } catch { return failure(null, -32700, "Parse error"); }
  return handle(request);
}
