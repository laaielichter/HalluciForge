import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDiff } from "./diff-evidence.mjs";
import { addedPackages, isManifest, lookalike, lookUpAll, privateSource, seenLocally } from "./packages.mjs";
import { checkScript, createReader, isScript } from "./script-names.mjs";

// Collects from a git repository what hf_audit_report cannot see by itself: the diff, added packages, and names in the
// changed code that do not exist. It only reads. The programs it starts are git and Python, both taken from outside the
// repository, and no code of the project or of a package is run.
const MAX_DIFF = 5_000_000;
const MAX_NEW_FILE = 1_000_000;
const SKIP = /(?:^|\/)(?:node_modules|vendor|dist|build|out|site-packages|\.venv|venv|__pycache__|third_party)\//;
const WINDOWS = process.platform === "win32";

// A program from PATH, but never one that lies in the folder under test.
function program(names, outside) {
  const endings = WINDOWS ? [".exe"] : [""];
  for (const name of names) for (const folder of (process.env.PATH ?? process.env.Path ?? "").split(delimiter)) {
    if (!isAbsolute(folder)) continue;
    for (const ending of endings) {
      const path = join(folder, name + ending);
      try { if (!statSync(path).isFile()) continue; const real = realpathSync(path); if (outside && !relative(outside, real).startsWith("..") && !isAbsolute(relative(outside, real))) continue; return path; } catch { /* not here */ }
    }
  }
  return null;
}

const SAFE = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.quotePath=false", "-c", "color.ui=false"];
function gitIn(folder, seconds = 60) {
  const path = program(["git"], folder);
  if (!path) throw new Error("git was not found");
  return (args, { ok = false } = {}) => {
    const done = spawnSync(path, [...SAFE, "-C", folder, ...args], { encoding: "utf8", maxBuffer: 200_000_000, timeout: seconds * 1000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_PAGER: "cat", LC_ALL: "C" }, windowsHide: true });
    if (done.status === 0) return done.stdout;
    if (ok) return null;
    throw new Error(done.error?.message ?? (done.stderr.trim().split("\n")[0] || `git ${args[0]} failed`));
  };
}

const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const inside = (root, path) => { const way = relative(root, path); return way === "" || (!way.startsWith("..") && !isAbsolute(way)); };

// The top folder of the repository, or null.
export function rootOf(folder) {
  try { return resolve(gitIn(resolve(folder), 5)(["rev-parse", "--show-toplevel"]).trim()); } catch { return null; }
}

