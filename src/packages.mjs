import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { editDistance } from "./text.mjs";

// Which packages a change adds, what the project itself shows about them, and, only when asked, what the public
// registry says. Nothing is installed and no code of a package is run.

// Well-known names. A new name that is one letter away from one of these deserves a second look.
const POPULAR = {
  npm: "react react-dom react-router react-router-dom react-redux react-query react-native react-hook-form preact next nuxt vue vuex vue-router pinia svelte angular jquery lodash lodash-es underscore ramda rxjs axios node-fetch got superagent undici express fastify koa hono body-parser cookie-parser cors helmet morgan multer passport jsonwebtoken bcrypt bcryptjs dotenv commander yargs minimist inquirer prompts chalk kleur picocolors colors ora debug winston pino moment dayjs date-fns luxon uuid nanoid classnames clsx tailwindcss postcss autoprefixer sass less styled-components webpack rollup vite esbuild parcel babel typescript ts-node tsx eslint prettier jest vitest mocha chai sinon ava cypress playwright puppeteer cheerio jsdom zod yup joi ajv prisma sequelize typeorm mongoose mongodb mysql mysql2 redis ioredis sqlite3 better-sqlite3 knex drizzle-orm graphql apollo-server socket.io socket.io-client three d3 chart.js echarts pixi.js gsap framer-motion immer redux redux-thunk zustand mobx jotai recoil swr formik semver glob rimraf mkdirp fs-extra chokidar execa cross-env concurrently nodemon husky lint-staged marked markdown-it highlight.js prismjs handlebars mustache ejs pug nodemailer sharp jimp stripe openai langchain async bluebird iconv-lite qs path-to-regexp micromatch minimatch acorn terser tslib core-js regenerator-runtime".split(" "),
  pypi: "requests httpx aiohttp urllib3 certifi idna numpy pandas scipy matplotlib seaborn plotly scikit-learn torch torchvision tensorflow keras transformers datasets tokenizers accelerate huggingface-hub openai anthropic langchain pydantic pydantic-core fastapi starlette uvicorn gunicorn flask django djangorestframework jinja2 markupsafe werkzeug click typer rich tqdm colorama tabulate sqlalchemy alembic psycopg2 psycopg2-binary psycopg pymysql pymongo redis celery kombu boto3 botocore s3transfer awscli google-cloud-storage azure-storage-blob pytest pytest-cov pytest-asyncio pytest-mock coverage tox nox black ruff flake8 pylint isort mypy pre-commit setuptools wheel pip virtualenv poetry build twine packaging attrs cattrs typing-extensions python-dateutil pytz tzdata arrow pendulum pyyaml toml tomli tomlkit orjson ujson simplejson lxml beautifulsoup4 selenium playwright scrapy pillow opencv-python imageio networkx sympy statsmodels xgboost lightgbm nltk spacy gensim cryptography pyjwt bcrypt passlib paramiko fabric invoke psutil docker kubernetes grpcio protobuf marshmallow cachetools filelock platformdirs watchdog loguru structlog sentry-sdk python-dotenv decorator wrapt six more-itertools toolz docutils sphinx mkdocs jupyter ipython notebook ipykernel streamlit gradio dask pyarrow polars duckdb".split(" "),
  crates: "serde serde_json tokio clap rand regex anyhow thiserror log tracing reqwest hyper axum actix-web futures async-trait bytes chrono itertools rayon once_cell lazy_static syn quote proc-macro2 libc uuid url base64 toml tempfile crossbeam parking_lot diesel sqlx".split(" "),
  rubygems: "rails rake rspec sinatra puma sidekiq nokogiri devise pg mysql2 redis bundler rubocop faraday httparty activerecord activesupport capybara".split(" "),
  packagist: [],
};
const POPULAR_SETS = Object.fromEntries(Object.entries(POPULAR).map(([key, list]) => [key, new Set(list)]));

