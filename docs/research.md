# Research notes and design decisions

- Google Co-Scientist: https://deepmind.google/blog/co-scientist-a-multi-agent-ai-partner-to-accelerate-research/ — iterative hypothesis generation and tournament comparison inspire competing dossiers; no code copied and no parity claim.
- Microsoft Promptflow groundedness example: https://github.com/microsoft/promptflow/tree/main/examples/flows/evaluation/eval-groundedness — context-grounding motivates explicit provenance. Groundedness alone does not establish empirical truth.
- MCP legacy specification: https://modelcontextprotocol.io/specification/2025-11-25 — stdio tool discovery and invocation. Modern 2026 protocol and real client tests are follow-up work.
- Reverseport: https://github.com/laaielichter/Reverseport — evidence-led reconstruction is a potential optional integration. No runtime use or code reuse has been performed here.

Our original approach is a portable stateless dossier with explicit negative evidence and no automatic truth promotion. The first fixtures are synthetic and do not demonstrate real-world superiority.

## Can a print queue teach us how to pick orders?

In this [synthetic example](logistics.json), a print shop groups jobs by
paper size to avoid changing paper. A warehouse could group orders by
aisle to avoid walking back and forth. Run this from the repository root:

```sh
node src/cli.mjs hf_analogize < docs/logistics.json
```

The match is `print-queue`. Only `batching` appears in both sets of motifs.
The output says `verified: false`: the caller supplied the analogy, and
the tool has not measured walking time or delivery performance.

**Transfer hypothesis:** Picking orders from the same aisle together
reduces walking distance per order compared with picking in arrival order.
Replay the same synthetic orders under both rules and count missed
dispatches as well as distance. The returned `transferBoundary` matters:
if an order must leave on the next truck, waiting to fill a batch can
make the shorter route the worse choice.

## Expansion design

The [preflight walkthrough](preflight.md) shows how to interpret an advisory result before a local write.

The offline legacy stdio fixtures exercise version negotiation for
`2024-11-05`, `2025-03-26`, `2025-06-18`, and `2025-11-25`. They also
check that an unknown version receives a proposal for `2025-11-25`, and
that discovery, tool errors, and ping work in one session. Run them with
`node --test test/mcp-protocol.test.mjs`. Client interoperability remains open.

Research references: [Co-Scientist](https://deepmind.google/blog/co-scientist-a-multi-agent-ai-partner-to-accelerate-research/), [AI Scientist v2](https://github.com/SakanaAI/AI-Scientist-v2), [Robin](https://github.com/Future-House/robin), [MCP 2026-07-28](https://blog.modelcontextprotocol.io/posts/2026-07-28/). The implementation is an original deterministic, advisory workflow using caller-supplied data; no competitor runtime or code was used. Modern MCP conformance and real-client evaluation remain open. No source authentication or actual experiment execution occurs.