// since: a moment; the diff then starts at what HEAD was at that moment. base: a branch, tag or commit.
export function readChanges(folder, { base, since, seconds } = {}) {
  const start = resolve(folder);
  if (!existsSync(start)) throw new Error(`Not a folder: ${folder}`);
  const root = resolve(gitIn(start, seconds)(["rev-parse", "--show-toplevel"]).trim());
  const git = gitIn(root, seconds);
  if (base?.startsWith("-")) throw new Error(`Not a branch or commit: ${base}`);
  const head = git(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], { ok: true })?.trim() ?? null;
  let from = head ?? EMPTY_TREE;
  if (base) {
    const commit = git(["rev-parse", "--verify", "--quiet", `${base}^{commit}`], { ok: true })?.trim();
    if (!commit) throw new Error(`Not a branch or commit: ${base}`);
    // Only what was changed here, not what happened on the other branch in the meantime.
    from = (head && git(["merge-base", commit, head], { ok: true })?.trim()) || commit;
  } else if (since && head) from = git(["rev-parse", "--verify", "--quiet", `HEAD@{${since}}^{commit}`], { ok: true })?.trim() || head;

  const options = ["diff", "--no-ext-diff", "--no-textconv", "--no-color", "-M", "--src-prefix=a/", "--dst-prefix=b/"];
  // Whole functions show which function a line belongs to; in a very large change the plain form is enough.
  let diff = git([...options, "--function-context", from, "--"], { ok: true });
  if (diff === null || diff.length > MAX_DIFF) diff = git([...options, from, "--"], { ok: true });
  const notes = [];
  if (diff === null) throw new Error("The change could not be read, or it is too large");
  if (diff.length > MAX_DIFF) { diff = diff.slice(0, diff.lastIndexOf("\ndiff --git ", MAX_DIFF) + 1); notes.push("The change is very large; only the first part was read."); }
  const parts = [diff];
  let left = 0;
  for (const path of git(["ls-files", "--others", "--exclude-standard", "-z"]).split("\0").filter(Boolean).slice(0, 2000)) {
    const full = join(root, path);
    let source = null;
    try { const info = lstatSync(full); if (info.isFile() && info.size <= MAX_NEW_FILE) source = readFileSync(full); } catch { /* gone again */ }
    if (source === null || parts.length > 1000) { left += 1; continue; }
    const name = /["\\\n\t]/.test(path) ? JSON.stringify(`b/${path}`) : `b/${path}`;
    if (source.includes(0)) { parts.push(`diff --git ${name.replace("b/", "a/")} ${name}\nnew file mode 100644\nBinary files /dev/null and ${name} differ\n`); continue; }
    const lines = source.toString("utf8").replace(/\n$/, "").split("\n");
    parts.push(`diff --git ${name.replace("b/", "a/")} ${name}\nnew file mode 100644\n--- /dev/null\n+++ ${name}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((line) => `+${line}`).join("\n")}\n`);
  }
  if (left) notes.push(`${left} new file${left === 1 ? " was" : "s were"} too large or too many to read.`);
  // Files that git ignores, or that lie outside the repository, can change without showing here.
  const hidden = (path) => {
    if (/^(?:~|[A-Za-z]:|[\\/]|\.\.)/.test(path) && !inside(root, resolve(root, path))) return true;
    const clean = path.replace(/\\/g, "/").replace(/^\.\//, "").replace(/[*?[\]]/g, "\\$&");
    return Boolean(git(["ls-files", "--others", "--ignored", "--exclude-standard", "--", `:(glob)**/${clean}${clean.endsWith("/") ? "**" : ""}`], { ok: true })?.trim());
  };
  return { root, from, diff: parts.join(""), notes, hidden, before: (path) => git(["show", `${from}:${path}`], { ok: true }) };
}

const folders = (path) => { try { return readdirSync(path); } catch { return []; } };
const ENV_DIRS = [".venv", "venv", "env"];
// Where installed Python packages lie, and for which version. Only read as text.
// For an implicitly discovered local environment, do not follow a directory outside the repository.
function pythonPlaces(root, environments = [process.env.VIRTUAL_ENV, process.env.CONDA_PREFIX, ...ENV_DIRS.map((name) => join(root, name))], within = null) {
  const places = [];
  let version = null;
  const permitted = (path) => {
    if (!within) return true;
    try { return inside(within, realpathSync(path)); } catch { return false; }
  };
  const add = (path) => {
    if (!existsSync(path) || !permitted(path)) return false;
    if (within) {
      try { if (!statSync(path).isDirectory()) return false; places.push(realpathSync(path)); } catch { return false; }
    } else places.push(path);
    return true;
  };
  for (const at of environments.filter(Boolean)) {
    for (const lib of ["lib", "lib64"]) if (permitted(join(at, lib))) for (const name of folders(join(at, lib))) {
      if (/^python3\.\d+$/.test(name) && add(join(at, lib, name, "site-packages"))) version ??= name.slice(6);
    }
    add(join(at, "Lib", "site-packages"));
    try { if (permitted(join(at, "pyvenv.cfg"))) version ??= /^version(?:_info)?\s*=\s*(3\.\d+)/m.exec(readFileSync(join(at, "pyvenv.cfg"), "utf8"))?.[1] ?? null; } catch { /* no virtual environment */ }
  }
  try { if (permitted(join(root, ".python-version"))) version ??= /^(3\.\d+)/.exec(readFileSync(join(root, ".python-version"), "utf8").trim())?.[1] ?? null; } catch { /* not named */ }
  return { places: [...new Set(places)], version };
}

// A changed file may belong to a project in a subdirectory. Resolve the nearest usable
// local environment once per directory; without one, keep the original workspace fallback.
// The interpreter itself still comes from PATH outside the repository in checkPython.
function pythonPlacesFor(root) {
  const realRoot = realpathSync(root);
  const byFolder = new Map();
  let fallback;
  return (file) => {
    const visited = [];
    let result;
    for (let at = dirname(file); ; at = dirname(at)) {
      if (!inside(root, at)) { result = fallback ??= pythonPlaces(root); break; }
      if (byFolder.has(at)) { result = byFolder.get(at); break; }
      visited.push(at);
      for (const name of ENV_DIRS) {
        const candidate = join(at, name);
        try { if (!inside(realRoot, realpathSync(candidate))) continue; } catch { continue; }
        const found = pythonPlaces(at, [candidate], realRoot);
        if (found.places.length) { result = found; break; }
      }
      if (result) break;
      if (at === root || at === dirname(at)) { result = fallback ??= pythonPlaces(root); break; }
    }
    for (const at of visited) byFolder.set(at, result);
    return result;
  };
}

function checkPython(files, root, places, notes, seconds = 60) {
  if (!files.length) return { problems: [], checked: 0 };
  const path = program([...(places.version ? [`python${places.version}`] : []), "python3", ...(WINDOWS ? ["python"] : [])], root);
  if (!path) { notes.push("Python was not found, so names in Python code were not checked."); return { problems: [], checked: 0 }; }
  const helper = fileURLToPath(new URL("./python-names.py", import.meta.url));
  const request = { files: files.map((file) => ({ path: file.path, shown: file.shown, lines: [...file.lines] })), site: places.places, ownSite: !places.places.length, roots: [root, join(root, "src"), join(root, "lib"), join(root, "python")] };
  // -I and -S: no file of the project and no installed package can take part.
  const done = spawnSync(path, ["-I", "-S", helper], { input: JSON.stringify(request), encoding: "utf8", cwd: tmpdir(), maxBuffer: 50_000_000, timeout: Math.max(1, Math.floor(seconds * 1000)), windowsHide: true });
  let out = null;
  try { out = JSON.parse(done.stdout); } catch { /* reported below */ }
  if (!out || out.tooOld) { notes.push(out ? `Python ${out.python} is too old to check names in Python code; 3.10 or newer is needed.` : "The check of names in Python code did not finish."); return { problems: [], checked: 0 }; }
  for (const file of out.skipped) notes.push(`${file.path} was not checked: ${file.reason}.`);
  const other = places.version && !out.python.startsWith(`${places.version}.`);
  return { checked: out.checked, problems: out.problems.map(({ from, ...entry }) => (from === "python" ? { ...entry, detail: `${entry.detail.replace(/\.$/, "")} (Python ${out.python}).`, ...(other ? { certain: false } : {}) } : entry)) };
}

const nodeOf = (root) => { for (const name of [".nvmrc", ".node-version"]) try { const major = /^v?(\d+)/.exec(readFileSync(join(root, name), "utf8").trim())?.[1]; if (major) return major; } catch { /* not named */ } return null; };

export async function inspectWorkspace(folder, { base, since, online = false, only, fetcher, seconds } = {}) {
  const changes = readChanges(folder, { base, since, seconds });
  const { root, notes } = changes;
  const files = parseDiff(changes.diff);
  const counts = (file) => file.status !== "deleted" && !file.binary && !SKIP.test(file.path) && (!only || only(file.path));
  const changed = files.filter(counts).map((file) => ({ path: join(root, file.path), shown: file.path, lines: new Set(file.hunks.flatMap((hunk) => hunk.lines.filter((line) => line.op === "+").map((line) => line.line))) })).filter((file) => file.lines.size && existsSync(file.path) && inside(root, realpathSync(file.path)));

  const placesFor = pythonPlacesFor(root);
  const groups = new Map();
  for (const file of changed.filter((file) => file.shown.endsWith(".py"))) {
    const places = placesFor(file.path);
    const key = JSON.stringify(places);
    if (!groups.has(key)) groups.set(key, { places, files: [] });
    groups.get(key).files.push(file);
  }
  const python = [];
  // Multiple environments must not extend the previous Python timeout into a timeout per group.
  const deadline = performance.now() + (seconds ?? 60) * 1000;
  const pending = [...groups.values()];
  for (const [index, { places, files }] of pending.entries()) {
    const remaining = deadline - performance.now();
    if (remaining <= 0) {
      const count = pending.slice(index).reduce((sum, group) => sum + group.files.length, 0);
      notes.push(`The Python name check reached its time limit; ${count} file(s) in remaining environments were not checked.`);
      break;
    }
    python.push(checkPython(files, root, places, notes, remaining / 1000));
  }
  const reader = createReader();
  const wanted = nodeOf(root);
  const scripts = changed.filter((file) => isScript(file.shown)).map((file) => checkScript(file, reader, { sameNode: !wanted || wanted === process.versions.node.split(".")[0] }));

  const sites = new Map();
  const siteFor = (entry) => placesFor(join(root, entry.path)).places.map((path) => {
    if (!sites.has(path)) sites.set(path, { entries: folders(path) });
    return sites.get(path);
  });
  const packageKey = (entry) => JSON.stringify([entry.ecosystem, entry.ecosystem === "pypi" ? entry.name.toLowerCase().replace(/[-_.]+/g, "-") : entry.name]);
  // A Python dependency named in two manifests can have different local evidence.
  // Still ask the public registry at most once per public package, and never for
  // a name for which any inspected manifest identifies a private source.
  const added = files.filter((file) => counts(file) && isManifest(file.path)).flatMap((file) => { let after = null; try { after = readFileSync(join(root, file.path), "utf8"); } catch { /* unreadable */ } return addedPackages(file.path, file.status === "added" ? null : changes.before(file.from ?? file.path), after); }).filter((entry, index, all) => all.findIndex((other) => packageKey(other) === packageKey(entry) && (entry.ecosystem !== "pypi" || other.path === entry.path)) === index).slice(0, 200);
  const open = added.map((entry) => ({ entry, local: seenLocally(entry, root, entry.ecosystem === "pypi" ? siteFor(entry) : []), hidden: privateSource(entry, root, homedir()) }));
  const privateKeys = new Set(open.filter((item) => item.hidden).map(({ entry }) => packageKey(entry)));
  const publicEntries = online ? [...new Map(open.filter(({ entry }) => !privateKeys.has(packageKey(entry))).map(({ entry }) => [packageKey(entry), entry])).values()] : [];
  const answers = online ? await lookUpAll(publicEntries, fetcher ? { fetcher } : {}) : [];
  const answerByPackage = new Map(publicEntries.map((entry, index) => [packageKey(entry), answers[index]]));
  const packages = open.map(({ entry, local, hidden }) => {
    const key = packageKey(entry);
    const privateName = privateKeys.has(key);
    const answer = online && !privateName ? answerByPackage.get(key) ?? {} : {};
    const like = lookalike(entry.name, entry.ecosystem);
    const privateNote = hidden ? "It comes from a private registry, so it was not looked up." : "Another changed manifest uses a private registry for this name, so it was not looked up.";
    const note = answer.note ?? (privateName ? privateNote : answer.exists === undefined && like ? `The name is one letter away from the well-known ${like}.` : undefined);
    return { name: entry.name, path: entry.path, ...(answer.exists !== undefined ? { exists: answer.exists } : local && !like ? { exists: true } : {}), ...(answer.suspicious ? { suspicious: answer.suspicious } : {}), ...(note ? { note } : {}), ...(!answer.exists && like && !privateName ? { like } : {}) };
  });
  if (added.length && !online && packages.some((entry) => entry.exists === undefined)) notes.push(`${packages.filter((entry) => entry.exists === undefined).length} added package(s) not looked up: ${packages.filter((entry) => entry.exists === undefined).map((entry) => entry.name).slice(0, 5).join(", ")}. Pass --online to ask the public registry.`);
  return {
    root, from: changes.from, diff: changes.diff, files, hidden: changes.hidden,
    packages, missingNames: [...python.flatMap((result) => result.problems), ...scripts.flatMap((result) => result.problems)].slice(0, 500),
    checkedNames: python.reduce((sum, result) => sum + result.checked, 0) + scripts.reduce((sum, result) => sum + result.checked, 0), notes,
  };
}

// The place of a path that a session named, seen from the root of the repository. Null when it lies outside.
export function placeIn(root, cwd, path) {
  let full = resolve(cwd, path);
  // The native form also turns a short Windows name (RUNNER~1) into the long one that git gives.
  const real = realpathSync.native;
  try { full = real(full); } catch { try { full = join(real(join(full, "..")), basename(full)); } catch { /* the folder is gone too */ } }
  return inside(root, full) ? relative(root, full).split(sep).join("/") : null;
}
