# What HalluciForge digests establish

`hf_source_ingest` fingerprints the decoded bytes. Run this example from a
checkout with `node --input-type=module` and supply the snippet on stdin.

```js
import { run } from "./src/core.mjs";

const first = run("hf_source_ingest", {
  base64: "YQ==", // a
  metadata: { locator: "fixture-one" },
});
const same = run("hf_source_ingest", {
  base64: "YQ==",
  metadata: { locator: "fixture-two", expectedSha256: first.contentHash },
});
const changed = run("hf_source_ingest", { base64: "Yg==" }); // b
console.log(first.contentHash === same.contentHash, first.contentHash === changed.contentHash);
console.log(same.authentication.verified);
```

This prints `true false` and then `false`. Matching a supplied hash checks
byte identity. The locator and license remain caller declarations. Keep source
attribution and any independent verification with your evidence record.

`hf_experiment_register` fingerprints a manifest of declared criteria,
including the caller's `registeredAt`. Try this snippet in the same way.

```js
import { run } from "./src/core.mjs";

const criteria = {
  hypothesisId: "shelf-1",
  metric: "temperature difference",
  operator: ">=",
  threshold: 1,
  maxRuns: 2,
  registeredAt: "2025-01-01T12:00:00.000Z",
};
const first = run("hf_experiment_register", criteria);
const again = run("hf_experiment_register", criteria);
const later = run("hf_experiment_register", {
  ...criteria,
  registeredAt: "2025-01-01T12:01:00.000Z",
});
console.log(first.sha256 === again.sha256, first.sha256 === later.sha256);
console.log(later.executionAuthorized);
```

This also prints `true false` and then `false`. A caller can supply either
timestamp and obtain a valid digest. Keep contemporaneous evidence of when
criteria were recorded if you need to establish chronology.
