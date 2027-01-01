import { spawnSync } from "node:child_process";
import { closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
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
  return (args, { ok = false, input, encoding = "utf8", output = "pipe" } = {}) => {
    const done = spawnSync(path, [...SAFE, "-C", folder, ...args], { input, encoding, stdio: ["pipe", output, "pipe"], maxBuffer: 200_000_000, timeout: seconds * 1000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_PAGER: "cat", LC_ALL: "C" }, windowsHide: true });
    if (done.status === 0) return done.stdout;
    if (ok) return null;
    throw new Error(done.error?.message ?? (done.stderr.toString().trim().split("\n")[0] || `git ${args[0]} failed`));
  };
}

const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const inside = (root, path) => { const way = relative(root, path); return way === "" || (!way.startsWith("..") && !isAbsolute(way)); };

// The top folder of the repository, or null.
export function rootOf(folder) {
  try { return resolve(gitIn(resolve(folder), 5)(["rev-parse", "--show-toplevel"]).trim()); } catch { return null; }
}

// since: a moment; the diff then starts at what HEAD was at that moment. base: a branch, tag or commit.
export function readChanges(folder, { base, since, staged, seconds } = {}) {
  if (staged && base !== undefined) throw new Error("--staged cannot be combined with --base");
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
  if (staged) options.push("--cached");
  // Whole functions show which function a line belongs to; in a very large change the plain form is enough.
  let diff = git([...options, "--function-context", from, "--"], { ok: true });
  if (diff === null || diff.length > MAX_DIFF) diff = git([...options, from, "--"], { ok: true });
  const notes = [];
  if (diff === null) throw new Error("The change could not be read, or it is too large");
  if (diff.length > MAX_DIFF) { diff = diff.slice(0, diff.lastIndexOf("\ndiff --git ", MAX_DIFF) + 1); notes.push("The change is very large; only the first part was read."); }
  const parts = [diff];
  let left = 0;
  const untracked = staged ? [] : git(["ls-files", "--others", "--exclude-standard", "-z"]).split("\0").filter(Boolean).slice(0, 2000);
  for (const path of untracked) {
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
    if (staged) return false;
    const clean = path.replace(/\\/g, "/").replace(/^\.\//, "").replace(/[*?[\]]/g, "\\$&");
    return Boolean(git(["ls-files", "--others", "--ignored", "--exclude-standard", "--", `:(glob)**/${clean}${clean.endsWith("/") ? "**" : ""}`], { ok: true })?.trim());
  };
  return { root, from, diff: parts.join(""), notes, hidden, before: (path) => git(["show", `${from}:${path}`], { ok: true }) };
}

const folders = (path) => { try { return readdirSync(path); } catch { return []; } };
// Where installed Python packages lie, and for which version. Only read as text.
function pythonPlaces(root, project) {
  const places = [];
  let version = null;
  for (const at of [process.env.VIRTUAL_ENV, process.env.CONDA_PREFIX, join(project, ".venv"), join(project, "venv"), join(project, "env")].filter(Boolean)) {
    for (const lib of ["lib", "lib64"]) for (const name of folders(join(at, lib))) if (/^python3\.\d+$/.test(name) && existsSync(join(at, lib, name, "site-packages"))) { places.push(join(at, lib, name, "site-packages")); version ??= name.slice(6); }
    if (existsSync(join(at, "Lib", "site-packages"))) places.push(join(at, "Lib", "site-packages"));
    try { version ??= /^version(?:_info)?\s*=\s*(3\.\d+)/m.exec(readFileSync(join(at, "pyvenv.cfg"), "utf8"))?.[1] ?? null; } catch { /* no virtual environment */ }
  }
  try { version ??= /^(3\.\d+)/.exec(readFileSync(join(root, ".python-version"), "utf8").trim())?.[1] ?? null; } catch { /* not named */ }
  return { places: [...new Set(places)], version };
}

function checkPython(files, root, places, notes, seconds = 60, project = root) {
  if (!files.length) return { problems: [], checked: 0 };
  const path = program([...(places.version ? [`python${places.version}`] : []), "python3", ...(WINDOWS ? ["python"] : [])], project);
  if (!path) { notes.push("Python was not found, so names in Python code were not checked."); return { problems: [], checked: 0 }; }
  const helper = fileURLToPath(new URL("./python-names.py", import.meta.url));
  const request = { files: files.map((file) => ({ path: file.path, shown: file.shown, lines: [...file.lines] })), site: places.places, ownSite: !places.places.length, roots: [root, join(root, "src"), join(root, "lib"), join(root, "python")] };
  // -I and -S: no file of the project and no installed package can take part.
  const done = spawnSync(path, ["-I", "-S", helper], { input: JSON.stringify(request), encoding: "utf8", cwd: tmpdir(), maxBuffer: 50_000_000, timeout: seconds * 1000, windowsHide: true });
  let out = null;
  try { out = JSON.parse(done.stdout); } catch { /* reported below */ }
  if (!out || out.tooOld) { notes.push(out ? `Python ${out.python} is too old to check names in Python code; 3.10 or newer is needed.` : "The check of names in Python code did not finish."); return { problems: [], checked: 0 }; }
  for (const file of out.skipped) notes.push(`${file.path} was not checked: ${file.reason}.`);
  const other = places.version && !out.python.startsWith(`${places.version}.`);
  return { checked: out.checked, problems: out.problems.map(({ from, ...entry }) => (from === "python" ? { ...entry, detail: `${entry.detail.replace(/\.$/, "")} (Python ${out.python}).`, ...(other ? { certain: false } : {}) } : entry)) };
}

const nodeOf = (root) => { for (const name of [".nvmrc", ".node-version"]) try { const major = /^v?(\d+)/.exec(readFileSync(join(root, name), "utf8").trim())?.[1]; if (major) return major; } catch { /* not named */ } return null; };

// The JS and Python readers also follow imports into unchanged files. Give both
// the same view of the index. Read blobs directly to avoid checkout filters,
// symlinks and submodules, without touching the working tree or the index.
function copyIndex(git, folder, diffFiles) {
  const scripts = diffFiles.some((file) => isScript(file.path));
  const python = diffFiles.some((file) => file.path.endsWith(".py"));
  const packages = diffFiles.some((file) => isManifest(file.path));
  if (!scripts && !python && !packages) return;
  const metadata = new Set([".nvmrc", ".node-version", ".python-version", ".npmrc", ".yarnrc.yml", "pip.conf", "package-lock.json", "pnpm-lock.yaml", "yarn.lock", "uv.lock", "poetry.lock", "pdm.lock", "Cargo.lock", "Gemfile.lock"]);
  const files = [];
  for (const entry of git(["ls-files", "--stage", "-z"]).split("\0")) {
    if (!entry) continue;
    const [mode, id, stage] = entry.slice(0, entry.indexOf("\t")).split(" ");
    if (stage !== "0") throw new Error("Resolve conflicts before checking --staged");
    const path = entry.slice(entry.indexOf("\t") + 1);
    if (!mode.startsWith("100") || SKIP.test(path)) continue;
    const source = (scripts && isScript(path)) || (python && /\.pyi?$/.test(path));
    if (!source && !isManifest(path) && !metadata.has(basename(path))) continue;
    const target = resolve(folder, path);
    if (!inside(folder, target)) throw new Error("Invalid path in the index");
    files.push({ id, target });
  }
  if (!files.length) return;
  // Budget by bytes, not by file count. Send a single oversized blob straight to disk.
  const limit = 8_000_000;
  const ids = files.map(({ id }) => id + "\n").join("");
  const sizes = git(["cat-file", "--batch-check=%(objectsize)"], { input: ids }).split("\n");
  let batch = [], bytes = 0;
  for (const [i, file] of files.entries()) {
    if (!/^\d+$/.test(sizes[i])) throw new Error("Could not size a staged file");
    const size = Number(sizes[i]) + 100; // Include the object header and trailing newline.
    if (size > limit) {
      mkdirSync(dirname(file.target), { recursive: true });
      const output = openSync(file.target, "wx");
      try { git(["cat-file", "blob", file.id], { output }); } finally { closeSync(output); }
      continue;
    }
    if (bytes + size > limit) { writeBatch(git, batch); batch = []; bytes = 0; }
    batch.push(file);
    bytes += size;
  }
  if (batch.length) writeBatch(git, batch);
}

function writeBatch(git, files) {
  const input = files.map(({ id }) => id + "\n").join("");
  const data = git(["cat-file", "--batch"], { input, encoding: null });
  let offset = 0;
  for (const { id, target } of files) {
    const end = data.indexOf(10, offset);
    const [object, type, size] = data.toString("ascii", offset, end).split(" ");
    if (object !== id || type !== "blob" || !/^\d+$/.test(size)) throw new Error("Could not read a staged file");
    const next = end + 1 + Number(size);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, data.subarray(end + 1, next), { flag: "wx" });
    offset = next + 1;
  }
}

