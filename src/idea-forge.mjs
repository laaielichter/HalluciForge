import { excerpt, nameTokens } from "./text.mjs";

// Turns one checked miss into work that can succeed or fail: the boundary (what is not true), routes to a useful
// idea, and for code a contract with a failing test. Nothing here says that the idea is good, new or safe.
const ROUTES = {
  name: [
    { id: "compose", question: "Which existing parts, called in which order, already give this result?", result: "A small helper built from parts that exist.", drop: "Drop this route if a needed step has no existing part." },
    { id: "rename", question: "Does it already exist under another name?", result: "An alias, or a better error message.", drop: "Drop this route if no existing part has the same inputs and result." },
    { id: "build", question: "What would the smallest version accept and return, and who needs it?", result: "A contract with examples, then a failing test.", drop: "Drop this route if no real user can name a case in the last month." },
    { id: "remove_need", question: "What would make this unnecessary?", result: "A simpler design without the missing part.", drop: "Drop this route if the simpler design loses a required result." },
  ],
  fact: [
    { id: "conditions", question: "Under which conditions, scale or period would it be true?", result: "A narrower statement that can be tested.", drop: "Drop this route if every condition you can name is already known to be false." },
    { id: "mechanism", question: "What would have to cause it, and does that cause exist anywhere?", result: "A hypothesis about a mechanism.", drop: "Drop this route if the mechanism contradicts an accepted measurement." },
    { id: "reverse", question: "If the opposite holds, what follows from that?", result: "A prediction to look up or measure.", drop: "Drop this route if both versions predict the same." },
    { id: "measure", question: "Which measurement would settle it, and what result would end the idea?", result: "A test plan with a stop rule for hf_plan.", drop: "Drop this route if nobody can do the measurement." },
  ],
  citation: [
    { id: "real_source", question: "Which real publication comes closest? Search by topic and method, not by the invented title.", result: "A real source, or the knowledge that there is none.", drop: "Drop this route if three separate searches find nothing." },
    { id: "missing_study", question: "If this study does not exist, what would it have measured, on whom, and with what comparison?", result: "A study outline for hf_plan.", drop: "Drop this route if an existing study already answers it." },
  ],
  package: [
    { id: "own_helper", question: "Which few functions did you need from it?", result: "A small helper in your own code, with a test.", drop: "Drop this route if the helper would need security-sensitive code, such as cryptography." },
    { id: "trusted_package", question: "Which package that you already use, or can check by its maintainer and history, does this?", result: "A dependency you can defend.", drop: "Drop this route if you cannot verify who maintains it." },
  ],
};
const FAMILY = { api: "name", tool: "name", feature: "name", parameter: "name", command: "name", setting: "name", file: "name", other: "name", fact: "fact", number: "fact", event: "fact", person: "fact", citation: "citation", package: "package" };

export function forgeIdea({ miss, finding, contract, hypothesis }) {
  const family = FAMILY[miss.kind];
  const output = {
    schemaVersion: 1,
    missId: miss.id,
    boundary: {
      statement: miss.kind === "package" ? `Do not install "${miss.name}".` : `"${excerpt(miss.name, 200)}" is not established.`,
      finding: finding.verdict,
      basis: finding.basis,
      rule: "Keep this next to the idea. The idea may be developed; the original statement may not be repeated as fact.",
    },
    routes: ROUTES[family],
    status: "speculative",
    verified: false,
  };
  if (miss.purpose) output.need = miss.purpose;
  if (contract) {
    if (family !== "name" && miss.kind !== "package") throw new Error(`A contract fits code, tools and features, not kind "${miss.kind}". Use hypothesis instead.`);
    output.contract = contract;
    output.failingTest = renderTest(miss, contract);
  }
  if (hypothesis) output.dossierInput = { tool: "hf_capture", then: "hf_plan", arguments: { id: hypothesis.id, domain: hypothesis.domain, observation: `Idea taken from a checked miss: ${excerpt(miss.name, 300)}`, claim: hypothesis.claim, proposer: hypothesis.proposer, assumptions: [`The original statement is not established (${finding.verdict}).`] }, stopRule: hypothesis.stopRule };
  output.nextAction = contract ? "Save the test, run it once to see it fail, then build the smallest version that passes." : "Answer the questions, keep one route, and call hf_forge again with a contract (code) or a hypothesis (everything else).";
  output.limitations = ["The routes are fixed questions; you supply the answers.", "A passing test shows that the examples work, not that anyone needs it.", ...(miss.kind === "package" ? ["Never register, install or run the invented package to see what happens."] : [])];
  return output;
}

const identifier = (value) => /^[A-Za-z_$][\w$]*$/.test(value);

function renderTest(miss, contract) {
  if (!identifier(contract.name)) throw new Error(`contract.name "${contract.name}" is not a valid function name; suggestion: ${toCamel(contract.name)}`);
  if (!/^(?:\.{1,2}\/)?[\w@./-]+$/.test(contract.module) || contract.module.includes("//")) throw new Error("contract.module must be a plain module path");
  const title = excerpt(miss.purpose ?? contract.name, 100);
  if (contract.language === "python") {
    if (!/^[A-Za-z_][\w.]*$/.test(contract.module)) throw new Error("contract.module must be a dotted Python module name");
    const cases = contract.examples.map((example, index) => `def test_${snake(contract.name)}_${index + 1}():\n    # ${comment(example.note ?? "example")}\n    assert ${contract.name}(*${py(example.args)}) == ${py(example.result)}\n`);
    return { language: "python", fileName: `test_${snake(contract.name)}.py`, runner: "pytest", text: `# ${comment(title)}\nfrom ${contract.module} import ${contract.name}\n\n\n${cases.join("\n\n")}` };
  }
  const cases = contract.examples.map((example, index) => `test(${JSON.stringify(`${contract.name} ${index + 1}: ${example.note ?? "example"}`)}, async () => {\n  assert.deepEqual(await ${contract.name}(...${js(example.args)}), ${js(example.result)});\n});\n`);
  return { language: "javascript", fileName: `${contract.name}.test.mjs`, runner: "node --test", text: `// ${comment(title)}\nimport assert from "node:assert/strict";\nimport test from "node:test";\nimport { ${contract.name} } from ${JSON.stringify(contract.module)};\n\n${cases.join("\n")}` };
}

const comment = (value) => value.replace(/[\r\n\u2028\u2029]+/g, " ");
const js = (value) => JSON.stringify(value).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029").replace(/"__proto__":/g, '["__proto__"]:');
const snake = (name) => nameTokens(name).join("_");
const toCamel = (name) => nameTokens(name).map((token, index) => (index ? token[0].toUpperCase() + token.slice(1) : token)).join("") || "newFunction";
function py(value) {
  if (value === null) return "None";
  if (value === true) return "True";
  if (value === false) return "False";
  if (Array.isArray(value)) return `[${value.map(py).join(", ")}]`;
  if (typeof value === "object") return `{${Object.entries(value).map(([key, item]) => `${py(key)}: ${py(item)}`).join(", ")}}`;
  return JSON.stringify(value);
}
