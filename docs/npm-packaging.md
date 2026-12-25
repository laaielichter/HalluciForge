# Packaging and releasing HalluciForge

Use Node.js 22 or later. CI checks the package on Node 22 and 24. It never publishes by itself: the maintainer starts [the publish workflow](../.github/workflows/publish.yml) by hand on `main`. That workflow tests and publishes the version in `package.json` and then creates the GitHub release. npm must list it as a trusted publisher first, so no token is stored in the repository.

## By hand

From a clean checkout of the intended release commit:

```sh
npm test
npm run benchmark
npm run pack:check
npm pack --ignore-scripts
```

The check compares the actual archive against the explicit manifest allowlist, installs it in an empty project offline without lifecycle scripts, and tests the ESM SDK, CLI, MCP initialization and opt-in provenance links. Tests, benchmarks, workflows and research notes stay in the repository.

Only publish the tested tarball after CI is green and the maintainer has authorized the release. Use the existing authorized npm account, confirm the version is unused, and pass the tarball to npm rather than packing the working directory again. Confirm the registry version and tarball integrity and check the published package from an empty project before announcing it.
