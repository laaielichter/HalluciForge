import { assertUnique } from "./schema.mjs";
import { excerpt, fold, nearest } from "./text.mjs";

// Closed-world check of planned tool calls: a name or argument that is not declared is refused, never guessed.
// Suggestions are returned separately and are not applied, because silently repairing a name can run the wrong tool.
const MAX_ISSUES = 25;

export function checkCalls({ tools, calls, seen }) {
  assertUnique(calls, "call");
  const known = tools.map((tool) => ({ server: tool.server ?? null, name: tool.name, schema: tool.inputSchema ?? null, trust: tool.trust ?? "unknown" }));
  const keys = new Set();
  for (const tool of known) {
    const key = JSON.stringify([tool.server, tool.name]);
    if (keys.has(key)) throw new Error(`Duplicate tool "${tool.name}"${tool.server ? ` on server "${tool.server}"` : ""}`);
    keys.add(key);
  }
  const names = [...new Set(known.map((tool) => tool.name))];
  const servers = [...new Set(known.map((tool) => tool.server).filter(Boolean))];
  const history = seen === undefined ? null : fold(seen.join("\n"));

  const results = calls.map((call) => {
    const issues = [];
    const add = (code, path, message, extra = {}) => { if (issues.length < MAX_ISSUES) issues.push({ code, path, message, ...extra }); };
    let tool = null;
    if (call.server !== undefined) {
      tool = known.find((entry) => entry.server === call.server && entry.name === call.tool) ?? null;
      if (!tool) {
        const elsewhere = known.filter((entry) => entry.name === call.tool).map((entry) => entry.server ?? "(no server)");
        if (!servers.includes(call.server)) add("unknown_server", "server", `No server named "${call.server}".`, { suggestions: nearest(call.server, servers).map((entry) => entry.name) });
        else if (elsewhere.length) add("tool_on_other_server", "tool", `"${call.tool}" is not on "${call.server}"; it is on ${elsewhere.join(", ")}.`, { suggestions: elsewhere });
        else add("unknown_tool", "tool", `No tool named "${call.tool}" on "${call.server}".`, { suggestions: nearest(call.tool, known.filter((entry) => entry.server === call.server).map((entry) => entry.name)).map((entry) => entry.name) });
      }
    } else {
      const matches = known.filter((entry) => entry.name === call.tool);
      if (!matches.length) add("unknown_tool", "tool", `No tool named "${call.tool}".`, { suggestions: nearest(call.tool, names).map((entry) => entry.name) });
      else if (matches.length > 1) {
        const mixed = new Set(matches.map((entry) => entry.trust)).size > 1;
        add(mixed ? "shadowed_tool" : "ambiguous_tool", "tool", `"${call.tool}" exists on ${matches.map((entry) => `${entry.server ?? "(no server)"} [${entry.trust}]`).join(" and ")}. Name the server.`, { suggestions: matches.map((entry) => entry.server ?? "(no server)") });
      } else tool = matches[0];
    }
    const unchecked = [];
    if (tool) {
      if (tool.schema) checkValue(call.arguments, tool.schema, "arguments", { root: tool.schema, add, unchecked, depth: 0, top: true, budget: { left: 20000 } });
      else unchecked.push("arguments: the tool has no input schema");
    }
    const unseen = history === null ? [] : unseenValues(call.arguments, history);
    return { id: call.id, resolves: issues.length === 0, ...(tool ? { tool: { server: tool.server, name: tool.name, trust: tool.trust } } : {}), issues, unseenValues: unseen, ...(unchecked.length ? { unchecked: [...new Set(unchecked)] } : {}) };
  });
  const refused = results.filter((result) => !result.resolves);
  return {
    schemaVersion: 1,
    status: refused.length ? "refuse" : results.some((result) => result.unseenValues.length) ? "check_values" : "resolves",
    results,
    executionAuthorized: false,
    misses: refused.filter((result) => result.issues.some((issue) => issue.code === "unknown_tool")).map((result) => ({ id: result.id, kind: "tool", name: calls.find((call) => call.id === result.id).tool })),
    nextAction: refused.length ? "Correct the call yourself from the declared tools. Pass misses to hf_mine to see whether a missing tool keeps coming back." : "The calls match the declared tools. This is not permission to run them.",
    limitations: ["Checks names, arguments and types against the tool list you supplied. A wrong but well-formed call passes.", ...(history === null ? ["Pass seen (earlier outputs and user text) to find identifiers that appear nowhere."] : [])],
  };
}

