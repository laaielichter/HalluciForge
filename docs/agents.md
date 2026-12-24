# Connect HalluciForge to your agent

HalluciForge is one Node.js program without dependencies. Clone it once and point your agent at it. Replace `/path/to` with your own folder.

```sh
git clone https://github.com/laaielichter/HalluciForge
node HalluciForge/src/cli.mjs tools --tools essential
```

`--tools essential` offers the nine tools for checks and ideas. `check` offers only the six checks, `forge` the ideas and the hypothesis dossier, `all` everything. You can also name tools: `--tools check,hf_mine`. A short list saves context in every request. The variable `HALLUCIFORGE_TOOLS` does the same.

## What was tested

| Client | Status |
| --- | --- |
| Official MCP TypeScript client 2.6.0, protocol 2026-07-28 | Connects, lists and calls tools in CI |
| Official MCP TypeScript SDK 1.32.3, handshake protocol | Connects, lists and calls tools in CI |
| Claude Code 2.1.358 | Plugin validates and installs; hook tested with recorded input, not in a live session |
| All others on this page | Configuration follows their documented format; not run here |

Tell us in an issue what works and what does not.

## Claude Code

```text
/plugin install halluciforge --marketplace laaielichter/halluciforge
```

You get the tools, a skill that says when to use them, and a Stop hook. The hook compares the last message with the session. When the records contradict it, Claude is asked once to correct the message. Set `HALLUCIFORGE_HOOK=warn` to show a notice instead, or `off` to turn it off. The hook reads the local transcript, writes nothing and sends nothing.

Only the tools, without the plugin:

```sh
claude mcp add halluciforge -- node /path/to/HalluciForge/src/cli.mjs mcp --tools essential
```

## Clients that read Agent Plugins 1.0

The repository root holds `plugin.json`, `mcp.json` and `skills/`, the shared format for clients such as Codex, Cursor, GitHub Copilot, Kiro and VS Code. Install the repository as a plugin in the way your client describes.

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

## Collect misses over time

```sh
node src/cli.mjs hf_check_refs --ledger misses.jsonl < arguments.json
node src/cli.mjs mine misses.jsonl
```

Nothing is stored unless you name a file with `--ledger`. Add `session` and `model` to the lines yourself if you have them: without those, one agent in a loop looks like a trend.
