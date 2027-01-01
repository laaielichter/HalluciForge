import { existsSync, readFileSync, statSync } from "node:fs";
import { isBuiltin } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { nearest } from "./text.mjs";

// Finds imported names in changed JavaScript and TypeScript that do not exist: in Node.js itself, in an installed
// package or in another file of the project. Files are read as text and never run. What cannot be decided is left out,
// so a clean answer means "nothing found".
const MAX_BYTES = 3_000_000;
const MAX_DEPTH = 12;
const FILE_ENDINGS = ["", ".ts", ".tsx", ".mts", ".cts", ".d.ts", ".d.mts", ".d.cts", ".js", ".mjs", ".cjs", ".jsx", "/index.ts", "/index.tsx", "/index.mts", "/index.d.ts", "/index.js", "/index.mjs", "/index.jsx"];
const RESERVED = new Set("abstract any as async await break case catch class const continue declare default delete do else enum export extends false finally for from function get if implements import in infer instanceof interface is keyof let module namespace never new null of private protected public readonly return set static string super switch symbol this throw true try type typeof undefined unique unknown var void while with yield number boolean object bigint".split(" "));
// Removed from Node.js in some version, so an older project can still have them.
const REMOVED = new Set("isArray isBoolean isBuffer isDate isError isFunction isNull isNullOrUndefined isNumber isObject isPrimitive isRegExp isString isSymbol isUndefined log _extend print puts debug error exists existsSync createCipher createDecipher createCredentials Credentials DEFAULT_ENCODING fips SlowBuffer INSPECT_MAX_BYTES SecurePair createSecurePair parseCertString makeCallback F_OK R_OK W_OK X_OK Stats _toUnixTimestamp".split(" "));

