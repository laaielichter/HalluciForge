# Hard problems, and what HalluciForge does about them

Read in December 2026. Each item gives the finding, the source, what this project does with it and what stays open.

## 1. Agents report more than they did

A study of coding-agent sessions checked every claim in 435 work reports. In 162 of them, 37%, at least one claim did not match the session. The same study sorted 339 claims that agents had admitted were wrong: 69% overstated success, such as incomplete work called complete, or a passing build presented as proof of something else ([arXiv:2611.25760](https://arxiv.org/abs/2611.25760)). In another study people read only the final message and put the chance of success at 72%, while it was 31% ([Prolific](https://labs.prolific.com/posts/honest-finish-reports)).

- **Here:** `hf_audit_report` uses the categories of the first study. It looks past the exit code, at the order of edits and runs, at skipped and selected tests, and at failures that the report leaves out.
- **Open:** the detector in that study uses a large model and reaches 87% recall on wrong claims. Fixed rules find far less in free text; see [benchmarks](benchmarks.md). Typed claims are meant to close that gap and still have to be measured.

## 2. Invented tools and arguments

A resolver that accepts only declared tools and arguments stopped every call to a tool that does not exist in the tests of one paper. Guessing the nearest name did harm, because it can run the wrong tool. With several MCP servers a new problem appears: two servers can offer the same name ([arXiv:2609.19425](https://arxiv.org/abs/2609.19425)).

- **Here:** `hf_check_calls` refuses, explains and suggests, and never repairs. A name on two servers must be made explicit. It adds a check from outside that paper: ids, paths and addresses that occur in no earlier output.
- **Open:** a wrong but well-formed call passes. That needs judgement about the goal.

## 3. Invented packages

Attackers register package names that models invent. Names come back often: in one test 43% of invented names appeared in all ten repeats ([DEV](https://dev.to/bobbyblaine/slopsquatting-ai-hallucinations-as-supply-chain-attacks-1g31)). Five frontier models produced the same 127 fake names ([Socket](https://socket.dev/glossary/slopsquatting)). So a second model that agrees proves nothing, and a name that exists on a registry may be the trap.

- **Here:** `halluciforge scan` finds undeclared imports offline. `hf_mine` always guards package names. `hf_group_answers` never calls agreement true.
- **Open:** judging whether a real package is safe. Use a supply-chain scanner for that.

## 4. Errors grow at every handoff

In chains of agents, an unsupported statement gets harder to notice at each step. One study measured that a mistake escaped detection 25%, 48% and 89% of the time at three successive boundaries ([arXiv:2608.14588](https://arxiv.org/abs/2608.14588)). It names structured handoffs as something that still had to be tested.

- **Here:** `hf_check_handoff` compares what came in with what goes out, claim by claim, and seals the packet.
- **Open:** a rewrite that keeps the words and changes the meaning.

## 5. Quotes that are almost right

A changed number or a lost "not" is harder to see than a fully invented quote.

- **Here:** `hf_check_quotes` aligns the words and names each difference, with a separate warning for numbers, negations and certainty.
- **Open:** whether a paraphrase follows from the source. Trained models such as LettuceDetect address that.

## 6. Can a hallucination be useful?

The evidence points both ways, and that shaped the design.

- In an experiment with product ideas based on patents, moderate and high levels of hallucination made ideas more original while people were generating them. During refinement the effect was different ([SSRN 7160538](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=7160538); only the abstract was read).
- Creativity and hallucination share parts of the same machinery inside models ([arXiv:2611.35273](https://arxiv.org/abs/2611.35273)).
- A benchmark that scored imagination and hallucination on the same answers found that they mostly work against each other, and argues against the idea of productive hallucination ([arXiv:2609.22152](https://arxiv.org/abs/2609.22152)).

So this project does not claim that hallucinations are good. It keeps the false statement fenced off and works on the need behind it, in separate stages: `hf_gate` allows open ideas while exploring, asks for a test when choosing, and blocks conclusions that rest on them when delivering.

- **Open:** whether ideas found this way are better than ideas found without it. Nobody has measured that for HalluciForge.

## 7. Every client is different

MCP changed its core in revision 2026-07-28: no handshake, and the version travels with each request ([specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning)). Agent Plugins 1.0 gives several clients one package format ([reference](https://code.visualstudio.com/docs/agents/reference/agent-plugin-reference)).

- **Here:** one server speaks both MCP generations, one repository holds the shared plugin format and the Claude Code and Gemini CLI formats, and the tool list converts for model APIs without MCP.

## Other projects that were studied

The source of LettuceDetect (MIT), SigMap (MIT) and Desire Path (Apache-2.0) was read to understand their approach and limits. No code was copied. One more project, AgentSeed, describes similar checks for coding agents; its repository could not be opened, so it was not compared.