export async function inspectWorkspace(folder, options = {}) {
  const changes = readChanges(folder, options);
  changes.files = parseDiff(changes.diff);
  if (!options.staged || !changes.diff) return inspect(changes, changes.root, options);
  const snapshot = mkdtempSync(join(tmpdir(), "halluciforge-index-"));
  try {
    const root = realpathSync(snapshot);
    copyIndex(gitIn(changes.root, options.seconds), root, changes.files);
    return await inspect(changes, root, options);
  } finally {
    rmSync(snapshot, { recursive: true, force: true });
  }
}

async function inspect(changes, root, { online = false, only, fetcher, seconds }) {
  const { notes, files } = changes;
  const counts = (file) => file.status !== "deleted" && !file.binary && !SKIP.test(file.path) && (!only || only(file.path));
  const changed = files.filter(counts).map((file) => ({ path: join(root, file.path), shown: file.path, lines: new Set(file.hunks.flatMap((hunk) => hunk.lines.filter((line) => line.op === "+").map((line) => line.line))) })).filter((file) => file.lines.size && existsSync(file.path) && inside(root, realpathSync(file.path)));

  // Relative imports and lock files belong to the snapshot. Installed dependencies stay in the project.
  const installedAt = (folder) => root !== changes.root && inside(root, folder) ? join(changes.root, relative(root, folder)) : folder;
  const places = pythonPlaces(root, changes.root);
  const python = checkPython(changed.filter((file) => file.shown.endsWith(".py")), root, places, notes, seconds, changes.root);
  const reader = createReader(installedAt);
  const wanted = nodeOf(root);
  const scripts = changed.filter((file) => isScript(file.shown)).map((file) => checkScript(file, reader, { sameNode: !wanted || wanted === process.versions.node.split(".")[0] }));

  const site = places.places.map((path) => ({ entries: folders(path) }));
  const added = files.filter((file) => counts(file) && isManifest(file.path)).flatMap((file) => { let after = null; try { after = readFileSync(join(root, file.path), "utf8"); } catch { /* unreadable */ } return addedPackages(file.path, file.status === "added" ? null : changes.before(file.from ?? file.path), after); }).filter((entry, index, all) => all.findIndex((other) => other.name === entry.name && other.ecosystem === entry.ecosystem) === index).slice(0, 200);
  // Also respect untracked private registry settings when checking the index.
  const open = added.map((entry) => ({ entry, local: seenLocally(entry, root, site, installedAt), hidden: privateSource(entry, root, homedir()) || (root !== changes.root && privateSource(entry, changes.root, homedir())) }));
  const answers = online ? await lookUpAll(open.filter((item) => !item.hidden).map((item) => item.entry), fetcher ? { fetcher } : {}) : [];
  const packages = open.map(({ entry, local, hidden }) => {
    const answer = online && !hidden ? answers.shift() : {};
    const like = lookalike(entry.name, entry.ecosystem);
    const note = answer.note ?? (hidden ? "It comes from a private registry, so it was not looked up." : answer.exists === undefined && like ? `The name is one letter away from the well-known ${like}.` : undefined);
    return { name: entry.name, path: entry.path, ...(answer.exists !== undefined ? { exists: answer.exists } : local && !like ? { exists: true } : {}), ...(answer.suspicious ? { suspicious: answer.suspicious } : {}), ...(note ? { note } : {}), ...(!answer.exists && like && !hidden ? { like } : {}) };
  });
  if (added.length && !online && packages.some((entry) => entry.exists === undefined)) notes.push(`${packages.filter((entry) => entry.exists === undefined).length} added package(s) not looked up: ${packages.filter((entry) => entry.exists === undefined).map((entry) => entry.name).slice(0, 5).join(", ")}. Pass --online to ask the public registry.`);
  return {
    root: changes.root, from: changes.from, diff: changes.diff, files, hidden: changes.hidden,
    packages, missingNames: [...python.problems, ...scripts.flatMap((result) => result.problems)].slice(0, 500),
    checkedNames: python.checked + scripts.reduce((sum, result) => sum + result.checked, 0), notes,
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