// The code with comments, strings and regular expressions blanked out, at the same positions.
export function mask(source) {
  const out = source.split("");
  const blank = (from, to) => { for (let at = from; at < to && at < out.length; at += 1) if (out[at] !== "\n") out[at] = " "; };
  const nested = [];
  let last = "";
  let i = 0;
  const template = (from) => {
    let end = from;
    while (end < source.length && source[end] !== "`") {
      if (source[end] === "\\") { end += 2; continue; }
      if (source[end] === "$" && source[end + 1] === "{") { blank(from, end); nested.push(0); return end + 2; }
      end += 1;
    }
    blank(from, end);
    return end + 1;
  };
  while (i < source.length) {
    const char = source[i];
    const pair = source.slice(i, i + 2);
    if (pair === "//") { const end = source.indexOf("\n", i); blank(i, end < 0 ? source.length : end); i = end < 0 ? source.length : end; continue; }
    if (pair === "/*") { const end = source.indexOf("*/", i + 2); blank(i, end < 0 ? source.length : end + 2); i = end < 0 ? source.length : end + 2; continue; }
    if (char === '"' || char === "'") {
      let end = i + 1;
      while (end < source.length && source[end] !== char && source[end] !== "\n") end += source[end] === "\\" ? 2 : 1;
      blank(i + 1, end); last = char; i = end + 1; continue;
    }
    if (char === "`") { i = template(i + 1); last = "`"; continue; }
    if (nested.length && char === "{") nested[nested.length - 1] += 1;
    if (nested.length && char === "}") { if (nested.at(-1) === 0) { nested.pop(); i = template(i + 1); last = "`"; continue; } nested[nested.length - 1] -= 1; }
    if (char === "/" && (/[(,=:[!&|?{};+\-*%~^<>]/.test(last) || !last || /\b(?:return|typeof|case|in|of|do|else|void|delete)\s*$/.test(source.slice(Math.max(0, i - 12), i)))) {
      let end = i + 1;
      let group = false;
      while (end < source.length && source[end] !== "\n" && (group || source[end] !== "/")) { if (source[end] === "\\") { end += 2; continue; } if (source[end] === "[") group = true; else if (source[end] === "]") group = false; end += 1; }
      if (source[end] === "/") { blank(i + 1, end); last = "/"; i = end + 1; continue; }
    }
    if (!/\s/.test(char)) last = char;
    i += 1;
  }
  return out.join("");
}

const isFile = (path) => { try { return statSync(path).isFile(); } catch { return false; } };
const readJson = (path) => { try { return JSON.parse(readFileSync(path, "utf8")); } catch { return null; } };
function resolveFile(base) {
  for (const ending of FILE_ENDINGS) if (isFile(base + ending)) return base + ending;
  const bare = base.replace(/\.([cm]?)jsx?$/, "");
  if (bare !== base) for (const ending of [".ts", ".tsx", ".mts", ".cts", ".d.ts", ".d.mts", ".d.cts"]) if (isFile(bare + ending)) return bare + ending;
  return null;
}

// Walks "exports" of a package.json; the types come first because they list every name.
function condition(entry, order) {
  if (typeof entry === "string") return [entry];
  if (Array.isArray(entry)) return entry.flatMap((item) => condition(item, order));
  if (!entry || typeof entry !== "object") return [];
  return order.filter((key) => Object.hasOwn(entry, key)).flatMap((key) => condition(entry[key], order));
}
function packageEntries(folder, sub, forTypes) {
  const manifest = readJson(join(folder, "package.json"));
  if (!manifest) return [];
  const order = forTypes ? ["types", "typings", "import", "module", "node", "require", "default"] : ["import", "module", "node", "default", "require"];
  const typed = (path) => /\.d\.[cm]?ts$/.test(path);
  const files = [];
  if (manifest.exports !== undefined) {
    const table = typeof manifest.exports === "object" && !Array.isArray(manifest.exports) && Object.keys(manifest.exports).some((key) => key.startsWith(".")) ? manifest.exports : { ".": manifest.exports };
    const key = sub ? `./${sub}` : ".";
    let found = table[key];
    let star = null;
    if (found === undefined) for (const pattern of Object.keys(table).filter((item) => item.includes("*"))) {
      const [head, tail] = pattern.split("*");
      if (key.startsWith(head) && key.endsWith(tail) && key.length >= head.length + tail.length) { found = table[pattern]; star = key.slice(head.length, key.length - tail.length); }
    }
    files.push(...condition(found, order).map((path) => (star === null ? path : path.replaceAll("*", star))).filter((path) => typed(path) === forTypes));
    if (forTypes) files.push(...condition(found, order).filter((path) => /\.[cm]?js$/.test(path)).map((path) => (star === null ? path : path.replaceAll("*", star)).replace(/\.([cm]?)js$/, ".d.$1ts")));
  }
  if (sub) { if (manifest.exports === undefined) files.push(sub); } else files.push(...(forTypes ? [manifest.types, manifest.typings, manifest.main?.replace(/\.([cm]?)js$/, ".d.$1ts"), "index.d.ts"] : [manifest.module, manifest.main, "index.js"]).filter((path) => typeof path === "string"));
  return [...new Set(files)].map((path) => resolveFile(join(folder, path))).filter((path) => path && typed(path) === forTypes);
}

export function createReader(installedAt = (folder) => folder) {
  const cache = new Map();
  const texts = new Map();
  const read = (path) => {
    if (!texts.has(path)) { let source = null; try { if (statSync(path).size <= MAX_BYTES) source = readFileSync(path, "utf8"); } catch { /* unreadable */ } texts.set(path, source); }
    return texts.get(path);
  };

  function findPackage(name, from) {
    for (let at = installedAt(from); ; at = dirname(at)) {
      const folder = join(at, "node_modules", name);
      if (existsSync(join(folder, "package.json"))) return folder;
      if (at === dirname(at)) return null;
    }
  }

  // {names, open}: open means that there can be more names than the list shows.
  function namesOf(path, depth = 0) {
    if (cache.has(path)) return cache.get(path);
    const out = { names: new Set(), open: false };
    cache.set(path, out);
    // "x.d.ts" next to "x.js" describes the same file, and holds the types too.
    const typed = path.replace(/(?<!\.d)\.([cm]?)jsx?$/, ".d.$1ts");
    if (typed !== path && isFile(typed)) { const other = namesOf(typed, depth); for (const name of other.names) out.names.add(name); if (other.open) out.open = true; }
    const source = /\.(?:[cm]?[jt]s|[jt]sx)$/.test(path) ? read(path) : null;
    if (source === null || depth > MAX_DEPTH) { out.open = true; return out; }
    const code = mask(source);
    if (!/(?<![\w$.])export\b\s*[\w{*=]/.test(code)) { out.open = true; return out; }
    if (/^\s*export\s*=|\bmodule\.exports\b|(?<![\w$.])exports\.|^\s*declare\s+module\s+["']/m.test(code) || /@(?:typedef|callback)\b/.test(source)) out.open = true;
    for (const match of code.matchAll(/(?<![\w$.])export(?![\w$])\s*(default\b)?/g)) {
      const rest = code.slice(match.index + match[0].length, match.index + match[0].length + 20_000);
      if (match[1]) { out.names.add("default"); continue; }
      const star = /^\*\s*(?:as\s+([\w$]+)\s+)?from\s*(["'])/.exec(rest);
      if (star) {
        if (star[1]) { out.names.add(star[1]); continue; }
        const at = match.index + match[0].length + star[0].length;
        const inner = resolveNames(source.slice(at, source.indexOf(star[2], at)), path, depth + 1);
        if (!inner) out.open = true; else { for (const name of inner.names) if (name !== "default") out.names.add(name); if (inner.open) out.open = true; }
        continue;
      }
      const list = /^(?:type\s*)?\{([^}]*)\}/.exec(rest.length < 20_000 ? rest : code.slice(match.index + match[0].length, code.indexOf("}", match.index) + 1));
      if (list) { for (const part of list[1].split(",")) { const name = /(?:\bas\s+)?([\w$]+)\s*$/.exec(part.trim())?.[1]; if (name) out.names.add(name); else if (/["']/.test(part)) out.open = true; } continue; }
      const made = /^(?:declare\s+)?(?:async\s+)?(?:abstract\s+)?(?:const\s+enum|function\s*\*?|class|enum|interface|type|namespace|module)\s*([\w$]+)/.exec(rest);
      if (made) { out.names.add(made[1]); continue; }
      const parts = /^(?:declare\s+)?(?:const|let|var)\s*[{[]/.exec(rest);
      if (parts) { let depth = 1; let end = parts[0].length; while (end < rest.length && depth) { if ("{[".includes(rest[end])) depth += 1; else if ("}]".includes(rest[end])) depth -= 1; end += 1; } for (const word of rest.slice(0, end).matchAll(/[\w$]+/g)) out.names.add(word[0]); if (depth) out.open = true; continue; }
      const values = /^(?:declare\s+)?(?:const|let|var)\s+([\s\S]*?)(?:;|\n\s*\n|\n(?=\s*(?:export|function|class|import|const|let|var)\b)|$)/.exec(rest);
      // Every word in the statement: too many names is safe, too few is not.
      if (values) { for (const word of values[1].slice(0, 5000).matchAll(/[\w$]+/g)) out.names.add(word[0]); continue; }
      if (!/^(?:import|as\s+namespace)\b/.test(rest)) out.open = true;
    }
    return out;
  }

  // The names behind "specifier" as seen from a file; null when it cannot be found.
  function resolveNames(specifier, from, depth = 0) {
    if (/^\.{1,2}(?:\/|$)/.test(specifier)) {
      const path = resolveFile(resolve(dirname(from), specifier.replace(/[?#].*$/, "")));
      return path ? namesOf(path, depth) : null;
    }
    if (isBuiltin(specifier)) return null;
    if (/^(?:[a-z][a-z+.-]*:|\/|#|~|@\/|\$)/i.test(specifier)) return null;
    const parts = specifier.split("/");
    const name = parts.slice(0, specifier.startsWith("@") ? 2 : 1).join("/");
    const sub = parts.slice(specifier.startsWith("@") ? 2 : 1).join("/");
    const folder = findPackage(name, dirname(from));
    const typesFolder = findPackage(`@types/${name.replace(/^@/, "").replace("/", "__")}`, dirname(from));
    const typed = [folder, typesFolder].filter(Boolean).flatMap((at) => packageEntries(at, sub, true));
    const plain = folder ? packageEntries(folder, sub, false) : [];
    const lists = [...typed, ...plain].map((path) => namesOf(path, depth));
    if (!lists.length) return null;
    const closed = lists.filter((list) => !list.open);
    // The types and the code describe the same package. One complete list is enough, but the other can know more.
    return { names: new Set(lists.flatMap((list) => [...list.names])), open: !closed.length, files: plain };
  }

  return { resolveNames, read };
}

const lineStarts = (source) => { const starts = [0]; for (let at = source.indexOf("\n"); at >= 0; at = source.indexOf("\n", at + 1)) starts.push(at + 1); return starts; };
function lineOf(starts, index) { let [low, high] = [0, starts.length - 1]; while (low < high) { const middle = (low + high + 1) >> 1; if (starts[middle] <= index) low = middle; else high = middle - 1; } return low + 1; }

const hint = (name, names) => { const near = nearest(name, [...names].filter((item) => !RESERVED.has(item))); return near.length ? `Did you mean ${near.map((entry) => entry.name).join(", ")}?` : "Look up the real name before you use it."; };

// file: {path, shown, lines: Set}. Only names on those lines are reported.
export function checkScript(file, reader, { sameNode = true } = {}) {
  const source = reader.read(file.path);
  if (source === null) return { problems: [], checked: 0 };
  const code = mask(source);
  const starts = lineStarts(source);
  const typescript = /\.[cm]?tsx?$/.test(file.path);
  const problems = [];
  let checked = 0;
  const report = (index, name, detail, suggestion, certain = true) => problems.push({ path: file.shown, line: lineOf(starts, index), name, detail, suggestion, ...(certain ? {} : { certain }) });
  const changed = (index) => file.lines.has(lineOf(starts, index));
  const literal = (open) => source.slice(open + 1, source.indexOf(source[open], open + 1));
  const wholes = [];

  const named = (part, offset, specifier) => {
    let at = offset;
    for (const piece of part.split(",")) {
      const start = at + /^\s*/.exec(piece)[0].length;
      at += piece.length + 1;
      const [, type, name] = /^\s*(type\s+(?!as\b))?([\w$]+)/.exec(piece) ?? [];
      if (!name || !changed(start) || /["']/.test(piece)) continue;
      checked += 1;
      if (isBuiltin(specifier)) {
        const real = builtin(specifier);
        // In TypeScript an imported name with a capital can be a type, which does not exist at run time.
        if (!real || name === "default" || name in real || REMOVED.has(name) || type || (typescript && /^[A-Z]/.test(name))) continue;
        report(start, `${specifier}.${name}`, `Node.js ${process.versions.node} has no \`${name}\` in \`${specifier}\`.`, hint(name, Object.keys(real)), sameNode);
        continue;
      }
      const real = reader.resolveNames(specifier, file.path);
      if (!real || real.open || real.names.has(name)) continue;
      if (real.files?.some((path) => new RegExp(`(?<![\\w$])${name.replace(/\$/g, "\\$")}(?![\\w$])`).test(reader.read(path) ?? ""))) continue;
      report(start, `${specifier}.${name}`, `\`${specifier}\` does not export \`${name}\`.`, hint(name, real.names));
    }
  };

  for (const match of code.matchAll(/(?<![\w$.])(import|export)\s+(type\s+(?!from\b|,))?(?:([\w$]+)\s*(?:,\s*)?)?(?:\{([^}]*)\}|\*\s*as\s+([\w$]+))?\s*from\s*(["'])/g)) {
    const [text, , type, single, list, all] = match;
    if (!single && list === undefined && !all) continue;
    const specifier = literal(match.index + text.length - 1);
    if (list !== undefined) named(type ? list.replace(/([\w$]+)(?=\s*(?:,|$|as\b))/g, "$1") : list, match.index + text.indexOf("{") + 1, specifier);
    if (all) wholes.push([all, specifier, false]);
    if (single && isBuiltin(specifier)) wholes.push([single, specifier, false]);
    if (single && !type && /^\.{1,2}\//.test(specifier) && changed(match.index)) {
      const real = reader.resolveNames(specifier, file.path);
      if (real && !real.open && !real.names.has("default")) report(match.index, `${specifier}.default`, `\`${specifier}\` has no default export.`, hint(single, real.names));
    }
  }
  for (const match of code.matchAll(/(?<![\w$.])(?:const|let|var)\s+(?:([\w$]+)|\{([^}]*)\})\s*=\s*require\s*\(\s*(["'])[^"'\n]*\3\s*\)(?!\s*[.([])/g)) {
    const specifier = literal(match.index + match[0].lastIndexOf(match[3], match[0].lastIndexOf(match[3]) - 1));
    if (!isBuiltin(specifier)) continue;
    if (match[1]) wholes.push([match[1], specifier, true]); else if (!match[2].includes("...") && !match[2].includes("=")) named(match[2], match.index + match[0].indexOf("{") + 1, specifier);
  }
  for (const [local, specifier, declared] of wholes) {
    const safe = local.replace(/\$/g, "\\$");
    // The same word can be a variable or parameter elsewhere in the file; then it is left alone.
    const again = [...code.matchAll(new RegExp(`(?<![\\w$.])(?:const|let|var|function|class|catch\\s*\\()\\s*${safe}(?![\\w$])|[(,]\\s*${safe}\\s*(?:[,)=:]|\\?:)|(?<![\\w$.])${safe}\\s*=[^=]|(?<![\\w$.])${safe}\\s*=>`, "g"))].length;
    if (again > (declared ? 1 : 0)) continue;
    const real = isBuiltin(specifier) ? builtin(specifier) : reader.resolveNames(specifier, file.path);
    if (!real || real.open) continue;
    const has = (name) => (real.names ? real.names.has(name) : name in real);
    for (const use of code.matchAll(new RegExp(`(?<![\\w$.])${safe}\\s*\\??\\.\\s*([A-Za-z_$][\\w$]*)(?![\\w$])(?!\\s*=[^=])`, "g"))) {
      const at = use.index + use[0].length - use[1].length;
      if (!changed(at)) continue;
      checked += 1;
      if (has(use[1]) || ["default", "prototype", "constructor", "name"].includes(use[1])) continue;
      if (!real.names) { if (!REMOVED.has(use[1]) && !(typescript && /^[A-Z]/.test(use[1])) && !guarded(code, use.index, use[1])) report(at, `${specifier}.${use[1]}`, `Node.js ${process.versions.node} has no \`${use[1]}\` in \`${specifier}\`.`, hint(use[1], Object.keys(real)), sameNode); }
      else if (!guarded(code, use.index, use[1])) report(at, `${specifier}.${use[1]}`, `\`${specifier}\` does not export \`${use[1]}\`.`, hint(use[1], real.names));
    }
  }
  return { problems: problems.filter((entry, index) => problems.findIndex((other) => other.line === entry.line && other.name === entry.name) === index), checked };
}

// "fs.glob ? fs.glob(x) : other(x)" and "typeof fs.glob" ask first.
const guarded = (code, index, name) => { const line = code.slice(code.lastIndexOf("\n", index) + 1, (code.indexOf("\n", index) + 1 || code.length + 1) - 1); return /\btypeof\b|\?\.|\bin\b/.test(line) || line.split(name).length > 2; };

const loaded = new Map();
function builtin(specifier) {
  const name = specifier.replace(/^node:/, "");
  // Many of its names are set from outside.
  if (name === "process") return null;
  // Looking at a deprecated module is not using it, so no warning.
  if (!loaded.has(name)) { let value = null; const quiet = process.noDeprecation; process.noDeprecation = true; try { value = process.getBuiltinModule(name === specifier && !isBuiltin(name) ? specifier : `node:${name}`) ?? null; } catch { /* not in this version */ } finally { process.noDeprecation = quiet; } loaded.set(name, value && ["object", "function"].includes(typeof value) ? value : null); }
  return loaded.get(name);
}

export const isScript = (path) => /\.(?:[cm]?[jt]s|[jt]sx)$/.test(path) && !/\.min\.js$/.test(basename(path));
