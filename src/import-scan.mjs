import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { builtinModules, isBuiltin } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";

// Offline search for imports that nothing in the project declares. Agents invent package names, and attackers
// register the names that are invented often; this finds them before anyone runs an install.
const SKIP = new Set(["node_modules", ".git", "dist", "build", "out", "coverage", "vendor", ".venv", "venv", "env", "__pycache__", ".next", ".nuxt", "target", ".tox", "site-packages", ".cache", "fixtures", "__fixtures__", "testdata"]);
const BUILT = /(?:^|\/)(?:dist|build|out|lib|generated|coverage|target|\.next|\.nuxt)\//;
const JS = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const PY = /\.pyi?$/;
const JS_ENDINGS = ["", ".js", ".mjs", ".cjs", ".ts", ".mts", ".cts", ".tsx", ".jsx", ".json", ".d.ts", ".vue", ".svelte", "/index.js", "/index.mjs", "/index.cjs", "/index.ts", "/index.tsx", "/index.jsx", "/index.d.ts"];
const NODE = new Set([...builtinModules, ...builtinModules.map((name) => name.split("/")[0])]);
const MAX_FILES = 20000;
const MAX_BYTES = 1_500_000;
const PY_STD = new Set("__future__ abc aifc argparse array ast asyncio atexit audioop base64 bdb binascii bisect builtins bz2 cProfile calendar cgi cgitb chunk cmath cmd code codecs codeop collections colorsys compileall concurrent configparser contextlib contextvars copy copyreg crypt csv ctypes curses dataclasses datetime dbm decimal difflib dis distutils doctest email encodings ensurepip enum errno faulthandler fcntl filecmp fileinput fnmatch fractions ftplib functools gc genericpath getopt getpass gettext glob graphlib grp gzip hashlib heapq hmac html http imaplib imghdr imp importlib inspect io ipaddress itertools json keyword lib2to3 linecache locale logging lzma mailbox mailcap marshal math mimetypes mmap modulefinder msilib msvcrt multiprocessing netrc nis nntplib ntpath numbers opcode operator optparse os ossaudiodev pathlib pdb pickle pickletools pipes pkgutil platform plistlib poplib posix posixpath pprint profile pstats pty pwd py_compile pyclbr pydoc queue quopri random re readline reprlib resource rlcompleter runpy sched secrets select selectors shelve shlex shutil signal site smtpd smtplib sndhdr socket socketserver spwd sqlite3 sre_compile sre_constants sre_parse ssl stat statistics string stringprep struct subprocess sunau symtable sys sysconfig syslog tabnanny tarfile telnetlib tempfile termios test textwrap this threading time timeit tkinter token tokenize tomllib trace traceback tracemalloc tty turtle types typing unicodedata unittest urllib uu uuid venv warnings wave weakref webbrowser winreg winsound wsgiref xdrlib xml xmlrpc zipapp zipfile zipimport zlib zoneinfo compression annotationlib _thread".split(" "));
// Import names that differ from the name on the package index.
const PY_ALIAS = { cv2: "opencv", PIL: "pillow", yaml: "pyyaml", sklearn: "scikit-learn", bs4: "beautifulsoup4", dotenv: "python-dotenv", dateutil: "python-dateutil", jwt: "pyjwt", Crypto: "pycryptodome", serial: "pyserial", git: "gitpython", docx: "python-docx", pptx: "python-pptx", magic: "python-magic", fitz: "pymupdf", attr: "attrs", google: "google", skimage: "scikit-image", OpenSSL: "pyopenssl", usb: "pyusb", psycopg2: "psycopg2", MySQLdb: "mysqlclient", zmq: "pyzmq", github: "pygithub", telegram: "python-telegram-bot", discord: "discord", flask_sqlalchemy: "flask-sqlalchemy", pkg_resources: "setuptools", setuptools: "setuptools", win32api: "pywin32", gi: "pygobject", nacl: "pynacl", lxml: "lxml", Xlib: "python-xlib", slugify: "python-slugify", multipart: "python-multipart", jose: "python-jose", socks: "pysocks", websocket: "websocket-client", kafka: "kafka-python", ruamel: "ruamel" };

function walk(root) {
  const files = [];
  const folders = [root];
  let truncated = false;
  while (folders.length) {
    const folder = folders.pop();
    let entries;
    try { entries = readdirSync(folder, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      // Links are not followed: they can leave the folder or loop.
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) { if (!SKIP.has(entry.name) && !entry.name.startsWith(".")) folders.push(join(folder, entry.name)); continue; }
      if (!JS.test(entry.name) && !PY.test(entry.name)) continue;
      if (files.length >= MAX_FILES) { truncated = true; continue; }
      files.push(join(folder, entry.name));
    }
  }
  return { files: files.sort(), truncated };
}

