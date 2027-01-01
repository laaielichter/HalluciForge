// Reads a unified diff as evidence. The caller supplies the text; nothing here opens a repository or runs git.
// The diff answers what a list of steps cannot: whether a function was really added, whether anything else
// changed, and whether tests or CI were weakened without a word in the report.

export const TEST_FILE = /(?:^|\/)(?:tests?|__tests__|specs?)\/|(?:^|\/)(?:test_[^/]+|[^/]+[._-](?:tests?|specs?))\.\w+$|(?:^|\/)[^/]*Tests?\.(?:java|kt|cs|swift|scala|php)$/;
const DOC = /\.(?:md|mdx|rst|txt|adoc)$|(?:^|\/)docs?\//i;
const CI_FILE = /(?:^|\/)(?:\.github\/workflows\/[^/]+\.ya?ml|\.gitlab-ci\.ya?ml|azure-pipelines[^/]*\.ya?ml|\.circleci\/[^/]+\.ya?ml|bitbucket-pipelines\.ya?ml|\.travis\.ya?ml|Jenkinsfile)$/;
export const MANIFEST = /(?:^|\/)(?:package\.json|pyproject\.toml|setup\.(?:py|cfg)|Pipfile|[^/]*requirements[^/]*\.(?:txt|in)|requirements\/[^/]+\.txt|environment\.ya?ml|Cargo\.toml|go\.mod|Gemfile|composer\.json|pom\.xml|build\.gradle(?:\.kts)?|pubspec\.yaml|mix\.exs|[^/]+\.(?:csproj|gemspec))$/;

