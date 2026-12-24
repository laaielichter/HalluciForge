import { runInnovation } from "./innovation.mjs";
import { sourceEvidence } from "./source-evidence.mjs";
import { registerExperiment } from "./experiment-register.mjs";
import { isRealityTool, runRealityTool } from "./reality-tools.mjs";
export const { run } = (function engine(){
  const fail=(m)=>{throw new Error(m)};
  const str=(v,k,max=2000)=>{if(typeof v!=="string"||!v.trim()||v.length>max)fail("Invalid "+k);return v.trim()};
  const num=(v,k)=>{if(typeof v!=="number"||!Number.isFinite(v))fail("Invalid "+k);return v};
  const obj=(v,k)=>{if(!v||typeof v!=="object"||Array.isArray(v))fail("Invalid "+k);return v};
  const arr=(v,k,max)=>{if(!Array.isArray(v)||v.length>max)fail("Invalid "+k);return v};
  const choice=(v,allowed,k)=>{if(!allowed.includes(v))fail("Invalid "+k);return v};
  const ident=(v,k)=>{v=str(v,k,100);if(!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(v))fail("Invalid "+k);return v};
  const test=(t)=>{obj(t,"test");return {id:ident(t.id,"test.id"),procedure:str(t.procedure,"procedure"),metric:str(t.metric,"metric",200),unit:str(t.unit,"unit",100),operator:choice(t.operator,[">=","<=","=="],"operator"),threshold:num(t.threshold,"threshold")}};
  const hypothesis=(a)=>{obj(a,"hypothesis");const tests=arr(a.tests??[],"tests",30).map(test);if(new Set(tests.map(t=>t.id)).size!==tests.length)fail("Duplicate test ID");return {id:ident(a.id,"id"),domain:str(a.domain,"domain",100),observation:str(a.observation,"observation"),claim:str(a.claim,"claim"),proposer:ident(a.proposer,"proposer"),assumptions:arr(a.assumptions??[],"assumptions",30).map(x=>str(x,"assumption")),tests}};
  const evidence=(e,h)=>{obj(e,"evidence");const t=h.tests.find(t=>t.id===e.testId);if(!t)fail("Unknown test ID");const unit=str(e.unit,"unit",100);if(unit!==t.unit)fail("Unit mismatch");return {id:ident(e.id,"evidence.id"),testId:t.id,observer:ident(e.observer,"observer"),source:str(e.source,"source"),method:str(e.method,"method"),value:num(e.value,"value"),unit}};
  const dossier=(d)=>{obj(d,"dossier");if(d.schemaVersion!==1)fail("Unsupported dossier version");const h=hypothesis(d.hypothesis);const es=arr(d.evidence,"evidence",200).map(e=>evidence(e,h));if(new Set(es.map(e=>e.id)).size!==es.length)fail("Duplicate evidence ID");return {schemaVersion:1,hypothesis:h,evidence:es}};
  const passes=(t,e)=>t.operator===">="?e.value>=t.threshold:t.operator==="<="?e.value<=t.threshold:e.value===t.threshold;
  const assess=(raw)=>{const d=dossier(raw),h=d.hypothesis;const results=h.tests.map(t=>{const es=d.evidence.filter(e=>e.testId===t.id);const other=es.filter(e=>e.observer!==h.proposer);const good=other.filter(e=>passes(t,e));const bad=other.filter(e=>!passes(t,e));return {testId:t.id,status:good.length&&bad.length?"conflicting_reports":bad.length?"counterevidence_reported":good.length?"support_reported":es.length?"self_report_only":"untested",support:good.map(e=>e.id),counterevidence:bad.map(e=>e.id),selfReports:es.filter(e=>e.observer===h.proposer).map(e=>e.id)}});
    const states=results.map(r=>r.status);const status=states.includes("conflicting_reports")?"conflicting_reports":states.includes("counterevidence_reported")?"counterevidence_reported":states.length&&states.every(s=>s==="support_reported")?"support_reported_for_all_tests":"insufficient_evidence";
    return {hypothesisId:h.id,status,results,verified:false,limitations:["Evidence is supplied by callers; source authenticity, observer independence and experimental quality are not verified.","Passing a specified test does not establish truth, novelty or safety."],nextAction:status==="support_reported_for_all_tests"?"Independently authenticate sources and replicate before accepting the claim.":status==="counterevidence_reported"||status==="conflicting_reports"?"Investigate counterevidence and competing explanations; do not promote the claim.":"Collect independent observations for missing tests."}};
  function run(name,args){obj(args,"arguments");switch(name){
    case "hf_experiment_register":return {...registerExperiment(args),timestamp:{basis:"caller-supplied",verified:false}};
    case "hf_source_ingest": {
      if (!Object.hasOwn(args, "base64") || Object.keys(args).some(key => key !== "base64" && key !== "metadata")) fail("Invalid source ingest arguments");
      return sourceEvidence(args.base64, Object.hasOwn(args, "metadata") ? args.metadata : undefined);
    }
    case "hf_capture":return {schemaVersion:1,hypothesis:hypothesis({...args,tests:[]}),evidence:[]};
    case "hf_harvest": {
      const strict = (value, keys, label) => {
        obj(value,label);
        if (Object.keys(value).some(key => !keys.includes(key))) fail("Unsupported " + label + " field");
        return value;
      };
      strict(args,["original","correction","innovation"],"harvest");
      const source = strict(args.original,["id","text"],"original");
      const original = {id:ident(source.id,"original.id"),text:str(source.text,"original.text"),status:"unverified"};
      let correction = null;
      if (Object.hasOwn(args,"correction")) {
        const c = strict(args.correction,["text","basis"],"correction");
        correction = {text:str(c.text,"correction.text"),basis:str(c.basis,"correction.basis"),status:"caller_reported",verified:false};
      }
      let candidate = null;
      if (Object.hasOwn(args,"innovation")) {
        const i = strict(args.innovation,["id","domain","proposer","mechanism","prediction","assumptions","supportCriterion"],"innovation");
        const id = ident(i.id,"innovation.id");
        if (id === original.id) fail("Innovation ID must differ from original ID");
        const mechanism = str(i.mechanism,"innovation.mechanism");
        const supportCriterion = test(strict(i.supportCriterion,["id","procedure","metric","unit","operator","threshold"],"supportCriterion"));
        const h = hypothesis({id,domain:i.domain,proposer:i.proposer,observation:mechanism,claim:i.prediction,assumptions:i.assumptions,tests:[supportCriterion]});
        candidate = {derivedFrom:original.id,status:"speculative",dossier:{schemaVersion:1,hypothesis:h,evidence:[]}};
      }
      return {schemaVersion:1,original,correction,candidate,verified:false};
    }
    case "hf_plan":{const d=dossier(args.dossier);if(d.evidence.length)fail("Cannot alter a plan after evidence; create a new hypothesis version");return {...d,hypothesis:hypothesis({...d.hypothesis,tests:args.tests})};}
    case "hf_record":{const d=dossier(args.dossier);return dossier({...d,evidence:[...d.evidence,evidence(args.evidence,d.hypothesis)]});}
    case "hf_assess":return assess(args.dossier);
    case "hf_compare":{const ds=arr(args.dossiers,"dossiers",20).map(dossier);if(ds.length<2)fail("Provide at least two dossiers");if(new Set(ds.map(d=>d.hypothesis.id)).size!==ds.length)fail("Duplicate hypothesis ID");const h=ds[0].hypothesis;const comparable=ds.every(d=>d.hypothesis.domain===h.domain&&d.hypothesis.observation===h.observation&&JSON.stringify(d.hypothesis.tests)===JSON.stringify(h.tests));return {comparable,results:ds.map(assess),winner:null,nextAction:comparable?"Compare reported evidence and independently replicate; no automatic winner.":"Align observation, domain and test definitions before comparing."};}
    default:return isRealityTool(name)?runRealityTool(name,args):runInnovation(name,args);
  }}
  return {run};
})();