const readJson = (file) => { try { return JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };
const lineAt = (source, index) => source.slice(0, index).split("\n").length;

// Reads string literals with a small lexer, so that code inside strings, comments and templates is not an import.
function jsImports(source) {
  const found = [];
  let code = "";
  let line = 1;
  let i = 0;
  const templates = [];
  const newlines = (value) => { for (const char of value) if (char === "\n") line += 1; };
  while (i < source.length) {
    const char = source[i];
    const pair = source.slice(i, i + 2);
    if (pair === "//") { const end = source.indexOf("\n", i); i = end < 0 ? source.length : end; continue; }
    if (pair === "/*") { const end = source.indexOf("*/", i + 2); const stop = end < 0 ? source.length : end + 2; newlines(source.slice(i, stop)); i = stop; code += " "; continue; }
    if (char === '"' || char === "'") {
      let end = i + 1;
      while (end < source.length && source[end] !== char && source[end] !== "\n") end += source[end] === "\\" ? 2 : 1;
      const before = code.slice(-400);
      // import x from "y", export * from "y", import "y"; or import("y") and require("y") with a complete literal.
      const statement = /(?:^|[;}\n])\s*(?:import|export)\b[^;"'`]*?(?:\bfrom)?\s*$/.test(before) && /(?:\bfrom|\bimport(?:\s+type)?)\s*$/.test(before);
      const call = /(?:^|[^\w$.])(?:import|require)\s*\(\s*$/.test(before) && /^\s*[,)]/.test(source.slice(end + 1, end + 20));
      if (statement || call) found.push({ name: source.slice(i + 1, end), line });
      code += '""';
      i = end + 1;
      continue;
    }
    if (char === "`" || (char === "}" && templates.at(-1) === 0)) {
      if (char === "}") templates.pop();
      let end = i + 1;
      while (end < source.length && source[end] !== "`") {
        if (source[end] === "\\") { end += 2; continue; }
        if (source[end] === "$" && source[end + 1] === "{") { templates.push(0); end += 1; break; }
        if (source[end] === "\n") line += 1;
        end += 1;
      }
      code += '""';
      i = end + 1;
      continue;
    }
    if (templates.length) { if (char === "{") templates[templates.length - 1] += 1; if (char === "}") templates[templates.length - 1] -= 1; }
    if (char === "/" && /(?:^|[(,=:[!&|?{};+\-*%~^<>\n]|\b(?:return|typeof|case|in|of|do|else|void|delete))\s*$/.test(code.slice(-40))) {
      let end = i + 1;
      let group = false;
      while (end < source.length && source[end] !== "\n" && (group || source[end] !== "/")) {
        if (source[end] === "\\") { end += 2; continue; }
        if (source[end] === "[") group = true; else if (source[end] === "]") group = false;
        end += 1;
      }
      code += " ";
      i = end + 1;
      continue;
    }
    if (char === "\n") line += 1;
    code += char;
    i += 1;
    if (code.length > 8000) code = code.slice(-2000);
  }
  return found;
}

function pyImports(source) {
  const code = source.replace(/("""|''')[\s\S]*?\1/g, (part) => part.replace(/[^\n]/g, " "));
  const found = [];
  code.split("\n").forEach((line, index) => {
    const from = /^\s*from\s+(\.*[\w.]*)\s+import\s/.exec(line);
    if (from) { found.push({ name: from[1], line: index + 1 }); return; }
    const direct = /^\s*import\s+([\w., \t]+?)\s*(?:#.*)?$/.exec(line);
    if (direct) for (const part of direct[1].split(",")) { const name = part.trim().split(/\s+/)[0]; if (name) found.push({ name, line: index + 1 }); }
  });
  return found;
}

const packageName = (specifier) => (specifier.startsWith("@") ? specifier.split("/").slice(0, 2).join("/") : specifier.split("/")[0]);

function jsProjects(root) {
  const cache = new Map();
  return (folder) => {
    const chain = [];
    for (let at = folder; ; at = dirname(at)) {
      if (!cache.has(at)) {
        const manifest = readJson(join(at, "package.json"));
        const config = readConfig(join(at, "tsconfig.json")) ?? readConfig(join(at, "jsconfig.json"));
        cache.set(at, { at, manifest, aliases: Object.keys(config?.compilerOptions?.paths ?? {}), baseUrl: config?.compilerOptions?.baseUrl });
      }
      const entry = cache.get(at);
      if (entry.manifest || entry.aliases.length || entry.baseUrl) chain.push(entry);
      if (at === root || at === dirname(at)) return chain;
    }
  };
}
function readConfig(file) {
  if (!existsSync(file)) return null;
  try { return JSON.parse(readFileSync(file, "utf8").replace(/("(?:\\.|[^"\\])*")|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (all, quoted) => quoted ?? "").replace(/,(\s*[}\]])/g, "$1")); } catch { return null; }
}

// What a folder declares, together with the folders above it.
function pyProjects(root) {
  const cache = new Map();
  const read = (folder) => {
    if (cache.has(folder)) return cache.get(folder);
    const own = pyDeclared(folder);
    const above = folder === root || folder === dirname(folder) ? { names: new Set(), declared: false } : read(dirname(folder));
    const all = { names: new Set([...own.names, ...above.names]), declared: own.declared || above.declared };
    cache.set(folder, all);
    return all;
  };
  return read;
}

function pyDeclared(root) {
  const names = new Set();
  const add = (value) => { const name = /^[A-Za-z0-9][\w.-]*/.exec(value.trim())?.[0]; if (name) names.add(name.toLowerCase().replace(/[_.]/g, "-")); };
  let declared = false;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = join(root, entry.name);
    if (/^(?:requirements|constraints)[\w.-]*\.(?:txt|in)$/.test(entry.name)) { declared = true; readFileSync(file, "utf8").split("\n").filter((line) => !/^\s*(?:#|-|$)/.test(line)).forEach(add); }
    if (entry.name === "pyproject.toml" || entry.name === "Pipfile") {
      declared = true;
      const source = readFileSync(file, "utf8");
      // The strings can hold brackets themselves: "fastapi[standard]>=0.115".
      for (const block of source.matchAll(/(?:^|\n)\s*["']?[\w.-]+["']?\s*=\s*\[((?:[^\]"'#]|"[^"\n]*"|'[^'\n]*'|#[^\n]*)*)\]/g)) for (const quoted of block[1].replace(/#[^\n"']*$/gm, "").matchAll(/["']([^"'\n]+)["']/g)) add(quoted[1]);
      for (const table of source.matchAll(/(?:^|\n)\[(?:tool\.poetry\.(?:[\w.-]*dependencies)|packages|dev-packages)\]([\s\S]*?)(?=\n\[|$)/g)) for (const key of table[1].matchAll(/^\s*["']?([\w.-]+)["']?\s*=/gm)) add(key[1]);
    }
    if (entry.name === "setup.py" || entry.name === "setup.cfg") {
      declared = true;
      const source = readFileSync(file, "utf8");
      for (const block of source.matchAll(/(?:install_requires|extras_require|tests_require)\s*=\s*([[{][\s\S]*?[\]}])/g)) for (const quoted of block[1].matchAll(/["']([^"'\n]+)["']/g)) add(quoted[1]);
      for (const block of source.matchAll(/(?:^|\n)install_requires\s*=\s*\n((?:[ \t]+.+\n?)+)/g)) block[1].split("\n").forEach(add);
    }
  }
  return { names, declared };
}

export function scanImports(folder) {
  const root = resolve(folder);
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error(`Not a folder: ${folder}`);
  const { files, truncated } = walk(root);
  const hits = [];
  const skipped = [];
  let imports = 0;
  const projectsOf = jsProjects(root);
  const pythonOf = pyProjects(root);
  const pyLocal = new Set();
  for (const file of files) if (PY.test(file)) for (const part of relative(root, file).replace(PY, "").split(sep)) pyLocal.add(part);
  const workspaceNames = new Set(files.map(dirname).filter((at, index, all) => all.indexOf(at) === index).flatMap((at) => projectsOf(at).map((entry) => entry.manifest?.name).filter(Boolean)));

  for (const file of files) {
    const shown = relative(root, file).split(sep).join("/");
    if (statSync(file).size > MAX_BYTES) { skipped.push(shown); continue; }
    const source = readFileSync(file, "utf8");
    if (JS.test(file)) {
      const chain = projectsOf(dirname(file));
      for (const { name, line } of jsImports(source)) {
        imports += 1;
        const add = (verdict, detail) => hits.push({ file: shown, line, name, verdict, ...(detail ? { detail } : {}) });
        if (/^\.{1,2}(?:\/|$)/.test(name)) {
          const target = resolve(dirname(file), name.replace(/[?#].*$/, ""));
          // Build output is often absent from a fresh checkout; that says nothing about the import.
          if (BUILT.test(relative(root, target).split(sep).join("/") + "/") && !existsSync(target)) continue;
          if (/\.(?:css|scss|less|svg|png|jpe?g|gif|webp|glsl|wgsl|wasm|txt|md)$/.test(target) ? !existsSync(target) : !JS_ENDINGS.some((ending) => { const path = target + ending; return existsSync(path) && (ending !== "" || statSync(path).isFile()); }) && !/\.[cm]?jsx?$/.test(target)) add("no_file", "The relative path leads to no file.");
          else if (/\.[cm]?jsx?$/.test(target) && !existsSync(target) && ![".ts", ".tsx", ".mts", ".cts"].some((ending) => existsSync(target.replace(/\.[cm]?jsx?$/, ending)))) add("no_file", "The relative path leads to no file.");
          continue;
        }
        if (name.startsWith("node:")) { if (!isBuiltin(name)) add("no_builtin", `Node.js ${process.versions.node} has no built-in module with this name.`); continue; }
        if (/^(?:[a-z][a-z+.-]*:|\/|#|~\/|@\/|virtual:|\$)/i.test(name)) continue;
        const base = packageName(name);
        if (NODE.has(base)) continue;
        if (chain.some((entry) => entry.aliases.some((alias) => (alias.endsWith("*") ? name.startsWith(alias.slice(0, -1)) : alias === name)) || (entry.baseUrl && JS_ENDINGS.some((ending) => existsSync(join(entry.at, entry.baseUrl, name) + ending))))) continue;
        const manifests = chain.filter((entry) => entry.manifest);
        if (!manifests.length) continue;
        const listed = manifests.some(({ manifest }) => manifest.name === base || ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].some((key) => { const table = manifest[key]; return table && (Object.hasOwn(table, base) || Object.hasOwn(table, `@types/${base.replace(/^@/, "").replace("/", "__")}`)); }));
        if (listed || workspaceNames.has(base)) continue;
        const installed = chain.concat({ at: root }).some((entry) => existsSync(join(entry.at, "node_modules", base)));
        add(installed ? "transitive" : "undeclared", installed ? "Installed through another package, but not declared in package.json." : "Not in package.json and not installed.");
      }
    } else {
      const python = pythonOf(dirname(file));
      for (const { name, line } of pyImports(source)) {
        imports += 1;
        if (name.startsWith(".")) continue;
        const top = name.split(".")[0];
        if (!top || PY_STD.has(top) || pyLocal.has(top) || !python.declared) continue;
        const wanted = (PY_ALIAS[top] ?? top).toLowerCase().replace(/[_.]/g, "-");
        if ([...python.names].some((declared) => declared === wanted || declared === top.toLowerCase().replace(/_/g, "-") || declared.startsWith(wanted + "-") || declared.replace(/^python-|^py/, "") === wanted)) continue;
        hits.push({ file: shown, line, name: top, verdict: "undeclared", detail: "Not in the requirements or pyproject that cover this file." });
      }
    }
  }
  // One entry for each name: the same import in forty files is one problem.
  const grouped = new Map();
  for (const hit of hits) {
    const shownName = hit.verdict === "no_file" ? hit.name : JS.test(hit.file) && hit.verdict !== "no_builtin" ? packageName(hit.name) : hit.name;
    const key = `${hit.verdict}\n${shownName}\n${hit.verdict === "no_file" ? dirname(hit.file) : ""}`;
    const entry = grouped.get(key) ?? { name: shownName, verdict: hit.verdict, detail: hit.detail, count: 0, places: [] };
    entry.count += 1;
    if (entry.places.length < 5) entry.places.push({ file: hit.file, line: hit.line });
    grouped.set(key, entry);
  }
  const problems = [...grouped.values()];
  const missing = [...new Set(problems.filter((entry) => entry.verdict === "undeclared").map((entry) => entry.name))];
  return {
    schemaVersion: 1,
    files: files.length,
    imports,
    problems,
    skipped,
    truncated,
    misses: missing.map((name, index) => ({ id: `import-${index + 1}`, kind: "package", name })),
    limitations: ["Reads JavaScript, TypeScript and Python by pattern; an import built at run time is not seen.", "Python is checked only when the folder declares its dependencies.", "A declared package is not checked for safety, and nothing is looked up online."],
  };
}