const same = (name) => name.toLowerCase().replace(/[_.]+/g, "-");
const swapped = (a, b) => a.length === b.length && [...a].some((_, index) => a !== b && a.slice(0, index) + (a[index + 1] ?? "") + a[index] + a.slice(index + 2) === b);

// A well-known name that is one letter or one swap away.
export function lookalike(name, ecosystem) {
  const list = POPULAR[ecosystem] ?? [];
  const plain = same(name);
  if (plain.length < 5 || POPULAR_SETS[ecosystem]?.has(plain)) return null;
  return list.find((known) => known.length >= 4 && Math.abs(known.length - plain.length) <= 1 && (editDistance(plain, same(known), 1) <= 1 || swapped(plain, same(known)))) ?? null;
}

const json = (source) => { try { return JSON.parse(source.replace(/^\uFEFF/, "")); } catch { return null; } };
const pythonName = (line) => (/^\s*[A-Za-z0-9][\w.-]*\s*(?:\[[^\]]*\])?\s*@\s/.test(line) ? null : /^\s*([A-Za-z0-9][\w.-]*)\s*(?:\[[^\]]*\]\s*)?(?:[=<>!~;(,]|$)/.exec(line)?.[1] ?? null);
const quoted = (block) => [...block.replace(/#[^\n"']*$/gm, "").matchAll(/["']([^"'\n]+)["']/g)].map((match) => match[1]);

// [header, body] of every table in a TOML file, good enough for lists of dependencies.
function tables(source) {
  const found = [];
  let current = ["", ""];
  for (const line of source.split(/\r?\n/)) { const head = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(?:#.*)?$/.exec(line); if (head) { found.push(current); current = [head[1].replace(/["']/g, ""), ""]; } else current[1] += line + "\n"; }
  return [...found, current];
}
const lists = (body) => [...body.matchAll(/^\s*["']?([\w.-]+)["']?\s*=\s*\[((?:[^\]"'#]|"[^"\n]*"|'[^'\n]*'|#[^\n]*)*)\]/gm)].map((match) => [match[1], quoted(match[2])]);
const entries = (body) => [...body.matchAll(/^\s*["']?([\w.-]+)["']?\s*=\s*(.+)$/gm)].map((match) => [match[1], match[2]]);

function npmName(name, range) {
  const alias = /^npm:(@?[^@]+)/.exec(String(range));
  if (alias) return alias[1];
  return /^(?:file|link|workspace|portal|patch|git\S*|https?|github|catalog):|^[\w-]+\/[\w.-]+(?:#|$)/.test(String(range)) ? null : name;
}

// Read only block mappings at catalog.<package> or catalogs.<group>.<package>.
function pnpmCatalogs(source) {
  const names = [], parents = [];
  let rootIndent;
  for (const line of source.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const indent = line.search(/\S/);
    if (indent < 0 || line[indent] === "#" || /^---(?:\s|$)/.test(line)) continue;
    rootIndent ??= indent;
    while (parents.length && parents.at(-1).indent >= indent) parents.pop();
    if (!parents.length && indent !== rootIndent) continue;
    const field = /^(?:"([^"]+)"|'([^']+)'|([^"':#\s]+))\s*:(?:\s+(.*))?$/.exec(line.slice(indent).trimEnd());
    if (!field) continue;
    const key = field[1] ?? field[2] ?? field[3];
    const raw = field[4] ?? "";
    const scalar = /^(?:"([^"]*)"|'([^']*)')\s*(?:#.*)?$/.exec(raw);
    const value = scalar?.[1] ?? scalar?.[2] ?? raw.split(/(?:^|\s)#/, 1)[0].trim();
    if (!value && !scalar) { parents.push({ indent, key }); continue; }
    const depth = parents[0]?.key === "catalog" ? 1 : parents[0]?.key === "catalogs" ? 2 : 0;
    if (!depth || parents.length !== depth) continue;
    if (!/^(?:@[\w.-]+\/)?[\w.-]+$/.test(key) || (!scalar && /^(?:[\[{&!]|\*\S|[|>][-+]?\d?$)/.test(value))) continue;
    names.push(npmName(key, value));
  }
  return names;
}

const READERS = [
  [/(?:^|\/)pnpm-workspace\.yaml$/, "npm", pnpmCatalogs],
  [/(?:^|\/)package\.json$/, "npm", (source) => { const data = json(source); return data ? ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].flatMap((key) => Object.entries(data[key] ?? {})).map(([name, range]) => npmName(name, range)) : null; }],
  [/(?:^|\/)(?:[^/]*requirements[^/]*\.(?:txt|in)|requirements\/[^/]+\.(?:txt|in)|constraints[^/]*\.txt)$/, "pypi", (source) => source.split(/\r?\n/).filter((line) => !/^\s*(?:#|-|$|\.|https?:|git\+)/.test(line)).map(pythonName)],
  [/(?:^|\/)(?:pyproject\.toml|Pipfile)$/, "pypi", (source) => tables(source).flatMap(([head, body]) => {
    if (head === "project") return lists(body).filter(([key]) => key === "dependencies").flatMap(([, list]) => list.map(pythonName));
    if (/^(?:project\.optional-dependencies|dependency-groups)$/.test(head)) return lists(body).flatMap(([, list]) => list.map(pythonName));
    if (head === "build-system") return lists(body).filter(([key]) => key === "requires").flatMap(([, list]) => list.map(pythonName));
    if (head === "tool.uv") return lists(body).filter(([key]) => key === "dev-dependencies").flatMap(([, list]) => list.map(pythonName));
    if (/^tool\.poetry\.(?:[\w.-]*\.)?(?:dev-)?dependencies$|^(?:dev-)?packages$/.test(head)) return entries(body).filter(([name, value]) => name !== "python" && !/\b(?:path|git|url|file)\s*=/.test(value)).map(([name]) => name);
    return [];
  })],
  [/(?:^|\/)setup\.(?:py|cfg)$/, "pypi", (source) => [...[...source.matchAll(/\b(?:install_requires|tests_require|setup_requires)\s*=\s*\[([\s\S]*?)\]/g)].flatMap((match) => quoted(match[1])), ...[...source.matchAll(/(?:^|\n)install_requires\s*=\s*\n((?:[ \t]+.+\n?)+)/g)].flatMap((match) => match[1].split("\n"))].map(pythonName)],
  [/(?:^|\/)Cargo\.toml$/, "crates", (source) => tables(source).flatMap(([head, body]) => {
    const single = /(?:^|\.)(?:dev-|build-)?dependencies\.([\w-]+)$/.exec(head);
    if (single) return /^\s*(?:path|git)\s*=/m.test(body) ? [] : [/^\s*package\s*=\s*["']([^"']+)/m.exec(body)?.[1] ?? single[1]];
    return /(?:^|\.)(?:dev-|build-)?dependencies$/.test(head) ? entries(body).filter(([name, value]) => !/\b(?:path|git)\s*=|\bworkspace\s*=\s*true/.test(value) && !name.endsWith(".workspace")).map(([name, value]) => /\bpackage\s*=\s*["']([^"']+)/.exec(value)?.[1] ?? name) : [];
  })],
  [/(?:^|\/)Gemfile$/, "rubygems", (source) => [...source.matchAll(/^\s*gem\s+["']([^"']+)["'](?!.*\b(?:path|git|github)\b)/gm)].map((match) => match[1])],
  [/(?:^|\/)composer\.json$/, "packagist", (source) => { const data = json(source); return data ? ["require", "require-dev"].flatMap((key) => Object.keys(data[key] ?? {})).filter((name) => name.includes("/")) : null; }],
];

export const ecosystemOf = (path) => READERS.find(([pattern]) => pattern.test(path))?.[1] ?? null;
export function declaredIn(path, source) {
  const reader = READERS.find(([pattern]) => pattern.test(path));
  if (!reader) return null;
  const names = reader[2](source);
  return names === null ? null : [...new Set(names.filter(Boolean))];
}

// before and after are the text of the file, or null when it did not exist.
export function addedPackages(path, before, after) {
  if (after === null) return [];
  const now = declaredIn(path, after);
  if (!now) return [];
  const old = new Set((before === null ? [] : declaredIn(path, before) ?? []).map(same));
  return now.filter((name) => !old.has(same(name))).map((name) => ({ name, ecosystem: ecosystemOf(path), path }));
}

const text = (path) => { try { return readFileSync(path, "utf8"); } catch { return null; } };
function upwards(folder, root, visit) { for (let at = folder; ; at = dirname(at)) { const found = visit(at); if (found) return found; if (at === root || at === dirname(at)) return null; } }

// What the project shows about a package without asking anyone: a lock file or an installed copy.
export function seenLocally(entry, root, siteFolders = []) {
  const folder = join(root, dirname(entry.path));
  const word = entry.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (entry.ecosystem === "npm") return upwards(folder, root, (at) => {
    const lock = json(text(join(at, "package-lock.json")) ?? "");
    if (lock?.packages?.[`node_modules/${entry.name}`]?.integrity) return "in package-lock.json";
    if (new RegExp(`(?:^|\\n)\\s*["']?/?${word}@`).test(text(join(at, "pnpm-lock.yaml")) ?? text(join(at, "yarn.lock")) ?? "")) return "in the lock file";
    return existsSync(join(at, "node_modules", entry.name, "package.json")) ? "installed" : null;
  });
  if (entry.ecosystem === "pypi") {
    const name = same(entry.name);
    const loose = name.replace(/-/g, "[-_.]");
    const locked = upwards(folder, root, (at) => (["uv.lock", "poetry.lock", "pdm.lock"].some((file) => new RegExp(`(?:^|\\n)name = "${loose}"`, "i").test(text(join(at, file)) ?? "")) ? "in the lock file" : null));
    if (locked) return locked;
    return siteFolders.some((site) => site.entries.some((item) => new RegExp(`^${loose}-[^-]+\\.(?:dist|egg)-info$`, "i").test(item))) ? "installed" : null;
  }
  if (entry.ecosystem === "crates") return upwards(folder, root, (at) => (new RegExp(`(?:^|\\n)name = "${word}"\\r?\\nversion = "[^"]+"\\r?\\nsource = "registry`).test(text(join(at, "Cargo.lock")) ?? "") ? "in Cargo.lock" : null));
  if (entry.ecosystem === "rubygems") return upwards(folder, root, (at) => (new RegExp(`(?:^|\\n) {4}${word} \\(`).test(text(join(at, "Gemfile.lock")) ?? "") ? "in Gemfile.lock" : null));
  return null;
}

// A name from a private registry is not sent to a public one.
export function privateSource(entry, root, home) {
  const folder = join(root, dirname(entry.path));
  if (entry.ecosystem === "npm") {
    const settings = [text(join(home ?? "", ".npmrc")) ?? ""];
    upwards(folder, root, (at) => { settings.push(text(join(at, ".npmrc")) ?? "", text(join(at, ".yarnrc.yml")) ?? ""); return null; });
    const all = settings.join("\n");
    const scope = entry.name.startsWith("@") ? entry.name.split("/")[0] : null;
    if (scope && new RegExp(`(?:^|\\n)\\s*${scope}:registry\\s*=|npmScopes:[\\s\\S]*\\b${scope.slice(1)}\\b`).test(all)) return true;
    return /(?:^|\n)\s*registry\s*=\s*(?!https?:\/\/registry\.(?:npmjs\.org|yarnpkg\.com))\S|npmRegistryServer:\s*["']?(?!https?:\/\/registry\.(?:npmjs\.org|yarnpkg\.com))\S/.test(all);
  }
  if (entry.ecosystem === "pypi") return [join(root, entry.path), join(folder, "pyproject.toml"), join(root, "pyproject.toml"), join(root, "pip.conf"), join(home ?? "", ".pip/pip.conf"), join(home ?? "", ".config/pip/pip.conf")].some((path) => /^\s*--?(?:extra-)?index-url|^\s*-i\s|^\s*(?:extra-)?index-url\s*=|\[\[tool\.(?:uv\.index|poetry\.source|pdm\.source)\]\]/m.test(text(path) ?? ""));
  return false;
}

const REGISTRY = {
  npm: { url: (name) => `https://registry.npmjs.org/${name.replace("/", "%2F")}`, headers: {}, read: (data) => ({ first: data.time?.created, count: Object.keys(data.versions ?? {}).length }) },
  pypi: { url: (name) => `https://pypi.org/simple/${same(name)}/`, headers: { accept: "application/vnd.pypi.simple.v1+json" }, read: (data) => ({ first: (data.files ?? []).map((file) => file["upload-time"]).filter(Boolean).sort()[0], count: (data.versions ?? []).length }) },
  crates: { url: (name) => `https://crates.io/api/v1/crates/${name}`, headers: {}, read: (data) => ({ first: data.crate?.created_at, count: data.crate?.num_versions ?? data.versions?.length }) },
  rubygems: { url: (name) => `https://rubygems.org/api/v1/versions/${name}.json`, headers: {}, read: (data) => ({ first: data.map((entry) => entry.created_at).sort()[0], count: data.length }) },
  packagist: { url: (name) => `https://repo.packagist.org/p2/${name.toLowerCase()}.json`, headers: {}, read: (data) => ({ first: undefined, count: Object.values(data.packages ?? {})[0]?.length }) },
};
const DAY = 86_400_000;

// Asks the public registry. Only the name of the package leaves this computer.
export async function lookUp(entry, { fetcher = fetch, now = Date.now(), timeout = 6000 } = {}) {
  const registry = REGISTRY[entry.ecosystem];
  if (!registry || !/^(?:@[\w.-]+\/)?[\w.-]+(?:\/[\w.-]+)?$/.test(entry.name)) return {};
  let response;
  try { response = await fetcher(registry.url(entry.name), { headers: { "user-agent": "halluciforge", ...registry.headers }, signal: AbortSignal.timeout(timeout), redirect: "follow" }); } catch { return { note: "The registry could not be reached." }; }
  if (response.status === 404) return entry.name.startsWith("@") ? { note: "Not public. It does not exist, or it is a private package." } : { exists: false };
  if (!response.ok) return { note: `The registry answered with ${response.status}.` };
  let facts = {};
  try { facts = registry.read(await response.json()); } catch { /* exists, but the answer could not be read */ }
  if (facts.count === 0) return { exists: false, note: "The name is registered, but there is nothing to install." };
  const age = facts.first ? (now - Date.parse(facts.first)) / DAY : null;
  const like = lookalike(entry.name, entry.ecosystem);
  const thin = (age !== null && age < 365) || (facts.count ?? 99) <= 3;
  if (like && thin) return { exists: true, suspicious: `one letter away from the well-known ${like}, with ${facts.count} version${facts.count === 1 ? "" : "s"}${age === null ? "" : `, first published ${facts.first.slice(0, 10)}`}.` };
  if (age !== null && age < 30) return { exists: true, suspicious: `first published ${Math.max(0, Math.floor(age))} days ago. Names that models invent are registered by attackers.` };
  return { exists: true };
}

export async function lookUpAll(list, options = {}) {
  const found = new Array(list.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(8, list.length) }, async () => { while (next < list.length) { const at = next; next += 1; found[at] = await lookUp(list[at], options); } }));
  return found;
}

export const isManifest = (path) => ecosystemOf(path) !== null && !/(?:^|\/)node_modules\//.test(path) && basename(path) !== "";
