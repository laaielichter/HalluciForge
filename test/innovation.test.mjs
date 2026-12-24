import test from "node:test";
import assert from "node:assert/strict";
import {run} from "../src/core.mjs";
import {tools} from "../src/tools.mjs";
const fixtures=[
  [
    "hf_generate",
    {
      "domain": "education",
      "observation": "low recall",
      "mechanisms": [
        {
          "id": "m1",
          "mechanism": "spacing",
          "prediction": "recall improves"
        }
      ]
    },
    "verified",
    false
  ],
  [
    "hf_abduce",
    {
      "observations": [
        {
          "id": "o1",
          "text": "heat"
        }
      ],
      "candidates": [
        {
          "id": "c1",
          "explains": [
            "o1"
          ],
          "contradicts": [],
          "assumptions": []
        }
      ]
    },
    "results.0.coverage",
    1
  ],
  [
    "hf_analogize",
    {
      "targetDomain": "logistics",
      "target": "routing",
      "motifs": [
        "feedback"
      ],
      "analogues": [
        {
          "id": "a1",
          "domain": "engineering",
          "principle": "adaptive control",
          "motifs": [
            "feedback"
          ],
          "boundary": "delay"
        }
      ]
    },
    "matches.0.id",
    "a1"
  ],
  [
    "hf_provenance",
    {
      "claims": [
        {
          "id": "h1",
          "claim": "test"
        }
      ],
      "sources": [
        {
          "id": "s1",
          "locator": "synthetic:a",
          "originCluster": "c1",
          "reviewer": "reviewer"
        }
      ],
      "reports": [
        {
          "claimId": "h1",
          "sourceId": "s1",
          "relation": "supports",
          "excerpt": "synthetic report"
        }
      ]
    },
    "claims.0.supportClusters.0",
    "c1"
  ],
  [
    "hf_verify",
    {
      "claimId": "h1",
      "proposer": "agent",
      "sources": [
        {
          "id": "s1",
          "locator": "synthetic:a",
          "originCluster": "c1",
          "reviewer": "reviewer"
        }
      ],
      "reports": [
        {
          "claimId": "h1",
          "sourceId": "s1",
          "relation": "supports",
          "excerpt": "synthetic report"
        }
      ]
    },
    "status",
    "insufficient_independent_reports"
  ],
  [
    "hf_counter",
    {
      "claim": "test",
      "prediction": "improve",
      "alternative": "rival",
      "confounders": [
        "temperature"
      ],
      "boundary": "extremes"
    },
    "tests.length",
    4
  ],
  [
    "hf_novelty",
    {
      "idea": "soil moisture",
      "priorArt": [
        {
          "id": "a1",
          "summary": "soil moisture"
        }
      ]
    },
    "nearest.0.lexicalOverlap",
    1
  ],
  [
    "hf_feasibility",
    {
      "criteria": [
        {
          "id": "c1",
          "estimate": 1,
          "confidence": 0,
          "weight": 1,
          "blocker": true
        }
      ]
    },
    "declaredWeightedRange.0",
    0
  ],
  [
    "hf_route",
    {
      "goal": "verify"
    },
    "tools.0",
    "hf_provenance"
  ],
  [
    "hf_preflight",
    {
      "steps": [
        {
          "id": "s1",
          "network": false,
          "privateData": true,
          "untrustedInput": true,
          "executesCode": false,
          "mutates": false,
          "highRisk": false
        },
        {
          "id": "s2",
          "network": true,
          "privateData": false,
          "untrustedInput": false,
          "executesCode": false,
          "mutates": false,
          "highRisk": false
        }
      ]
    },
    "status",
    "review_required"
  ],
  [
    "hf_feedback",
    {
      "cases": [
        {
          "id": "p1",
          "prediction": 1,
          "outcome": false
        }
      ]
    },
    "brier",
    1
  ],
  [
    "hf_benchmark",
    {
      "cases": [
        {
          "id": "a1",
          "expected": "yes",
          "baseline": "yes",
          "candidate": "no"
        }
      ]
    },
    "delta",
    -1
  ]
];
const negatives=[
  [
    "hf_verify",
    {
      "claimId": "h1",
      "proposer": "agent",
      "sources": [
        {
          "id": "s1",
          "locator": "synthetic:a",
          "originCluster": "c1",
          "reviewer": "reviewer"
        }
      ],
      "reports": [
        {
          "claimId": "h1",
          "sourceId": "missing",
          "relation": "supports",
          "excerpt": "synthetic report"
        }
      ]
    }
  ],
  [
    "hf_benchmark",
    {
      "cases": []
    }
  ],
  [
    "hf_abduce",
    {
      "observations": [
        {
          "id": "o1",
          "text": "heat"
        }
      ],
      "candidates": [
        {
          "id": "c1",
          "explains": [
            "o2"
          ],
          "contradicts": [],
          "assumptions": []
        }
      ]
    }
  ],
  [
    "hf_feedback",
    {
      "cases": [
        {
          "id": "p1",
          "prediction": 2,
          "outcome": false
        }
      ]
    }
  ],
  [
    "hf_preflight",
    {
      "steps": [
        {
          "id": "s1",
          "network": "false",
          "privateData": true,
          "untrustedInput": true,
          "executesCode": false,
          "mutates": false,
          "highRisk": false
        }
      ]
    }
  ]
];
const get=(v,path)=>path.split(".").reduce((o,k)=>o[k],v);
for(const [name,args,path,expected] of fixtures)test(name,()=>assert.equal(get(run(name,args),path),expected));
for(const [name,args] of negatives)test(name+" rejects invalid input",()=>assert.throws(()=>run(name,args)));
test("unique tool catalog and routing",()=>{assert.equal(tools.length,30);assert.equal(new Set(tools.map(t=>t.name)).size,30);for(const n of run("hf_route",{goal:"verify"}).tools)assert.ok(tools.some(t=>t.name===n))});
