---
name: Bug report
about: Report a reproducible problem with a HalluciForge tool, the CLI or the SDK
title: "[bug]: "
labels: bug
assignees: ''
---

## What happened

A short description of the problem. One tool or entry point per report, please.

## Tool and entry point

- **Tool:** the exact tool name, for example `hf_capture` or `hf_assess`.
  List them with `halluciforge tools`.
- **Entry point:** CLI (`halluciforge <tool>` with JSON on stdin), SDK
  (`import {run} from "halluciforge"`), or MCP (`tools/call`).

## Environment

- **Node version:** the output of `node --version` (the package requires Node >= 22).
- **HalluciForge version:** the `version` field of the installed package, or the
  commit you built from. If you are running from a clone, say so.

## Sanitized JSON input

Paste the exact input you passed, with tokens, personal data and any real source
bytes removed or replaced by made-up values so the JSON is safe to share publicly.
Keep the shape and the key names unchanged — a redacted value still has to reproduce
the problem. Do **not** paste credentials, private source text or live exploit data.

```json
{
  "id": "example-1",
  "domain": "<your domain>",
  "observation": "<redacted observation>",
  "claim": "<redacted claim>",
  "proposer": "agent-a"
}
```

## Reproduce

The smallest set of steps that shows the problem, using the JSON above. For the CLI:

```sh
printf '<your redacted JSON>' | halluciforge <tool>
```

For the SDK, the call you made, for example `run("<tool>", <object>)`.

## Expected output

What you expected to get back, and why.

## Actual output

The exact output or error message, including the exit code if the CLI exited early.
If the tool returned a JSON error, paste it as-is (after redacting any sensitive values).

```text
<paste the actual stdout / stderr here>
```

## Checks already done

- [ ] I redacted secrets and personal data without changing the JSON shape.
- [ ] I reproduced this on the version reported above.
- [ ] I used a synthetic or made-up example rather than a real private record.
