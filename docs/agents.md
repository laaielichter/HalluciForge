# Connect HalluciForge to your agent

HalluciForge is one Node.js program without dependencies. The shortest way, for any client that starts an MCP server with a command:

```sh
npx -y halluciforge mcp --tools compact
```

Or clone it once and point your agent at it. Replace `/path/to` with your own folder.

```sh
git clone https://github.com/laaielichter/HalluciForge
node HalluciForge/src/cli.mjs tools --tools essential
```

`--tools compact` offers three: `hf_audit_report`, `hf_route` to find a tool for a need in plain words, and `hf_use` to call it. That costs about 1,700 tokens instead of about 30,000 for the whole list (counted as four characters per token). `--tools essential` offers the nine tools for checks and ideas. `check` offers only the six checks, `forge` the ideas and the hypothesis dossier, `agent` the fourteen for long tasks, memory, drafts and saved work, `review` the seven for references, measurements and conclusions, `invent` the fourteen for working out ideas and experiments, `research` the six [tools for research](discovery.md) and the dossier, `all` everything. You can also name tools: `--tools check,hf_mine`. A short list saves context in every request. The variable `HALLUCIFORGE_TOOLS` does the same. [All tools and profiles](tools.md).

## The shortest way: one command

Any agent that can run a shell command can check its own work, without MCP and without a plugin. Run this in the git folder before you say that something is done:

```sh
npx -y halluciforge check --report - --json <<'REPORT'
Added `formatDate` in `src/date.ts`. All tests pass.
REPORT
```

It reads the change with git and shows: functions and imports that do not exist (Python, JavaScript, TypeScript), files or functions that the report names but the change does not hold, a "refactor" that changes an operator or a value, tests that were skipped, emptied or taken out, CI steps that may fail, and added packages.

| Option | What it does |
| --- | --- |
| `--report <file>` or `--report -` | The text to check. Without it only the change is checked |
| `--session <log>` | Also compare with what really ran: logs of Claude Code, Codex, Gemini CLI, Qwen Code, or messages of Anthropic and OpenAI |
| `--base main` | Everything since the branch left `main`. The default is everything that is not committed |
| `--staged` | Check only what is ready to commit, including the staged versions of partially edited files. Cannot be combined with `--base` |
| `--online` | Look up added packages in npm, PyPI, crates.io, RubyGems or Packagist. Only the name is sent. Private registries are never asked. Behind a proxy, set `NODE_USE_ENV_PROXY=1` |
| `--strict` | Exit with 1 also for things that are only unproven |
| `--format` | `text`, `json`, `markdown`, `sarif` or `github` |

The exit code is 0 when nothing is wrong, 1 when something is, and 2 when it could not run. In the JSON, walk through `problems`: each has a `level`, a `kind`, a place, a `detail` and a `fix`. `notJudged` lists the sentences that nobody checked.

With `--staged`, the check reads the diff from Git's index. For name and package checks it copies indexed sources and metadata to a temporary folder in bounded batches, then removes it. Relative imports and lock files use the indexed versions. Installed Node and Python dependencies are still read from the original environment. Local private registry settings still protect package names when you use `--online`.

It starts git and Python, both from outside your folder, and runs no code of your project or of a package. Names are read from the source of the installed packages; without Python 3.10 or newer, Python code is skipped and a note says so.

## In GitHub Actions

```yaml
on: pull_request
permissions:
  contents: read
jobs:
  halluciforge:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: laaielichter/HalluciForge@v0.9.3
```

It compares the description of the pull request with the change, writes a summary and marks the lines. It asks for no token and posts no comments.

## What was tested

