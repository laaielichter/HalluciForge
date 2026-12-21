# Research notes and design decisions

- Google Co-Scientist: https://deepmind.google/blog/co-scientist-a-multi-agent-ai-partner-to-accelerate-research/ — iterative hypothesis generation and tournament comparison inspire competing dossiers; no code copied and no parity claim.
- Microsoft Promptflow groundedness example: https://github.com/microsoft/promptflow/tree/main/examples/flows/evaluation/eval-groundedness — context-grounding motivates explicit provenance. Groundedness alone does not establish empirical truth.
- MCP legacy specification: https://modelcontextprotocol.io/specification/2025-11-25 — stdio tool discovery and invocation. Modern 2026 protocol and real client tests are follow-up work.
- Reverseport: https://github.com/laaielichter/Reverseport — evidence-led reconstruction is a potential optional integration. No runtime use or code reuse has been performed here.

Our original approach is a portable stateless dossier with explicit negative evidence and no automatic truth promotion. The first fixtures are synthetic and do not demonstrate real-world superiority.

## Expansion design

The [preflight walkthrough](preflight.md) shows how to interpret an advisory result before a local write.

The offline legacy stdio fixtures exercise version negotiation for
`2024-11-05`, `2025-03-26`, `2025-06-18`, and `2025-11-25`. They also
check that an unknown version receives a proposal for `2025-11-25`, and
that discovery, tool errors, and ping work in one session. Run them with
`node --test test/mcp-protocol.test.mjs`. Client interoperability remains open.

Research references: [Co-Scientist](https://deepmind.google/blog/co-scientist-a-multi-agent-ai-partner-to-accelerate-research/), [AI Scientist v2](https://github.com/SakanaAI/AI-Scientist-v2), [Robin](https://github.com/Future-House/robin), [MCP 2026-07-28](https://blog.modelcontextprotocol.io/posts/2026-07-28/). The implementation is an original deterministic, advisory workflow using caller-supplied data; no competitor runtime or code was used. Modern MCP conformance and real-client evaluation remain open. No source authentication or actual experiment execution occurs.
