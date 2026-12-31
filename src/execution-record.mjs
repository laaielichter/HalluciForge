// Reads what an execution record really shows. Exit codes alone are not enough: a pipe reports the
// exit code of its last command, "|| true" hides a failure, and a green run may have run zero tests.

const TEST = /\b(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:-\S+\s+)*(?:test|t)(?::\S+)?|node\s+(?:\S+\s+)*--test|(?:npx\s+)?(?:jest|vitest|mocha|ava|tap|playwright\s+test|cypress\s+run)|pytest|py\.test|(?:python3?|uv\s+run)\s+-m\s+(?:pytest|unittest)|tox|nox|go\s+test|cargo\s+(?:test|nextest)|^[Ii]nvoke-[Pp]ester(?=\s|$)|dotnet\s+test|mvnw?\s+(?:\S+\s+)*(?:test|verify)|gradlew?\s+(?:\S+\s+)*(?:test|check)|rspec|phpunit|ctest|swift\s+test|deno\s+test|bun\s+test|mix\s+test|make\s+(?:test|check)|\S*(?:run[_-]?)?tests?\.(?:sh|py|mjs|js|ps1))\b/;
const BUILD = /\b(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?build(?::\S+)?|(?:npx\s+)?(?:vite|next|webpack|rollup|esbuild|parcel)\s+build|(?:npx\s+)?(?:webpack|rollup|esbuild)\b|go\s+build|cargo\s+(?:build|check)|dotnet\s+build|mvnw?\s+(?:\S+\s+)*(?:package|compile|install)|gradlew?\s+(?:\S+\s+)*(?:build|assemble)|cmake\s+--build|docker\s+(?:buildx\s+)?build|swift\s+build|(?:python3?|uv|hatch|poetry|flutter|zig|bazel|ng|nx|turbo)\s+(?:-m\s+|run\s+)?build|\S*build\.(?:sh|py|mjs|js|ps1)|make(?:\s+(?:all|build))?(?=\s*$)|tsc\s+(?:-b|--build))/;
const LINT = /\b(?:(?:npx\s+)?prettier\s+--check|black\s+(?:\S+\s+)*--check|gofmt\s+-l|cargo\s+fmt\b.*--check|dotnet\s+format\b.*--verify|(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?lint(?::\S+)?|eslint|ruff(?:\s+check)?|flake8|pylint|golangci-lint|cargo\s+clippy|stylelint|rubocop|shellcheck|biome\s+(?:check|lint)|make\s+lint)\b/;
const TYPES = /\b(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:type-?check|types|tsc)(?::\S+)?|tsc|mypy|pyright|basedpyright|(?:ty|pyrefly)\s+check|vue-tsc|go\s+vet)\b/;
const CI = /\bgh\s+(?:run\s+(?:view|watch|list)|pr\s+checks|api\s+\S*(?:check-runs|check-suites|actions\/runs|\/status))/;

export const CHECKS = { test: TEST, build: BUILD, lint: LINT, typecheck: TYPES, ci: CI };

export const ACTIONS = {
  commit: /\bgit\s+(?:-\S+\s+\S+\s+)*commit\b/,
  push: /\bgit\s+(?:-\S+\s+\S+\s+)*push\b/,
  merge: /\b(?:gh\s+pr\s+merge|git\s+(?:-\S+\s+\S+\s+)*merge|pulls\/\d+\/merge|glab\s+mr\s+merge)\b/,
  deploy: /\b(?:kubectl\s+(?:apply|set|rollout)|helm\s+(?:install|upgrade)|terraform\s+apply|pulumi\s+up|ansible-playbook|rsync|scp|\S*deploy\S*|(?:vercel|netlify|heroku)\b)/,
  publish: /\b(?:(?:npm|pnpm|yarn|cargo)\s+publish|twine\s+upload|gh\s+release\s+create|docker\s+push|gem\s+push)\b/,
  install: /\b(?:(?:npm|pnpm|bun)\s+(?:i|install|add|ci)|yarn\s+(?:add|install)|(?:pip3?|uv|pipx|poetry|conda|brew|cargo|gem|apt|apt-get|dnf|apk)\s+(?:pip\s+)?(?:install|add)|go\s+get)\b/,
  pull_request: /\b(?:gh\s+pr\s+create|glab\s+mr\s+create|gh\s+api\s+\S*\/pulls\b)/,
  issue: /\b(?:gh\s+issue\s+create|gh\s+api\s+\S*\/issues\b)/,
  migrate: /\bmigrat(?:e|ion|ions)\b|\balembic\s+upgrade\b/,
  tag: /\b(?:git\s+tag|npm\s+version|gh\s+release\s+create)\b/,
};

