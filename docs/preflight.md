# Review a workflow with preflight

`hf_preflight` reads declarations about a workflow and returns findings for
review. It does not open files or run the declared steps.

The following SDK example reviews a proposed local comparison of fictional
shelf readings. Save it as `preflight.mjs` in a checkout and run
`node preflight.mjs` from the repository root.

```js
import { run } from "./src/core.mjs";

const compare = {
  id: "compare-readings",
  network: false,
  privateData: false,
  untrustedInput: false,
  executesCode: false,
  mutates: false,
  highRisk: false,
};
const local = run("hf_preflight", { steps: [compare] });
const withExport = run("hf_preflight", {
  steps: [compare, { ...compare, id: "write-summary", mutates: true }],
});

console.log(local.status, local.executionAuthorized);
console.log(withExport.status, withExport.executionAuthorized);
console.log(withExport.findings[0].id, withExport.findings[0].reasons[0]);
```

Expected output:

```text
no_declared_risk_detected false
review_required false
write-summary explicit_side_effect_review
```

The first result means that the supplied declarations triggered no rules. A
missing capability can change that outcome. Adding a write requires review
of the side effect, including the destination and permission to write there.
Both results leave execution authorization to the caller's actual permission
and review process.