const typeOf = (value) => (value === null ? "null" : Array.isArray(value) ? "array" : typeof value === "number" ? (Number.isInteger(value) ? "integer" : "number") : typeof value);
const fits = (value, type) => typeOf(value) === type || (type === "number" && typeof value === "number");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function checkValue(value, schema, path, context) {
  const { root, add, unchecked, depth } = context;
  // Schemas come from outside: recursive references must not be able to stall the check.
  context.budget.left -= 1;
  if (depth > 24 || context.budget.left < 0) { unchecked.push(`${path}: schema too deep or too large`); return; }
  if (schema === true || schema === undefined) return;
  if (schema === false) { add("not_allowed", path, `${path} is not allowed.`); return; }
  if (schema === null || typeof schema !== "object") { unchecked.push(`${path}: unreadable schema`); return; }
  const next = (child, sub, top = false) => checkValue(child, sub, path, { ...context, depth: depth + 1, top });
  if (typeof schema.$ref === "string") {
    const target = schema.$ref.startsWith("#/") ? schema.$ref.slice(2).split("/").reduce((node, key) => node?.[key.replace(/~1/g, "/").replace(/~0/g, "~")], root) : schema.$ref === "#" ? root : undefined;
    if (target === undefined) unchecked.push(`${path}: external reference ${excerpt(schema.$ref, 80)}`); else next(value, target, context.top);
    return;
  }
  for (const part of schema.allOf ?? []) next(value, part);
  for (const key of ["anyOf", "oneOf"]) {
    if (!Array.isArray(schema[key])) continue;
    const fitting = schema[key].filter((option) => {
      let ok = true;
      checkValue(value, option, path, { ...context, depth: depth + 1, add: () => { ok = false; } });
      return ok;
    }).length;
    if (!fitting || (key === "oneOf" && fitting > 1)) add("no_matching_variant", path, `${path} fits ${fitting} of the ${schema[key].length} allowed variants.`);
  }
  const types = schema.type === undefined ? null : [].concat(schema.type);
  if (types && !types.some((type) => fits(value, type))) { add("wrong_type", path, `${path} must be ${types.join(" or ")}, got ${typeOf(value)}.`); return; }
  if (Array.isArray(schema.enum) && !schema.enum.some((option) => same(option, value)))
    add("not_in_list", path, `${path} must be one of ${excerpt(schema.enum.map((option) => JSON.stringify(option)).join(", "), 200)}.`, typeof value === "string" ? { suggestions: nearest(value, schema.enum.filter((option) => typeof option === "string")).map((entry) => entry.name) } : {});
  if (Object.hasOwn(schema, "const") && !same(schema.const, value)) add("not_in_list", path, `${path} must be ${JSON.stringify(schema.const)}.`);
  if (typeof value === "number") {
    if (value < schema.minimum || value <= schema.exclusiveMinimum) add("out_of_range", path, `${path} is below the minimum.`);
    if (value > schema.maximum || value >= schema.exclusiveMaximum) add("out_of_range", path, `${path} is above the maximum.`);
  }
  if (typeof value === "string") {
    const length = [...value].length;
    if (length < schema.minLength) add("too_short", path, `${path} needs at least ${schema.minLength} characters.`);
    if (length > schema.maxLength) add("too_long", path, `${path} allows at most ${schema.maxLength} characters.`);
    // A pattern from an untrusted schema could hang the process, so it is reported instead of run.
    if (schema.pattern !== undefined) unchecked.push(`${path}: pattern`);
    if (schema.format !== undefined) unchecked.push(`${path}: format ${excerpt(String(schema.format), 40)}`);
  }
  if (Array.isArray(value)) {
    if (value.length < schema.minItems) add("too_few", path, `${path} needs at least ${schema.minItems} items.`);
    if (value.length > schema.maxItems) add("too_many", path, `${path} allows at most ${schema.maxItems} items.`);
    if (schema.items && !Array.isArray(schema.items)) value.slice(0, 200).forEach((item, index) => checkValue(item, schema.items, `${path}[${index}]`, { ...context, depth: depth + 1, top: false }));
  }
  if (typeOf(value) === "object") {
    const properties = schema.properties ?? {};
    const declared = Object.keys(properties);
    for (const key of schema.required ?? []) if (!Object.hasOwn(value, key)) add("missing_argument", `${path}.${key}`, `Required argument "${key}" is missing.`);
    for (const [key, item] of Object.entries(value)) {
      const where = `${path}.${key}`;
      if (Object.hasOwn(properties, key)) { checkValue(item, properties[key], where, { ...context, depth: depth + 1, top: false }); continue; }
      if (schema.patternProperties) { unchecked.push(`${where}: patternProperties`); continue; }
      if (schema.additionalProperties && typeof schema.additionalProperties === "object") { checkValue(item, schema.additionalProperties, where, { ...context, depth: depth + 1, top: false }); continue; }
      // At the top level an undeclared argument is an invented one, unless the tool says it takes any key.
      if (schema.additionalProperties === false || (context.top && declared.length && schema.additionalProperties !== true && !schema.anyOf && !schema.oneOf && !schema.allOf))
        add("unknown_argument", where, `"${key}" is not an argument of this tool.`, { suggestions: nearest(key, declared).map((entry) => entry.name) });
    }
  }
}

// Identifiers, addresses and paths that no earlier output or message contains are often invented.
const REFERENCE_KEY = /(?:^|[_-])(?:id|ids|uuid|guid|sha|hash|key|url|uri|link|email|path|file|ref|number|issue|pr|channel|account|user|order|invoice)$|(?:Id|Ids|Uuid|Sha|Hash|Url|Uri|Email|Path|File|Ref|Number)$/;
function unseenValues(value, history, path = "arguments", key = "", found = []) {
  if (found.length >= 20) return found;
  if (Array.isArray(value)) value.slice(0, 200).forEach((item, index) => unseenValues(item, history, `${path}[${index}]`, key, found));
  else if (value && typeof value === "object") for (const [name, item] of Object.entries(value)) unseenValues(item, history, `${path}.${name}`, name, found);
  else if (REFERENCE_KEY.test(key) && (typeof value === "string" ? value.trim().length > 1 : typeof value === "number") && !history.includes(fold(String(value)))) found.push({ path, value: excerpt(String(value), 120), message: "This value appears in none of the earlier outputs or messages you supplied." });
  return found;
}