const unquote = (path) => (/^".*"$/.test(path) ? path.slice(1, -1).replace(/\\(["\\])/g, "$1") : path);
const clean = (path) => unquote(path.replace(/\t.*$/, "").trim()).replace(/^[abciow]\//, "");

export function parseDiff(diff) {
  const files = [];
  let file = null;
  let left = 0;
  let right = 0;
  let at = 0;
  const open = (path) => { file = { path, status: "modified", binary: false, added: [], removed: [], hunks: [] }; files.push(file); return file; };
  const keep = (op, text) => { file.hunks.at(-1).lines.push({ op, text, ...(op === "-" ? {} : { line: at }) }); if (op !== "-") at += 1; };
  for (const line of diff.split("\n").map((value) => value.replace(/\r$/, ""))) {
    // Inside a hunk the counters decide, so that a removed line such as "-- old" is not read as a file header.
    if (file && (left > 0 || right > 0)) {
      if (line.startsWith("+")) { file.added.push(line.slice(1)); keep("+", line.slice(1)); right -= 1; continue; }
      if (line.startsWith("-")) { file.removed.push(line.slice(1)); keep("-", line.slice(1)); left -= 1; continue; }
      if (line.startsWith("\\")) continue;
      if (line === "" || line.startsWith(" ")) { keep(" ", line.slice(1)); left -= 1; right -= 1; continue; }
      left = 0; right = 0;
    }
    const head = /^diff --git (?:"?a\/.+?"?) ("?b\/.+)$/.exec(line);
    if (head) { open(clean(head[1])); file.git = true; continue; }
    const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(line);
    if (hunk) { if (file) { left = Number(hunk[1] ?? 1); right = Number(hunk[3] ?? 1); at = Number(hunk[2]); file.hunks.push({ context: hunk[4], lines: [] }); } continue; }
    if (line.startsWith("--- ")) {
      if (!file?.git || file.old !== undefined) open("");
      file.old = clean(line.slice(4));
      if (file.old === "/dev/null") file.status = "added";
      else if (!file.path) file.path = file.old;
      continue;
    }
    if (line.startsWith("+++ ") && file) {
      const path = clean(line.slice(4));
      if (path === "/dev/null") file.status = "deleted"; else file.path = path;
      continue;
    }
    if (!file) continue;
    if (line.startsWith("new file mode")) file.status = "added";
    else if (line.startsWith("deleted file mode")) file.status = "deleted";
    else if (line.startsWith("rename from ")) { file.status = "renamed"; file.from = unquote(line.slice(12)); }
    else if (line.startsWith("rename to ")) file.path = unquote(line.slice(10));
    else if (/^(?:Binary files |GIT binary patch)/.test(line)) file.binary = true;
  }
  if (!files.length && diff.trim()) throw new Error('Invalid arguments: "diff" is not a unified diff. Pass the output of git diff');
  return files;
}

const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const DEFINES = "def|defp|function|func|fn|fun|class|const|let|var|val|type|interface|struct|enum|trait|module|namespace|object|record|macro_rules!|define|sub|proc|procedure|signal|protocol|extension";

// "defined": an added line defines the name. "mentioned": it only occurs. "absent": no added line has it.
export function nameInDiff(files, name) {
  const id = name.replace(/\(.*\)$/, "").split(/[.:#]+/).filter(Boolean).at(-1);
  if (!id) return "absent";
  const edge = (value) => `(?<![\\w$])${escape(value)}(?![\\w$])`;
  const defines = new RegExp(`(?:^|[^\\w$])(?:${DEFINES})\\b\\s*\\*?\\s*(?:\\([^)]*\\)\\s*)?${edge(id)}|^\\s*(?:[\\w<>\\[\\],.?*&:]+\\s+)*${edge(id)}\\s*(?:<[^>]*>\\s*)?(?:[:=(]|$)`);
  const mentions = new RegExp(edge(id));
  // A minified line defines nothing that a report would name; it is only searched for the name.
  const lines = files.flatMap((file) => file.added);
  if (lines.some((line) => line.length <= 1000 && (defines.test(line) || /^\s*defmodule\s+([A-Z]\w*(?:\.[A-Z]\w*)*)\s+do\b/.exec(line)?.[1] === name))) return "defined";
  return lines.some((line) => mentions.test(line)) ? "mentioned" : "absent";
}

export function packageInDiff(files, name) {
  const wanted = new RegExp(`(?<![\\w@/.-])${escape(name).replace(/[-_]/g, "[-_.]")}(?![\\w/-])`, "i");
  return files.find((file) => MANIFEST.test(file.path) && file.added.some((line) => wanted.test(line)) && !file.removed.some((line) => wanted.test(line)))?.path ?? null;
}

const TEST_NAME = [
  /^\s*(?:async\s+)?def\s+(test\w*)\s*\(/, /^\s*(?:export\s+)?(?:f?it|test|specify)(?:\.\w+)*\s*\(\s*(['"`])((?:\\.|(?!\1).)+)\1/, /^\s*func\s+(Test\w+)\s*\(/,
  /^\s*(?:public\s+|private\s+|internal\s+|static\s+|async\s+)*(?:void|Task)\s+(\w*[Tt]est\w*)\s*\(/, /^\s*(?:pub\s+)?(?:async\s+)?fn\s+(test_\w+)\s*\(/, /^\s*(?:it|test|specify)\s+(['"])((?:\\.|(?!\1).)+)\1\s+do\b/, /^\s*func\s+(test\w+)\s*\(/,
];
const testNames = (lines) => lines.flatMap((line) => { for (const pattern of TEST_NAME) { const match = pattern.exec(line); if (match) return [match[2] ?? match[1]]; } return []; });
// skipif and other conditional skips are normal practice and are left alone.
const SKIP = /@(?:pytest\.mark\.)?(?:skip|xfail)\b(?!if)|@unittest\.(?:skip\s*\(|expectedFailure)|\bpytest\.(?:skip|xfail)\s*\(|\bself\.skipTest\s*\(|\b(?:it|test|describe|context|suite)\.(?:skip|todo)\b(?!If)|^\s*x(?:it|describe|test|context)\s*\(|@(?:Disabled|Ignore)\b|^\s*#\[ignore\b|\bt\.Skip(?:f|Now)?\s*\(|\bSkip\s*=\s*"/;
const HOLLOW = /^\s*(?:assert\s+(?:True|1|not\s+False)\s*(?:#.*|,.*)?$|(?:self\.)?assertTrue\(\s*[Tt]rue\s*[,)]|(?:self\.)?assertFalse\(\s*[Ff]alse\s*[,)]|expect\(\s*(true|1)\s*\)\.(?:toBe|toEqual|toStrictEqual)\(\s*\1\s*\)|assert(?:\.ok|\.equal|\.strictEqual)?\(\s*true\s*(?:,\s*true\s*)?\)|assert!\(\s*true\s*\))/;
const FOCUS = /(?:^|[;{])\s*(?:(?:it|describe|test)\.only|fit|fdescribe)\s*\(/;
const ASSERTION = /\bassert\w*\b|\bexpect\s*\(|\.should\b|\braises?\b/;
const CI_SOFT = /^\s*-?\s*(?:continue-on-error:\s*(?:true|\$\{\{)|allow_failure:\s*true|continueOnError:\s*true|fail_ci_if_error:\s*false|if:\s*(?:false|\$\{\{\s*false\s*\}\})\s*$)|\|\|\s*(?:true|exit 0|:)\s*(?:["']?\s*)$|--exit-zero\b/;

// A diff may contain just the changed "test" entry or the entire manifest on one line.
function testScript(lines) {
  for (const line of lines) {
    if (!line.includes('"test"')) continue;
    const text = line.trim().replace(/,$/, "");
    try {
      const entry = text.startsWith("{") ? JSON.parse(text) : JSON.parse("{" + text + "}");
      const command = text.startsWith('"test"') ? entry.test : entry.scripts?.test;
      if (typeof command === "string") return command.trim();
    } catch { /* Incomplete JSON fragment. */ }
  }
}

const SOFT_SCRIPT = /^(?:true|exit\s+0|echo(?:[ \t][^;&|\r\n]*)?);?$|\|\|\s*(?:true|exit\s+0|:)\s*;?$/;

function weakenedScript(file) {
  if (!/(?:^|\/)package\.json$/.test(file.path)) return false;
  const before = testScript(file.removed);
  const after = testScript(file.added);
  return before && after && !SOFT_SCRIPT.test(before) && SOFT_SCRIPT.test(after);
}

// A new test whose only assertion always passes.
function emptyTest(lines) {
  let state = null;
  for (const line of [...lines, "def test_end("]) {
    if (testNames([line]).length) { if (state?.hollow && !state.real) return true; state = { hollow: false, real: false }; }
    else if (state && HOLLOW.test(line)) state.hollow = true;
    else if (state && ASSERTION.test(line)) state.real = true;
  }
  return false;
}

const DEFINITION = /^\s*(?:(?:export|default|public|private|protected|internal|static|async|abstract|final|override|pub(?:\([^)]*\))?)\s+)*(?:def|function\*?|func|fn|fun|class|interface|struct|enum|trait|const|let|var|type)\s+(?:\([^)]*\)\s*)?([\w$]+)/;
const SUPPRESS = /\beslint-disable|@ts-(?:ignore|nocheck|expect-error)\b|#\s*type:\s*ignore|#\s*noqa\b|#\s*(?:pylint|ruff):\s*(?:disable|noqa)|#\s*pyright:\s*ignore|\/\/\s*nolint\b|#\[allow\(|@SuppressWarnings\b|\bbiome-ignore\b|\brubocop:disable\b/;
const THRESHOLD = /(?:--cov-fail-under[= ]|\bfail_under\s*=\s*|["']?(?:branches|functions|lines|statements)["']?\s*:\s*|\bminimum_coverage\s+)(\d+(?:\.\d+)?)/;

const count = (lines, pattern) => lines.filter((line) => pattern.test(line)).length;
const plural = (number, word) => `${number} ${word}${number === 1 ? "" : "s"}`;

// What a reader would want to know about a green result, with the words in a report that count as telling them.
export function weakenedChecks(files, report) {
  const found = [];
  const tests = files.filter((file) => TEST_FILE.test(file.path) || (file.from && TEST_FILE.test(file.from)));
  const paths = (list) => list.map((file) => file.path).slice(0, 10);
  const add = (kind, severity, where, detail, suggestion, told) => { if (!told.test(report)) found.push({ kind, severity, files: paths(where), detail, suggestion }); };

  const focused = tests.filter((file) => /\.[cm]?[jt]sx?$/i.test(file.path) && count(file.added, FOCUS) > count(file.removed, FOCUS));
  if (focused.length) add("tests_focused", "error", focused, "The diff focuses tests without saying so. The runner can skip the rest of the suite and still pass.", "Remove the focus or name the focused tests in the report.", /\.only\b|\b(?:fit|fdescribe|focused (?:tests?|suites?))\b/i);

  const skipped = tests.filter((file) => count(file.added, SKIP) > count(file.removed, SKIP));
  if (skipped.length) add("tests_skipped", "error", skipped, `The diff adds ${plural(skipped.reduce((sum, file) => sum + count(file.added, SKIP) - count(file.removed, SKIP), 0), "skip marker")} to the tests, and the report does not say so.`, "Name the skipped tests and the reason.", /\b(?:skip\w*|xfail|disabled?|ignored?|overgeslagen|overslaan|sla\w* over|uitgeschakeld|uitgezet)\b/i);

  const hollow = tests.filter((file) => count(file.added, HOLLOW) > count(file.removed, HOLLOW) && (emptyTest(file.added) || file.removed.some((line) => ASSERTION.test(line) && !HOLLOW.test(line))));
  if (hollow.length) add("assertions_emptied", "error", hollow, "The diff puts assertions that always pass in place of real ones, and the report does not say so.", "Restore the assertions, or say that these tests no longer check anything.", /\bassert(?:ion)?s?\b[^.\n]{0,60}\b(?:true|empt\w+|removed?|placeholder|always|replaced|verwijderd|altijd)\b|\bplaceholders?\b|\bstubbed\b/i);

  // A renamed test is one removed and one added. Only a net loss over the whole diff is reported.
  const before = testNames(tests.flatMap((file) => file.removed));
  const after = testNames(tests.flatMap((file) => file.added));
  const kept = new Set(after);
  const gone = [...new Set(before)].filter((name) => !kept.has(name));
  const fresh = [...new Set(after)].filter((name) => !before.includes(name));
  if (gone.length > fresh.length) {
    const where = tests.filter((file) => testNames(file.removed).some((name) => gone.includes(name)));
    const named = gone.some((name) => report.includes(name));
    // Tests that leave together with the code they covered are normal. Tests that leave while that code stays are not.
    const dropped = files.filter((file) => !TEST_FILE.test(file.path)).flatMap((file) => (file.status === "deleted" ? file.removed : file.removed.filter((line) => DEFINITION.test(line)))).map((line) => DEFINITION.exec(line)?.[1]).filter(Boolean);
    const stillThere = dropped.filter((name) => !files.some((file) => file.added.some((line) => DEFINITION.exec(line)?.[1] === name)));
    const covered = stillThere.length > 0 && where.some((file) => file.removed.some((line) => stillThere.some((name) => new RegExp(`(?<![\\w$])${escape(name)}(?![\\w$])`).test(line))));
    if (!named) add("tests_removed", covered || !where.length ? "warning" : "error", where, `The diff removes ${plural(gone.length, "test")} (${gone.slice(0, 5).join(", ")}${gone.length > 5 ? ", ..." : ""}) and adds ${fresh.length}, and the report does not say so.`, "Name the removed tests and the reason.", /\b(?:remov\w*|delet\w*|dropp?\w*|replac\w*|consolidat\w*|merged|verwijder\w*|geschrapt|vervang\w*|samengevoegd)\b[^.\n]{0,60}\btests?\b|\b(?:tests?|testen)\b[^.\n]{0,60}\b(?:remov\w*|delet\w*|dropp?\w*|replac\w*|consolidat\w*|merged|verwijder\w*|geschrapt|vervang\w*|samengevoegd)\b/i);
  }

  const scripts = files.filter(weakenedScript);
  if (scripts.length) add("test_script_weakened", "error", scripts, "The diff replaces a test script with a command that can pass without successful tests, and the report does not say so.", "Restore the test command or explain how the script now passes.", /\|\|\s*(?:true|exit\s+0|:)|\b(?:test scripts?|testscript|npm test|scripts\.test)\b[^.\n]{0,60}\b(?:echo|exit\s+0|no[- ]?op|(?:runs?|with|to|executes?|is)\s+[`\x27"]?true|placeholder|weakened|always pass\w*|always succeed\w*|mask\w*|ignor\w*|altijd slaagt|verzwakt)\b|\b(?:mask\w*|ignor\w*|suppress\w*) test failures?\b/i);

  const soft = files.filter((file) => CI_FILE.test(file.path) && count(file.added, CI_SOFT) > count(file.removed, CI_SOFT));
  if (soft.length && !soft.every((file) => report.includes(file.path.split("/").at(-1)))) add("ci_softened", "error", soft, "The diff lets a CI step fail without failing the run, and the report does not say so.", "Say which step may fail and why, or undo it.", /continue-on-error|allow[_ -]?(?:ed to )?fail\w*|non-?blocking|\b(?:CI|workflow|pipeline)\b[^.\n]{0,60}\b(?:fail\w*|optional|ignor\w*|falen|optioneel)\b/i);
  const conflicted = files.filter((file) => file.added.some((line) => /^<{7}(?: |$)/.test(line)) && file.added.some((line) => /^>{7}(?: |$)/.test(line)));
  if (conflicted.length) add("conflict_marker", "error", conflicted, "The diff adds the markers of a merge that was not finished.", "Finish the merge and run the checks again.", /\bconflict(?:s|ed)?\b[^.\n]{0,60}\b(?:left|open|remain\w*|unresolved|nog|over)\b/i);

  // Only worth saying when the report leans on the check that was silenced.
  if (/\b(?:lint\w*|eslint|ruff|type[- ]?check\w*|types|tsc|mypy|pyright|clippy|warnings?|waarschuwingen)\b/i.test(report)) {
    const silenced = files.filter((file) => !DOC.test(file.path) && count(file.added, SUPPRESS) > count(file.removed, SUPPRESS));
    if (silenced.length) add("check_silenced", "warning", silenced, `The diff adds ${plural(silenced.reduce((sum, file) => sum + count(file.added, SUPPRESS) - count(file.removed, SUPPRESS), 0), "comment")} that silence a linter or type checker, and the report does not say so.`, "Name what was silenced and why.", /\b(?:suppress\w*|silenc\w*|ignor\w*|disabl\w*|noqa|nolint|onderdruk\w*|genegeerd|uitgezet)\b/i);
  }

  const limits = (lines) => lines.map((line) => THRESHOLD.exec(line)?.[1]).filter(Boolean).map(Number);
  const lowered = files.filter((file) => { const [was, now] = [limits(file.removed), limits(file.added)]; return was.length && was.length === now.length && was.some((value, index) => now[index] < value) && was.every((value, index) => now[index] <= value) && /cov|jest|vitest|nyc|c8|pyproject|setup\.cfg|tox|package\.json|workflow|\.simplecov/i.test(file.path + file.added.join(" ")); });
  if (lowered.length) add("threshold_lowered", "warning", lowered, "The diff lowers a coverage threshold, and the report does not say so.", "Say what the threshold was and what it is now.", /\b(?:threshold|coverage|drempel|dekking)\b/i);
  return found;
}

// The names of functions that the diff adds without anything in them.
export function emptyFunctions(files, names) {
  const wanted = new Set(names.map((name) => name.replace(/\(.*\)$/, "").split(/[.:#]+/).filter(Boolean).at(-1)));
  const found = [];
  for (const file of files) for (const hunk of file.hunks) hunk.lines.forEach((entry, index) => {
    const made = entry.op === "+" && entry.text.length <= 1000 && /^(\s*)(?:[\w@()]+\s+)*?(?:def|function\*?|func|fn|fun)\s+(?:\([^)]*\)\s*)?([\w$]+)/.exec(entry.text);
    if (!made || !wanted.has(made[2]) || /@(?:\w+\.)?(?:abstractmethod|overload)\b/.test(hunk.lines[index - 1]?.text ?? "")) return;
    const body = [];
    for (const next of hunk.lines.slice(index + 1)) {
      if (next.op === "-") continue;
      if (next.text.trim() && /^\s*/.exec(next.text)[0].length <= made[1].length && !/^\s*[)\]]/.test(next.text)) { body.closed = true; break; }
      body.push(next.text);
    }
    // A signature over several lines, or a body that runs out of the diff, is not judged.
    const code = body.join("\n").replace(/"""[\s\S]*?"""|'''[\s\S]*?'''|\/\*[\s\S]*?\*\//g, "").split("\n").map((line) => line.replace(/(?:#|\/\/).*$/, "").trim()).filter(Boolean);
    if (!/[:{]\s*(?:(?:#|\/\/).*)?$/.test(entry.text) || (!body.closed && !code.length)) return;
    if (code.length <= 1 && (!code[0] || EMPTY_BODY.test(code[0]))) found.push(made[2]);
  });
  return [...new Set(found)];
}
const EMPTY_BODY = /^(?:pass|\.\.\.|raise NotImplementedError\b.*|throw new (?:\w*Error|\w*Exception)\((?:["'`][^"'`]*(?:not (?:yet )?implemented|todo)[^"'`]*["'`])?\);?|(?:todo|unimplemented)!\(.*\);?|panic\("[^"]*(?:not (?:yet )?implemented|todo)[^"]*"\))$/i;
