# Changelog

## Unreleased

### Changed

- `hf_check_quotes` recognises a rounded number (19.4 for 19.42) and marks it `rounded` with the number in the source. It also reads the cells of comma-separated rows. Before, correct sentences about measurement logs were reported as unsupported.
- The limits of the number check now say that swapped values go unnoticed in a source with many numbers.

## 0.4.0

HalluciForge now checks claims against evidence instead of only recording them.

### Added

- Six checks: `hf_audit_report`, `hf_check_quotes`, `hf_check_calls`, `hf_check_refs`, `hf_check_handoff` and `hf_group_answers`.
- Three tools that work with what was invented: `hf_mine`, `hf_forge` and `hf_gate`.
- MCP revision 2026-07-28 next to the older handshake versions, checked in CI with the official TypeScript clients.
- A plugin for Claude Code with a skill and a check on the final message, the shared Agent Plugins 1.0 format, and a Gemini CLI extension.
- Commands: `audit` for finished sessions, `scan` for undeclared imports, `mine` for collected misses, `hook` for Claude Code.
- `--tools` to offer a shorter tool list, and `tools --format` for the OpenAI, Anthropic and Gemini APIs and for models without tool calling.
- Four claim sets with their first-run results, including the poor ones.

### Changed

- The package exports `halluciforge/tools`. The 21 earlier tools keep their input and output.
- `hf_route` knows six more goals.
- An unknown tool name over MCP is answered with the list of available tools.

### Thanks

Contributions since 0.3.0 that this release builds on:

- @A3GlS: MCP protocol tests, tool catalog parity, malformed JSON tests, the digest guide, the offline SDK example, the negative control and the preflight walkthrough.
- @RafalW3bCraft: tests for CLI help, unknown tools and source size limits.
- @Slayerp1: advertised limits that match the runtime.
- @HassanImtiaz3: the architecture map.
- @AndresBarriosProgramacion26: the pull request template.
- @mahdi-taghi: the example with two reports that disagree, the Brier score explanation and the feature proposal form.
- @Eljees: the logistics example and the overview of installed, published and source versions.
- @Ash1-gif: how to look up the input schema of one tool.
- @17302513901yh-lang: the bug report template.

## 0.3.0

npm release with 21 tools.