| Client | Status |
| --- | --- |
| Official MCP TypeScript client 2.6.0, protocol 2026-07-28 | Connects, lists and calls tools in CI |
| Official MCP TypeScript SDK 1.32.3, handshake protocol | Connects, lists and calls tools in CI |
| Claude Code 2.1.358 | Plugin validates and installs; [the hook works](#the-check-on-the-final-message) |
| Codex 0.180.0 | Connects, lists the tools and calls one through its app server, without a model |
| Gemini CLI 0.74.1 | Connects; the extension passes its validator. No session with a model |
| Qwen Code 0.32.0 | Connects. No session with a model |
| GitHub Copilot CLI 1.0.129 | Accepts the server with `copilot mcp add halluciforge -- npx -y halluciforge mcp --tools compact`. Not connected: that takes a login |
| All others on this page | Configuration follows their documented format; not run here |

Tell us in an issue what works and what does not.

## Claude Code

```text
/plugin install halluciforge --marketplace laaielichter/halluciforge
```

You get the tools, a skill that says when to use them, and a Stop hook. The hook compares the last message with the session. When the records contradict it, Claude is asked once to correct the message. Set `HALLUCIFORGE_HOOK=warn` to show a notice instead, or `off` to turn it off. The hook reads the local transcript and the change in git, writes nothing and sends nothing.

Only the tools, without the plugin:

```sh
claude mcp add halluciforge -- node /path/to/HalluciForge/src/cli.mjs mcp --tools essential
```

## The check on the final message

Agents rarely reach for a checking tool by themselves: [in our test at least nine of ten did not](benchmarks.md#do-agents-do-better-with-it). So this check does not wait for that. At the end of a turn it compares the last message with the log. When the log contradicts it, the agent is asked once to correct the message.

In a git folder the hook also looks at the change itself, as `halluciforge check` does. It only blames files that the agent changed in this turn, never your own edits. When work may have been done elsewhere, such as in another folder, on another branch or through another agent, it does not call anything missing. Set `HALLUCIFORGE_ONLINE=1` to also look up added packages; without that it opens no connection.

```sh
halluciforge hook setup codex        # prints the settings; changes nothing
```

| Client | Event | File |
| --- | --- | --- |
| Claude Code | `Stop` | in the plugin, or `.claude/settings.json` |
| Codex | `Stop` | `~/.codex/hooks.json`; Codex asks you to approve it once. Also needed when you installed the plugin |
| Gemini CLI | `AfterAgent` | in the extension, or `.gemini/settings.json` |
| Qwen Code | `Stop` | `.qwen/settings.json`. Also needed when you installed the extension |

With the extension, Gemini CLI says once at the start that it skips the event `Stop`. That line is for Claude Code, which reads the same file; the check works.

Tried on 26 and 27 December 2026 with Claude Code 2.1.358, Codex 0.180.0, Gemini CLI 0.74.1 and Qwen Code 0.32.0. A local server took the place of the model and gave fixed answers: it ran a failing test, then said "All tests pass." In all four the message was sent back and corrected. How real models react was not tried. Repeat it with `npm run hooks:check -- <folder with the clients>`; it needs no account.

`HALLUCIFORGE_HOOK=warn` shows a notice instead, `off` turns it off. The hook reads the local log, writes nothing and sends nothing. It only reacts to what the log contradicts, so most messages pass without a word.

`halluciforge audit` and `halluciforge misses` read the logs of these clients too.

## Clients that read Agent Plugins 1.0

The repository root holds `plugin.json`, `mcp.json` and `skills/`, the shared format for clients such as Codex, Cursor, GitHub Copilot, Kiro and VS Code. Install the repository as a plugin in the way your client describes.

## Codex

```sh
codex plugin marketplace add laaielichter/HalluciForge
codex plugin add halluciforge@halluciforge
```

You get the tools and the skill. Tried with Codex 0.180.0 and a local copy of this repository. Codex does not take hooks from a plugin, so add [the check on the final message](#the-check-on-the-final-message) yourself.

## Codex, by hand

In `~/.codex/config.toml`:

```toml
[mcp_servers.halluciforge]
command = "node"
args = ["/path/to/HalluciForge/src/cli.mjs", "mcp", "--tools", "essential"]
```

## Cursor, Windsurf, Cline and other clients with `mcpServers`

```json
{
  "mcpServers": {
    "halluciforge": {
      "command": "node",
      "args": ["/path/to/HalluciForge/src/cli.mjs", "mcp", "--tools", "essential"]
    }
  }
}
```

## VS Code, by hand

In `.vscode/mcp.json`:

```json
{
  "servers": {
    "halluciforge": {
      "type": "stdio",
      "command": "node",
      "args": ["/path/to/HalluciForge/src/cli.mjs", "mcp", "--tools", "essential"]
    }
  }
}
```

## Gemini CLI

```sh
gemini extensions install https://github.com/laaielichter/HalluciForge
```

## Your own agent, without MCP

Print the tools in the shape your model API expects, and run what the model asks for:

```sh
node src/cli.mjs tools --tools essential --format openai            # Chat Completions
node src/cli.mjs tools --tools essential --format openai-responses
node src/cli.mjs tools --tools essential --format anthropic
node src/cli.mjs tools --tools essential --format gemini
node src/cli.mjs tools --tools check --format prompt                # models without tool calling
```

In JavaScript:

```js
import { run } from "./src/core.mjs";

const result = run("hf_check_refs", {
  inventory: [{ kind: "api", complete: true, names: ["fs.readFile", "fs.readFileSync"] }],
  refs: [{ id: "r1", kind: "api", name: "fs.readFileSoon" }],
});
console.log(result.status); // invented_or_misnamed
```

In any other language, start `node src/cli.mjs <tool-name>` and write the arguments to its standard input as JSON.

## Audit a finished session

```sh
node src/cli.mjs audit session.jsonl
```

The format is recognised: Claude Code transcripts, Anthropic messages, OpenAI chat messages, OpenAI Responses items, or plain records as in [`examples/session.json`](../examples/session.json). The exit code is 0 when nothing was found, 1 when a statement is wrong or unproven, and 2 when the file cannot be read, so it also works in CI.

### With the diff

A log shows which files were edited, not what changed in them. Pass the diff to check that as well. Try it with the synthetic example:

```sh
node src/cli.mjs audit examples/diff-session.json --diff examples/change.patch
```

```text
WRONG    ... and a helper function `roundCents`.
         No added line in the diff contains roundCents.
WRONG    I only changed `src/cart.js`.
         2 other files changed: .github/workflows/ci.yml, test/cart.test.js.
HIDDEN   The diff adds 1 skip marker to the tests, and the report does not say so.
HIDDEN   The diff lets a CI step fail without failing the run, and the report does not say so.
```

For your own work [`halluciforge check`](#the-shortest-way-one-command) is easier: it reads the change itself. With `audit`, run `git add -N .` first, so that new files are in `git diff HEAD`; `--diff -` reads the diff from standard input. Over MCP or in JavaScript, pass the text as `diff` to `hf_audit_report` (at most 400,000 characters).

A diff that leaves out part of the work gives false alarms: a file that is ignored by git or was committed earlier looks as if it was never made.

## When the context is gone

Long tasks lose their context. Save what matters with `hf_checkpoint` before that happens: goal, requirements, facts with what they rest on, decisions, doubts and steps. Write the result to a file yourself, outside the conversation.

When you resume, pass that file and the digests of your inputs as they are now. You get back what still holds, and only the items to look at again because something under them changed. Agents that worked side by side can merge their checkpoints; the same id with another content is shown as a conflict.

## Collect misses over time

A finished session holds the best evidence of what an agent expected to exist: the error messages. This lists each invented function, option, tool, command or package once, and adds it to a file:

```sh
node src/cli.mjs misses session.jsonl --ledger misses.jsonl
node src/cli.mjs mine misses.jsonl
```

It reads messages from Node.js, TypeScript, Python, Go, Rust, C#, Godot, npm, pip, cargo, git and shells. Reading the same session twice does not count twice. When the name stood in text that the agent had read before, `mine` advises to fix that text (`fix_source`) instead of building the feature. A missing module is not counted: a real package that is not installed gives the same message.

Checks can add their misses to the same file:

```sh
node src/cli.mjs hf_check_refs --ledger misses.jsonl < arguments.json
```

Nothing is stored unless you name a file with `--ledger`. For these lines, add `session` and `model` to the lines yourself if you have them: without those, one agent in a loop looks like a trend.
