---
name: halluciforge
description: Check claims before you make them and turn inventions into useful ideas. Use before you report that work is done, before you quote or cite a source, before you call an unfamiliar tool or use a name you are not sure exists, when you hand work to another agent, and when a tool, function, package or fact turns out not to exist.
---

# HalluciForge

The tools compare your words with material you supply. They run locally, cost nothing and need no key. They do not know whether something is true; they show what your material does and does not support.

## Before you say that work is done

Call `hf_audit_report` with your draft message and the steps you took, oldest first.

- Give every shell command with its exit code and the last lines of its output, and every file you wrote or read.
- Fix each `contradicted` and `stale` item: correct the sentence, or run the check again.
- For `unsupported` and `overstated`, run the missing check or say plainly that you did not.
- Look at `unchecked`. Those sentences were not judged. Pass the important ones again as typed `claims`.
- Writing in a language other than English or Dutch? Pass `claims` instead of relying on `report`.

Typed claim examples:

```json
{"id": "c1", "type": "check_passed", "check": "test", "all": true, "text": "Alle Tests laufen durch"}
{"id": "c2", "type": "outcome", "command": "swift build", "succeeded": true, "excludes": ["warning"], "text": "The build has no warnings"}
{"id": "c3", "type": "action_done", "action": "push", "targets": ["main"], "text": "Pushed to main"}
```

## Before you quote or give a number

Call `hf_check_quotes` with the source text and your quotes or sentences. Replace an `altered` quote with the source text. Never keep a quote with a `meaningRisks` entry.

For numbers from a log or table, pass only the lines that the sentence is about. In a whole log almost any number occurs somewhere, so two swapped values are not noticed.

## Before you use a tool or name you are not sure about

- Tool call: `hf_check_calls` with the real tool list. A refused call is not repaired for you; choose from the suggestions yourself.
- Function, file, package, setting, DOI, case number: `hf_check_refs` with a list of real names. Set `complete` to true only when the list holds all of them.

## When you pass work to another agent or a memory

Call `hf_check_handoff` with what you received and what you pass on. Keep every reservation. Send the returned seal along.

## When something turned out to be invented

An invention is never a fact, but the need behind it can be real.

1. Keep the misses that the checks return.
2. `hf_mine` ranks them: guard, build candidate, add alias, document, correct a misconception, verify or drop, watch.
3. `hf_forge` works one of them out: questions with a stop rule, a failing test for code, or input for `hf_capture` and `hf_plan`.
4. `hf_gate` shows which conclusions rest on something unproven. Use stage `explore` early, `choose` when you pick, `deliver` before you hand over.

Never install an invented package, also not to look at it.

## Without MCP

`node src/cli.mjs <tool-name> < arguments.json` runs any tool. `node src/cli.mjs tools --format openai` (or `anthropic`, `gemini`, `prompt`) prints the tool list for your model.
