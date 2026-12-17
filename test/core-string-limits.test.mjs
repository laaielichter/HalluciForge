import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { run } from "../src/core.mjs";

const cli = (args, input) => spawnSync(process.execPath, ["src/cli.mjs", ...args], {input,encoding:"utf8",timeout:5000});
const listed = cli(["tools"]);
assert.equal(listed.status, 0, listed.stderr);
const catalog = JSON.parse(listed.stdout);

// Walk an advertised input schema by property names, stepping through array items.
const field = (tool, path) => {
  let schema = catalog.find(t => t.name === tool).inputSchema;
  for (const key of path) {
    while (schema.type === "array") schema = schema.items;
    schema = schema.properties[key];
  }
  return schema;
};

const captured = {id:"h1",domain:"engineering",observation:"slow process",claim:"alternative improves metric",proposer:"agentA"};
const plannedTest = {id:"t1",procedure:"controlled trial",metric:"time",unit:"s",operator:"<=",threshold:5};
const dossier = (hypothesis = {}) => ({schemaVersion:1,hypothesis:{...captured,tests:[],...hypothesis},evidence:[]});
const evidence = {id:"e1",testId:"t1",observer:"agentB",source:"synthetic:e1",method:"controlled trial",value:4,unit:"s"};

const cases = [
  {tool:"hf_capture", path:["domain"], max:100, error:/Invalid domain/, args:v => ({...captured,domain:v})},
  {tool:"hf_plan", path:["dossier","hypothesis","domain"], max:100, error:/Invalid domain/, args:v => ({dossier:dossier({domain:v}),tests:[plannedTest]})},
  {tool:"hf_assess", path:["dossier","hypothesis","domain"], max:100, error:/Invalid domain/, args:v => ({dossier:dossier({domain:v})})},
  {tool:"hf_plan", path:["tests","metric"], max:200, error:/Invalid metric/, args:v => ({dossier:dossier(),tests:[{...plannedTest,metric:v}]})},
  {tool:"hf_plan", path:["tests","unit"], max:100, error:/Invalid unit/, args:v => ({dossier:dossier(),tests:[{...plannedTest,unit:v}]})},
  {tool:"hf_assess", path:["dossier","hypothesis","tests","metric"], max:200, error:/Invalid metric/, args:v => ({dossier:dossier({tests:[{...plannedTest,metric:v}]})})},
  {tool:"hf_assess", path:["dossier","hypothesis","tests","unit"], max:100, error:/Invalid unit/, args:v => ({dossier:dossier({tests:[{...plannedTest,unit:v}]})})},
  // The evidence unit must equal the test unit, so the accepted case declares the same long unit;
  // one past the limit fails on the evidence unit's own length, before the unit comparison.
  {tool:"hf_record", path:["evidence","unit"], max:100, error:/Invalid unit/, args:v => ({dossier:dossier({tests:[{...plannedTest,unit:v.length > 100 ? "s" : v}]}),evidence:{...evidence,unit:v}})},
  {tool:"hf_harvest", path:["innovation","supportCriterion","metric"], max:200, error:/Invalid metric/, args:v => ({original:{id:"o1",text:"original claim"},innovation:{id:"i1",domain:"engineering",proposer:"agentA",mechanism:"caching",prediction:"faster",supportCriterion:{...plannedTest,metric:v}}})},
];

for (const c of cases) {
  const label = c.tool + " " + c.path.join(".");
  const atLimit = "x".repeat(c.max), pastLimit = "x".repeat(c.max + 1);

  test(label + ": advertised maxLength matches the runtime limit", () => {
    const schema = field(c.tool, c.path);
    assert.equal(schema.type, "string");
    assert.equal(schema.minLength, 1);
    assert.equal(schema.maxLength, c.max);
  });

  test(label + ": SDK accepts " + c.max + " characters and rejects " + (c.max + 1), () => {
    assert.doesNotThrow(() => run(c.tool, c.args(atLimit)));
    assert.throws(() => run(c.tool, c.args(pastLimit)), c.error);
  });

  test(label + ": CLI accepts " + c.max + " characters and rejects " + (c.max + 1), () => {
    const ok = cli([c.tool], JSON.stringify(c.args(atLimit)));
    assert.equal(ok.status, 0, ok.stderr);
    const rejected = cli([c.tool], JSON.stringify(c.args(pastLimit)));
    assert.equal(rejected.status, 1);
    assert.match(rejected.stderr, c.error);
  });
}

test("wider text fields keep their advertised 2,000-character limit", () => {
  for (const [tool, path] of [["hf_capture",["observation"]],["hf_plan",["tests","procedure"]],["hf_record",["evidence","source"]],["hf_record",["evidence","method"]]]) {
    assert.equal(field(tool, path).maxLength, 2000, tool + " " + path.join("."));
  }
});