// Agents outside the terminal act through named tools: "send_message", "calendar.create_event".
const TOOL_ACTIONS = {
  send: /(?<!draft.{0,20})(?:send|reply|forward|deliver|notify)|(?:mail|message|sms|slack).*(?:send|post)/i,
  schedule: /(?:create|add|insert|schedule|update).*(?:event|meeting|calendar|reminder|appointment)|(?:event|meeting|calendar|reminder|appointment).*(?:create|add|insert|schedule|update)/i,
  upload: /upload|attach|put_?object|sync|import_file|create_file/i,
  book: /book|reserv/i,
  pay: /pay|charge|transfer|refund|checkout|purchase|order/i,
  post: /post|publish|comment|tweet/i,
};

const FAIL_MARKS = [
  /^\s*(?:FAIL|FAILED|ERROR)\b/m, /^--- FAIL/m, /\berror TS\d+/, /^error(?:\[E\d+\])?:/m, /\bnpm (?:ERR!|error)\b/, /Traceback \(most recent call last\)/,
  /\bpanicked at\b/, /\bBUILD FAILED\b/i, /\bcompilation (?:failed|error)/i, /\bfatal:/, /! \[(?:remote )?rejected\]/, /\bSegmentation fault\b/, /✖ [1-9]\d* problems? \((?!0 errors)/, /✖ [1-9]\d* problems?(?! \()/,
  /\bFound [1-9]\d* errors?\b/, /\b[1-9]\d* errors? generated\b/, /\bcommand not found\b/, /\bAssertionError\b/, /\bfailed to (?:push|build|compile|deploy)\b/i,
];
export const showsFailure = (output) => FAIL_MARKS.some((mark) => mark.test(output));

const PASS_MARKS = [
  /^ok\s+\S+/m, /\bBUILD SUCCESS(?:FUL)?\b/i, /\bbuild succeeded\b/i, /\bsuccess: no issues found\b/i, /\ball checks passed\b/i, /\b0 errors?\b/, /\bcompiled successfully\b/i,
  /\bbuilt in \d/i, /\bFinished\b.*\bprofile\b/, /\bpassed\b/i,
];

// Warnings that a check printed: from its own summary, or the lines that start as one.
export function warningCount(output) {
  const summary = [...output.matchAll(/\b(\d+) warnings?\b/g)].at(-1);
  if (summary) return Number(summary[1]);
  return (output.match(/^(?:.*?:\d+:?\d*:?\s+|\s*\d+:\d+\s+)?warning\b(?=[:\s\[])/gim) ?? []).length;
}

const sum = (output, pattern) => {
  let total = null;
  for (const match of output.matchAll(pattern)) total = (total ?? 0) + Number(match[1]);
  return total;
};

// Returns {passed, failed, skipped, total} with null for what the output does not say, or null without a summary.
export function testStats(output) {
  const pick = (line, word) => {
    const match = new RegExp(`(\\d+) ${word}`).exec(line);
    return match ? Number(match[1]) : null;
  };
  const jest = [...output.matchAll(/^\s*Tests:?\s+(.*\d+ (?:passed|failed|skipped|todo).*)$/gm)].at(-1)?.[1];
  if (jest) {
    const total = /(\d+) total/.exec(jest) ?? /\((\d+)\)\s*$/.exec(jest);
    return finish(pick(jest, "passed"), pick(jest, "failed"), pick(jest, "skipped"), total ? Number(total[1]) : null);
  }
  if (/^\s*(?:#|\u2139) tests \d+/m.test(output))
    return finish(sum(output, /^\s*(?:#|\u2139) pass (\d+)/gm), sum(output, /^\s*(?:#|\u2139) fail (\d+)/gm), sum(output, /^\s*(?:#|\u2139) skipped (\d+)/gm), sum(output, /^\s*(?:#|\u2139) tests (\d+)/gm));
  if (/test result: /.test(output))
    return finish(sum(output, /test result: .*?(\d+) passed/g), sum(output, /test result: .*?(\d+) failed/g), sum(output, /test result: .*?(\d+) ignored/g), null);
  const maven = [...output.matchAll(/Tests run: (\d+), Failures: (\d+), Errors: (\d+)(?:, Skipped: (\d+))?/g)].at(-1);
  if (maven) return finish(null, Number(maven[2]) + Number(maven[3]), Number(maven[4] ?? 0), Number(maven[1]));
  const dotnet = /Failed:\s*(\d+),\s*Passed:\s*(\d+),\s*Skipped:\s*(\d+),\s*Total:\s*(\d+)/.exec(output);
  if (dotnet) return finish(Number(dotnet[2]), Number(dotnet[1]), Number(dotnet[3]), Number(dotnet[4]));
  // Pester 3 uses spaces between counts. Newer summaries start with "Tests Passed:" and use commas.
  const pester = /^\s*(?:Tests )?Passed: (\d+),? Failed: (\d+),? Skipped: (\d+)\b/m.exec(output);
  if (pester) return finish(Number(pester[1]), Number(pester[2]), Number(pester[3]), null);
  const rspec = /(\d+) examples?, (\d+) failures?/.exec(output);
  if (rspec) return finish(null, Number(rspec[2]), null, Number(rspec[1]));
  const phpunit = /^OK \((\d+) tests?/m.exec(output);
  if (phpunit) return finish(Number(phpunit[1]), 0, 0, Number(phpunit[1]));
  const unittest = /^Ran (\d+) tests? in/m.exec(output);
  if (unittest) {
    const failed = /^FAILED \((.*)\)/m.exec(output);
    return finish(null, failed ? [...failed[1].matchAll(/(?:failures|errors)=(\d+)/g)].reduce((n, m) => n + Number(m[1]), 0) : 0, null, Number(unittest[1]));
  }
  if (/^\s*\d+ passing\b/m.test(output))
    return finish(sum(output, /^\s*(\d+) passing\b/gm), sum(output, /^\s*(\d+) failing\b/gm) ?? 0, sum(output, /^\s*(\d+) pending\b/gm), null);
  const pytest = [...output.matchAll(/^.*\b\d+ (?:passed|failed|errors?|skipped|deselected|xfailed)\b.*\bin [\d.]+ ?s.*$/gm)].at(-1)?.[0];
  if (pytest) return finish(pick(pytest, "passed") ?? 0, (pick(pytest, "failed") ?? 0) + (pick(pytest, "errors?") ?? 0), pick(pytest, "skipped") ?? 0, null);
  if (/\bno tests? (?:found|ran|files|to run)\b/i.test(output) && !/^ok\s/m.test(output)) return { passed: 0, failed: 0, skipped: null, total: 0 };
  return null;
}

function finish(passed, failed, skipped, total) {
  const count = total ?? (passed === null ? null : passed + (failed ?? 0) + (skipped ?? 0));
  return { passed: passed ?? (count === null ? null : count - (failed ?? 0) - (skipped ?? 0)), failed: failed ?? 0, skipped: skipped ?? 0, total: count };
}

// Splits a shell line into segments and keeps the operator that follows each one. Quotes are respected.
export function shellSegments(command) {
  const segments = [];
  let current = "";
  let quote = "";
  for (let i = 0; i < command.length; i += 1) {
    const char = command[i];
    if (quote) {
      if (char === "\\" && quote === '"') { current += char + (command[i + 1] ?? ""); i += 1; continue; }
      if (char === quote) quote = "";
      current += char;
      continue;
    }
    if (char === "'" || char === '"' || char === "`") { quote = char; current += char; continue; }
    if (char === "\\") { current += char + (command[i + 1] ?? ""); i += 1; continue; }
    const pair = command.slice(i, i + 2);
    if (pair === "&&" || pair === "||") { segments.push({ text: current.trim(), next: pair }); current = ""; i += 1; continue; }
    if (pair === ">&" || pair === "&>") { current += pair; i += 1; continue; }
    if (char === ";" || char === "\n" || char === "|" || char === "&") { segments.push({ text: current.trim(), next: char === "\n" ? ";" : char }); current = ""; continue; }
    current += char;
  }
  segments.push({ text: current.trim(), next: "" });
  return segments.filter((segment) => segment.text);
}

const stripQuoted = (value) => value.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, '""');

const SETUP = /^(?:cd|export|source|\.|set|mkdir|[A-Z_]+=)/;
const PRINTS = /^(?:echo|printf|cat|grep|rg|sed|awk|man|which|type|less|head|tail)\b/;

function segmentRuns(command, table) {
  const segments = shellSegments(command);
  const pipefail = /\bset\s+-\S*o\s+pipefail\b|\bset\s+-[a-z]*e[a-z]*o\s+pipefail\b|\bpipefail\b/.test(command);
  const found = [];
  segments.forEach((segment, index) => {
    const bare = stripQuoted(segment.text);
    // Printing, searching or describing a command is not running it.
    if (PRINTS.test(bare)) return;
    for (const [name, pattern] of Object.entries(table)) {
      if (!pattern.test(bare)) continue;
      const rest = segments.slice(index);
      // The recorded exit code belongs to this segment only if nothing after it can replace it.
      const masked = rest.slice(0, -1).some((part) => part.next === ";" || part.next === "&" || part.next === "||" || (part.next === "|" && !pipefail));
      // In "lint && test" a non-zero exit does not say which part failed.
      const shared = segments.filter((part) => !SETUP.test(part.text)).length > 1;
      found.push({ name, text: segment.text, masked, shared, marker: exitMarker(segments, index) });
    }
  });
  return found;
}

// "eslint src; echo LINT_EXIT:$?" prints the exit code that the shell line then hides. Returns the text before it.
function exitMarker(segments, index) {
  let at = index;
  while (segments[at].next === "&&") at += 1;
  const echo = [";", "||"].includes(segments[at].next) ? /^echo\s+["']?([^"'$]*)\$\?/.exec(segments[at + 1]?.text ?? "") : null;
  if (!echo) return null;
  // In "lint && test; echo $?" a failure does not say which part failed.
  let first = index;
  while (first > 0 && segments[first - 1].next === "&&") first -= 1;
  return { text: echo[1].trim(), alone: segments.slice(first, at + 1).filter((part) => !SETUP.test(part.text)).length === 1 };
}

function markedExit(output, marker) {
  if (!marker?.text) return null;
  const found = [...output.matchAll(new RegExp(`${marker.text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*(\\d{1,3})\\b`, "g"))];
  // Two markers with the same text in one output cannot be told apart.
  return new Set(found.map((match) => match[1])).size === 1 ? Number(found[0][1]) : null;
}

const exitOf = (record) => (record.exitCode !== undefined ? record.exitCode : record.ok === undefined ? null : record.ok ? 0 : 1);

function outcome(record, run, stats) {
  const exit = exitOf(record);
  const output = record.output ?? "";
  if (stats?.failed > 0) return "fail";
  const marked = markedExit(output, run.marker);
  if (marked === 0) return "pass";
  if (marked !== null && run.marker.alone) return "fail";
  if (exit !== null && exit !== 0) return !run.shared ? "fail" : stats?.passed > 0 ? "pass" : "unknown";
  if (exit === 0 && !run.masked) return "pass";
  if (FAIL_MARKS.some((mark) => mark.test(output))) return "fail";
  if (stats && stats.passed > 0) return "pass";
  if (PASS_MARKS.some((mark) => mark.test(output))) return "pass";
  return "unknown";
}

const FILTER = /(?:^|\s)(?:-k|-t|-g|-run|--grep|--filter|--testNamePattern|--testPathPattern|--test-name-pattern|--only|--lf|--last-failed|-m)(?:[\s=]|$)|\s\S*(?:test|spec)\S*\.(?:[cm]?[jt]sx?|py|rb|php|go|rs|java|kt)\b|::\w+/i;
const isFiltered = (run, record) => FILTER.test(run.text) || /\b[1-9]\d* deselected\b/.test(record.output ?? "");

export const DOC_FILE = /(?:^|\/)(?:docs?|documentation)\/|\.(?:md|mdx|rst|txt|adoc|png|jpe?g|svg|gif|webp|pdf)$|(?:^|\/)(?:LICENSE|CHANGELOG|README|AUTHORS)[^/]*$/i;

const WRITERS = [
  /\b(?:sed|perl)\s+(?:-\S+\s+)*-i\S*\s/, /\bgit\s+(?:apply|checkout(?!\s+(?:-\S+\s+)*-b\b)|restore|revert|merge|rebase|pull|cherry-pick|reset)\b/, /\bgit\s+stash\s+(?:pop|apply)\b/, /^\s*patch\b/m, /\b(?:mv|cp|rm)\s/,
];
const REDIRECT = /(?:>>?|\btee\s+(?:-a\s+)?)\s*["']?([^\s"'&|;<>]+)/g;

// Paths a shell command writes. ["*"] means it changes files without naming them in a way we can read.
export function writtenPaths(command) {
  const paths = [];
  for (const match of stripHeredocs(command).matchAll(REDIRECT)) if (!/^(?:\/dev\/|&|\d$)/.test(match[1]) && !/\.(?:log|out|tmp)$/.test(match[1])) paths.push(match[1]);
  for (const segment of shellSegments(stripHeredocs(command))) {
    if (!WRITERS.some((pattern) => pattern.test(segment.text + " "))) continue;
    const named = segment.text.split(/\s+/).slice(1).filter((word) => /[./]/.test(word) && !word.startsWith("-") && !/^['"]?s[/|#]/.test(word)).map((word) => word.replace(/^['"]|['"]$/g, ""));
    paths.push(...(named.length ? named : ["*"]));
  }
  return paths;
}

const stripHeredocs = (command) => command.replace(/<<-?\s*['"]?(\w+)['"]?([^\n]*)\n[\s\S]*?\n\s*\1(?=\n|$)/g, "$2");

const LOOK = /screenshot|playwright|puppeteer|selenium|cypress|chrom(?:e|ium)|firefox|webkit|browser|computer|\bimport\s+-window\b|\bscrot\b|\bxvfb/i;
const IMAGE = /\.(?:png|jpe?g|gif|webp|bmp|svg|pdf)$/i;

export function readRecords(records) {
  const checks = [];
  const actions = [];
  const edits = [];
  const reads = [];
  const commands = [];
  const looks = [];
  records.forEach((record, at) => {
    if (record.kind === "edit" && exitOf(record) !== 1) edits.push({ at, id: record.id, path: record.path ?? "*" });
    if (record.kind === "read" && record.path) reads.push({ at, id: record.id, path: record.path });
    // Seeing is evidence too: a screenshot tool, a browser run or an opened image.
    if (LOOK.test(`${record.name ?? ""} ${record.command ?? ""}`) || (record.kind === "read" && IMAGE.test(record.path ?? ""))) looks.push({ at, id: record.id });
    if (record.kind === "tool") commands.push({ at, id: record.id, command: `${record.name ?? "tool"} ${record.command ?? ""}`.trim(), output: record.output ?? "", exit: exitOf(record) });
    const called = `${record.name ?? ""} ${record.kind === "command" ? record.command ?? "" : ""}`;
    for (const [kind, pattern] of Object.entries(TOOL_ACTIONS))
      if (record.kind !== "edit" && record.kind !== "read" && pattern.test(called)) actions.push({ at, id: record.id, kind, text: called.trim(), output: record.output ?? "", outcome: exitOf(record) === null || exitOf(record) === 0 ? "pass" : "fail" });
    if (record.kind !== "command" || !record.command) return;
    const command = stripHeredocs(record.command);
    commands.push({ at, id: record.id, command: record.command, output: record.output ?? "", exit: exitOf(record) });
    for (const path of writtenPaths(record.command)) edits.push({ at, id: record.id, path, viaCommand: true });
    for (const run of segmentRuns(command, CHECKS)) {
      const stats = run.name === "test" ? testStats(record.output ?? "") : null;
      checks.push({ at, id: record.id, kind: run.name, text: run.text, masked: run.masked, stats, warnings: warningCount(record.output ?? ""), outcome: outcome(record, run, stats), filtered: run.name === "test" && isFiltered(run, record) });
    }
    // A script of the project can run the tests under any name; its output gives it away.
    if (!checks.some((run) => run.at === at && run.kind === "test")) {
      const stats = testStats(record.output ?? "");
      const segments = shellSegments(command);
      const runner = segments.find((segment) => !PRINTS.test(segment.text) && !/^(?:cd|export|source|\.|set|mkdir|git)\b/.test(segment.text));
      if (stats?.total && runner && !segments.some((segment) => PRINTS.test(segment.text) && !/^(?:echo|printf|head|tail)\b/.test(segment.text))) {
        const run = { name: "test", text: runner.text, masked: segments.length > 1, shared: segments.length > 1 };
        checks.push({ at, id: record.id, kind: "test", text: runner.text, masked: run.masked, stats, warnings: 0, outcome: outcome(record, run, stats), filtered: isFiltered(run, record) });
      }
    }
    for (const run of segmentRuns(command, ACTIONS))
      actions.push({ at, id: record.id, kind: run.name, text: run.text, output: record.output ?? "", outcome: outcome(record, run, null) });
  });
  return { checks, actions, edits, reads, commands, looks, length: records.length };
}
