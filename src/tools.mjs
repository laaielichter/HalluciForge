import { innovationTools } from "./innovation.mjs";
import { realityTools } from "./reality-tools.mjs";
const text={type:"string",minLength:1,maxLength:2000};
// Match the shorter runtime limits in core.mjs so schema-valid requests are not rejected.
const domain={...text,maxLength:100},metric={...text,maxLength:200},unit={...text,maxLength:100};
const id={type:"string",pattern:"^[a-zA-Z0-9][a-zA-Z0-9_.-]*$",maxLength:100};
const obj=(properties,required=Object.keys(properties))=>({type:"object",properties,required,additionalProperties:false});
const test=obj({id,procedure:text,metric,unit,operator:{enum:[">=","<=","=="]},threshold:{type:"number"}});
const ev=obj({id,testId:id,observer:id,source:text,method:text,value:{type:"number"},unit});
const hypothesis=obj({id,domain,observation:text,claim:text,proposer:id,assumptions:{type:"array",items:text,maxItems:30},tests:{type:"array",items:test,maxItems:30}});
const dossier=obj({schemaVersion:{const:1},hypothesis,evidence:{type:"array",items:ev,maxItems:200}});
const tool=(name,description,inputSchema)=>({name,description,inputSchema,annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}});
export const tools=[
tool("hf_experiment_register","Return a portable SHA-256 digest of declared experiment criteria. Time is caller-supplied, not independently verified. Nothing is stored, scheduled, executed or authorized.",obj({hypothesisId:id,metric:{type:"string",minLength:1,maxLength:100,pattern:"\\S"},operator:{enum:[">=","<=","=="]},threshold:{type:"number"},maxRuns:{type:"integer",minimum:1,maximum:100},registeredAt:{type:"string",minLength:24,maxLength:27,description:"Canonical UTC ISO timestamp with milliseconds, as returned by Date.toISOString(); caller-supplied."}})),
tool("hf_source_ingest","Fingerprint caller-supplied canonical base64 bytes locally. Locator, license and media type are declarations, not authenticated evidence. Does not read URLs or paths, persist bytes, or authenticate sources.",obj({base64:{type:"string",maxLength:174764,pattern:"^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$"},metadata:obj({locator:{type:"string",minLength:1,maxLength:512},license:{type:"string",minLength:1,maxLength:512},mediaType:{type:"string",minLength:1,maxLength:512},expectedSha256:{type:"string",pattern:"^[a-f0-9]{64}$"}},[])},["base64"])),
tool("hf_capture","Capture an unverified hypothesis from an observation. Returns a portable dossier; does not establish facts.",obj({id,domain,observation:text,claim:text,proposer:id,assumptions:{type:"array",items:text,maxItems:30}},["id","domain","observation","claim","proposer"])),
tool("hf_harvest","Separate an unverified original claim, a caller-reported correction and an optional speculative hypothesis with an explicit support criterion (failure counts against the hypothesis). Does not verify, generate ideas or run experiments.",obj({
  original:obj({id,text}),
  correction:obj({text,basis:text}),
  innovation:obj({id,domain,proposer:id,mechanism:text,prediction:text,assumptions:{type:"array",items:text,maxItems:30},supportCriterion:test},["id","domain","proposer","mechanism","prediction","supportCriterion"])
},["original"])),
tool("hf_plan","Define falsifiable numeric tests before recording evidence. Returns updated dossier.",obj({dossier,tests:{type:"array",items:test,maxItems:30}})),
tool("hf_record","Append a caller-reported measurement with source and observer identity. Does not authenticate evidence.",obj({dossier,evidence:ev})),
tool("hf_assess","Assess reported support and counterevidence without asserting verification.",obj({dossier})),
tool("hf_compare","Compare alternative hypotheses under identical declared test definitions. Never auto-selects a winner.",obj({dossiers:{type:"array",items:dossier,minItems:2,maxItems:20}}))
,...innovationTools
,...realityTools
];

// Named selections keep the tool list short: every advertised tool costs the agent context in each request.
const names = (list) => list.map((entry) => entry.name);
const dossierTools = ["hf_harvest", "hf_capture", "hf_plan", "hf_record", "hf_assess"];
export const PROFILES = {
  check: names(realityTools).filter((name) => ["hf_audit_report", "hf_check_quotes", "hf_check_calls", "hf_check_refs", "hf_check_handoff", "hf_group_answers"].includes(name)),
  forge: ["hf_mine", "hf_forge", "hf_gate", ...dossierTools],
  essential: names(realityTools),
  all: names(tools),
};

export function selectTools(selection = "all") {
  const wanted = new Set();
  for (const part of selection.split(",").map((value) => value.trim()).filter(Boolean)) {
    if (Object.hasOwn(PROFILES, part)) PROFILES[part].forEach((name) => wanted.add(name));
    else if (tools.some((entry) => entry.name === part)) wanted.add(part);
    else throw new Error(`Unknown tool or profile "${part}". Profiles: ${Object.keys(PROFILES).join(", ")}`);
  }
  if (!wanted.size) throw new Error("The tool selection is empty");
  return tools.filter((entry) => wanted.has(entry.name));
}