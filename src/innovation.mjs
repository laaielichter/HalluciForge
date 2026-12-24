import {epistemicSplit} from "./epistemic-split.mjs";
import {assertedEvidenceLinks} from "./evidence-links.mjs";
export const { runInnovation, innovationTools } = (function innovationEngine(){
  const s={type:"string",minLength:1,maxLength:2000}, id={type:"string",minLength:1,maxLength:100,pattern:"^[a-zA-Z0-9][a-zA-Z0-9_.-]*$"}, score={type:"number",minimum:0,maximum:1}, bool={type:"boolean"};
  const en=(...values)=>({enum:values});
  const list=(items,minItems=0,maxItems=40)=>({type:"array",items,minItems,maxItems});
  const ob=(properties,required=Object.keys(properties))=>({type:"object",properties,required,additionalProperties:false});
  const unique=(items,k)=>{if(new Set(items.map(x=>typeof x==="string"?x:x[k])).size!==items.length)throw Error("Duplicate "+k);return items};
  function validate(v,sc,path="args"){
    const bad=()=>{throw Error("Invalid "+path)};
    if(sc.enum){if(!sc.enum.includes(v))bad();return}
    switch(sc.type){
      case "string":if(typeof v!=="string"||!v.trim()||v.length<sc.minLength||v.length>sc.maxLength||(sc.pattern&&!new RegExp(sc.pattern).test(v)))bad();break;
      case "number":if(typeof v!=="number"||!Number.isFinite(v)||v<sc.minimum||v>sc.maximum)bad();break;
      case "boolean":if(typeof v!=="boolean")bad();break;
      case "array":if(!Array.isArray(v)||v.length<sc.minItems||v.length>sc.maxItems)bad();for(let i=0;i<v.length;i++)validate(v[i],sc.items,path+"["+i+"]");break;
      case "object":if(!v||typeof v!=="object"||Array.isArray(v))bad();for(const key of sc.required)if(!Object.hasOwn(v,key))bad();for(const key of Object.keys(v)){if(!Object.hasOwn(sc.properties,key))bad();validate(v[key],sc.properties[key],path+"."+key)}break;
      default:bad();
    }
  }
  const observation=ob({id,text:s});
  const report=ob({claimId:id,sourceId:id,relation:en("supports","contradicts","unknown"),excerpt:s});
  const source=ob({id,locator:s,originCluster:id,reviewer:id});
  const defs=[
    ["hf_epistemic_split","Validate and separate caller-labeled fragments. Provide 1-10 distinct sourceIds for sourced_claim only; omit sourceIds for every other kind. Does not infer truth, fetch citations or authorize actions.",ob({fragments:list(ob({id,kind:en("observation","sourced_claim","unsupported_claim","speculation","creative_seed","action"),text:s,sourceIds:{...list(id,1,10),uniqueItems:true}},["id","kind","text"]),1,50)})],
    ["hf_generate","Generate bounded speculative candidates by combining caller-supplied mechanisms and predictions; optional external model proposals remain unverified.",ob({domain:s,observation:s,mechanisms:list(ob({id,mechanism:s,prediction:s}),1,20),modelProposals:list(ob({id,claim:s,prediction:s,model:s}),0,20)},["domain","observation","mechanisms"])],
    ["hf_abduce","Order candidate explanations by declared observation coverage and contradictions; no truth ranking.",ob({observations:list(observation,1),candidates:list(ob({id,explains:list(id),contradicts:list(id),assumptions:list(s)}),1,30)})],
    ["hf_analogize","Find structural motif overlaps and propose explicit cross-domain transfer hypotheses.",ob({targetDomain:s,target:s,motifs:list(id,1),analogues:list(ob({id,domain:s,principle:s,motifs:list(id,1),boundary:s}),1,30)})],
    ["hf_provenance","Map claims to caller-reported source clusters. Set includeLinks to include deduplicated, caller-reported claim-to-source evidence links. Reports are not authenticated.",ob({claims:list(ob({id,claim:s}),1),sources:list(source),reports:list(report,0,100),includeLinks:bool},["claims","sources","reports"])],
    ["hf_verify","Triage declared evidence with source-cluster and reviewer diversity checks; does not authenticate.",ob({claimId:id,proposer:id,sources:list(source),reports:list(report,0,100)})],
    ["hf_counter","Build falsification, alternative mechanism, confounder and boundary test requests.",ob({claim:s,prediction:s,alternative:s,confounders:list(s,0,12),boundary:s})],
    ["hf_novelty","Compute transparent lexical overlap with supplied prior-art descriptions, not legal or scientific novelty.",ob({idea:s,priorArt:list(ob({id,summary:s}),0,60)})],
    ["hf_feasibility","Separate criterion estimates, confidence, unknowns and blockers without a truth score.",ob({criteria:list(ob({id,estimate:score,confidence:score,weight:{type:"number",minimum:0.000001,maximum:100},blocker:bool}),1,30)})],
    ["hf_route","Choose a compact sequence of tools for an explicit research goal.",ob({goal:en("ideate","explain","transfer","verify","challenge","novelty","feasibility","evaluate","calibrate","safe_workflow","finish","cite","call_tools","hand_off","invent","deliver")})],
    ["hf_preflight","Review declared workflow side effects and risks; advisory only, no execution or authority grant.",ob({steps:list(ob({id,network:bool,privateData:bool,untrustedInput:bool,executesCode:bool,mutates:bool,highRisk:bool}),1,30)})],
    ["hf_feedback","Compute Brier score and a bounded calibration suggestion from labeled predictions.",ob({cases:list(ob({id,prediction:score,outcome:bool}),1,100)})],
    ["hf_benchmark","Compare paired candidate and baseline labels against supplied expected outcomes.",ob({cases:list(ob({id,expected:s,baseline:s,candidate:s}),1,100)})]
  ];
  const schemaMap=new Map(defs.map(([name,description,inputSchema])=>[name,{name,description,inputSchema,annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}}]));
  const vocabulary=t=>new Set(t.toLowerCase().normalize("NFKC").match(/[\p{L}\p{N}]+/gu)||[]);
  const overlap=(a,b)=>{const u=new Set([...a,...b]);return u.size?[...a].filter(x=>b.has(x)).length/u.size:0};
  const round=x=>Math.round(x*10000)/10000;
  const evidenceGraph=(claims,sources,reports)=>{
    unique(claims,"id");unique(sources,"id");const cm=new Set(claims.map(x=>x.id)),sm=new Map(sources.map(x=>[x.id,x]));
    for(const r of reports)if(!cm.has(r.claimId)||!sm.has(r.sourceId))throw Error("Unknown claim or source");
    return claims.map(c=>{const rs=reports.filter(r=>r.claimId===c.id);const relationClusters=relation=>[...new Set(rs.filter(r=>r.relation===relation).map(r=>sm.get(r.sourceId).originCluster))].sort();return {claimId:c.id,sourceIds:[...new Set(rs.map(r=>r.sourceId))].sort(),supportClusters:relationClusters("supports"),counterClusters:relationClusters("contradicts"),unknownClusters:relationClusters("unknown"),unlinked:rs.length===0}})
  };
  function runInnovation(name,a){
    const definition=schemaMap.get(name);if(!definition)throw Error("Unknown tool: "+name);
    validate(a,definition.inputSchema);
    switch(name){
      case "hf_epistemic_split":return epistemicSplit(a.fragments);
      case "hf_generate":{unique(a.mechanisms,"id");unique(a.modelProposals??[],"id");return {domain:a.domain,observation:a.observation,candidates:[...a.mechanisms.map(m=>({id:"mechanism-"+m.id,claim:"Hypothesis: "+m.mechanism+" may explain the observation.",prediction:m.prediction,origin:"caller_mechanism"})),...(a.modelProposals??[]).map(m=>({id:"model-"+m.id,claim:m.claim,prediction:m.prediction,origin:"caller_model",model:m.model}))],verified:false,nextAction:"Declare discriminating tests and independent sources."}}
      case "hf_abduce":{unique(a.observations,"id");unique(a.candidates,"id");const ids=new Set(a.observations.map(o=>o.id));const results=a.candidates.map(c=>{unique(c.explains,"observation ID");unique(c.contradicts,"observation ID");if([...c.explains,...c.contradicts].some(x=>!ids.has(x)))throw Error("Unknown observation");if(c.explains.some(x=>c.contradicts.includes(x)))throw Error("Inconsistent observation mapping");return {id:c.id,coverage:round(c.explains.length/ids.size),unexplained:[...ids].filter(x=>!c.explains.includes(x)&&!c.contradicts.includes(x)),contradictions:c.contradicts,assumptionCount:c.assumptions.length}});results.sort((x,y)=>x.contradictions.length-y.contradictions.length||y.coverage-x.coverage||x.assumptionCount-y.assumptionCount||x.id.localeCompare(y.id));return {results,verified:false,limitation:"Coverage and assumptions are caller annotations, not measured explanatory power."}}
      case "hf_analogize":{unique(a.analogues,"id");const target=new Set(a.motifs);const matches=a.analogues.filter(x=>x.domain!==a.targetDomain).map(x=>{const shared=[...new Set(x.motifs)].filter(m=>target.has(m));return {id:x.id,sourceDomain:x.domain,sharedMotifs:shared,overlap:round(overlap(target,new Set(x.motifs))),hypothesis:"Explore whether "+x.principle+" transfers to "+a.target,transferBoundary:x.boundary,nextAction:"Test whether the mapped causal mechanism holds in the target domain."}}).filter(x=>x.sharedMotifs.length).sort((x,y)=>y.overlap-x.overlap||x.id.localeCompare(y.id));return {matches,verified:false}}
      case "hf_provenance": {
        const claims=evidenceGraph(a.claims,a.sources,a.reports);
        const out={claims,authenticated:false,limitation:"Origin clusters and source locators are caller declarations."};
        if(a.includeLinks)out.links=assertedEvidenceLinks(a.reports);
        return out;
      }
      case "hf_verify":{const g=evidenceGraph([{id:a.claimId}],a.sources,a.reports)[0];const sm=new Map(a.sources.map(x=>[x.id,x]));const eligible=a.reports.filter(r=>r.relation==="supports"&&sm.get(r.sourceId).reviewer!==a.proposer);const clusters=new Set(eligible.map(r=>sm.get(r.sourceId).originCluster));const reviewers=new Set(eligible.map(r=>sm.get(r.sourceId).reviewer));return {claimId:a.claimId,status:g.counterClusters.length?"counterevidence_reported":clusters.size>=2&&reviewers.size>=2?"multiple_support_reports":"insufficient_independent_reports",declaredClusters:clusters.size,declaredReviewers:reviewers.size,counterClusters:g.counterClusters,verified:false,nextAction:"Authenticate originals, review independence and replicate."}}
      case "hf_counter":return {claim:a.claim,tests:[{kind:"falsification",question:"Under a controlled trial, when does the predicted result fail?",prediction:a.prediction},{kind:"rival",question:"Can the alternative explain the same observation?",alternative:a.alternative},...a.confounders.map(c=>({kind:"confounder",question:"Control this variable independently and retest.",variable:c})),{kind:"boundary",question:"Test on both sides of the stated boundary.",boundary:a.boundary}],executed:false}
      case "hf_novelty":{unique(a.priorArt,"id");const t=vocabulary(a.idea);const nearest=a.priorArt.map(x=>({id:x.id,lexicalOverlap:round(overlap(t,vocabulary(x.summary)))})).sort((x,y)=>y.lexicalOverlap-x.lexicalOverlap||x.id.localeCompare(y.id)).slice(0,5);return {nearest,coverage:a.priorArt.length,status:a.priorArt.length?"lexical_triage_only":"no_prior_art_supplied",noveltyEstablished:false}}
      case "hf_feasibility":{unique(a.criteria,"id");const w=a.criteria.reduce((n,x)=>n+x.weight,0);const lower=a.criteria.reduce((n,x)=>n+x.weight*x.estimate*x.confidence,0)/w;const upper=lower+a.criteria.reduce((n,x)=>n+x.weight*(1-x.confidence),0)/w;return {declaredWeightedRange:[round(lower),round(upper)],blockers:a.criteria.filter(x=>x.blocker).map(x=>x.id),lowConfidence:a.criteria.filter(x=>x.confidence<.5).map(x=>x.id),feasibilityEstablished:false,limitation:"Sensitivity range from caller estimates; not a statistical confidence interval."}}
      case "hf_route":{const routes={ideate:["hf_generate","hf_capture","hf_plan"],explain:["hf_abduce","hf_counter"],transfer:["hf_analogize","hf_capture","hf_plan"],verify:["hf_provenance","hf_verify","hf_assess"],challenge:["hf_counter","hf_plan","hf_assess"],novelty:["hf_novelty"],feasibility:["hf_feasibility","hf_preflight"],evaluate:["hf_benchmark"],calibrate:["hf_feedback"],safe_workflow:["hf_preflight"],finish:["hf_audit_report"],cite:["hf_check_quotes","hf_check_refs"],call_tools:["hf_check_calls"],hand_off:["hf_check_handoff"],invent:["hf_mine","hf_forge","hf_capture","hf_plan"],deliver:["hf_gate","hf_audit_report"]};return {tools:routes[a.goal],executionAuthorized:false}}
      case "hf_preflight":{unique(a.steps,"id");let privateSeen=false,untrustedSeen=false;const findings=[];for(const x of a.steps){privateSeen||=x.privateData;untrustedSeen||=x.untrustedInput;const reasons=[];if(x.highRisk)reasons.push("high_risk_requires_expert_review");if(privateSeen&&untrustedSeen&&(x.network||x.executesCode||x.mutates))reasons.push("tainted_private_data_side_effect");if(x.executesCode)reasons.push("isolated_execution_review");if(x.network||x.mutates)reasons.push("explicit_side_effect_review");if(reasons.length)findings.push({id:x.id,reasons})}return {status:findings.length?"review_required":"no_declared_risk_detected",findings,executionAuthorized:false,limitation:"Advisory only; cannot detect omitted capabilities or enforce sandboxing."}}
      case "hf_feedback":{unique(a.cases,"id");const n=a.cases.length;const brier=a.cases.reduce((v,c)=>v+(c.prediction-Number(c.outcome))**2,0)/n;const bias=a.cases.reduce((v,c)=>v+Number(c.outcome)-c.prediction,0)/n;return {cases:n,brier:round(brier),meanBias:round(bias),suggestedOffset:round(Math.max(-.1,Math.min(.1,bias))),persisted:false,limitation:"Validate calibration on held-out data before applying."}}
      case "hf_benchmark":{unique(a.cases,"id");let wins=0,losses=0,baseline=0,candidate=0;for(const c of a.cases){const b=c.baseline===c.expected,k=c.candidate===c.expected;baseline+=Number(b);candidate+=Number(k);wins+=Number(k&&!b);losses+=Number(b&&!k)}const n=a.cases.length;return {cases:n,baselineAccuracy:round(baseline/n),candidateAccuracy:round(candidate/n),delta:round((candidate-baseline)/n),wins,losses,ties:n-wins-losses,externalSuperiorityEstablished:false}}
    }
  }
  return {runInnovation,innovationTools:[...schemaMap.values()]};
})();
