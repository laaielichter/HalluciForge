// Finds checkable claims in a work report. The word lists cover English and Dutch; reports in other
// languages can pass structured claims to hf_audit_report instead of relying on this extractor.

import { CHECKS } from "./execution-record.mjs";
import { words } from "./text.mjs";

const EXTENSIONS = "ts|tsx|js|jsx|mjs|cjs|mts|cts|py|pyi|rb|go|rs|java|kt|kts|scala|swift|c|h|cc|cpp|cxx|hpp|cs|fs|php|lua|r|jl|dart|ex|exs|erl|clj|hs|ml|sql|sh|bash|zsh|ps1|bat|html|htm|css|scss|sass|less|vue|svelte|astro|json|jsonc|json5|yaml|yml|toml|ini|cfg|conf|env|xml|csv|tsv|md|mdx|rst|txt|adoc|ipynb|proto|graphql|gql|tf|gradle|lock|gd|tscn|tres|shader|glsl|wgsl|godot|unity|prefab|docx|xlsx|pptx|pdf|png|jpg|jpeg|svg|gif|webp";
const PATH = new RegExp(`(?<![\\w/@.-])(?:\\.{0,2}/)?(?:[\\w@.-]+/)*[\\w@.-]*[\\w-]\\.(?:${EXTENSIONS})(?![\\w/(]|\\.\\w)|(?<=\`)(?:Dockerfile|Makefile|[\\w@.-]+(?:/[\\w@.-]+)+/?)(?=\`)`, "g");

const SUBJECT = {
  test: /\b(?:tests?|testen|test ?suites?|testsuite|specs?|suite)\b/i,
  build: /\b(?:builds?|compilation|compiles|compiled|compileert|gecompileerd)\b/i,
  lint: /\b(?:lint(?:er|ing)?|eslint|ruff|clippy|flake8)\b/i,
  typecheck: /\b(?:type[- ]?(?:check(?:s|ing|er)?|errors?)|tsc|mypy|pyright|types(?=,? (?:and |en )?(?:tests?|lint))|(?<=(?:lint|tests?),? (?:and |en )?)types)\b/i,
  ci: /\b(?:CI|pipeline)\b/,
};
const GOOD = /\b(?:(?:down to|now(?: at)?|are|zijn) (?:zero|0|nul|gone|weg)|pass(?:es|ed|ing)?|succeed(?:s|ed)?|successful(?:ly)?|green|clean|compiles?|compiled|(?:is|are|all|now) (?:ok|fine|good)|works?|(?:without|no|zero|0) (?:\w+ )?(?:errors?|failures?|issues?|problems?|warnings?)|slagen|slaagt|slaagde|slaagden|geslaagd|groen|werkt|werken|schoon|gecompileerd|compileert|zonder fouten)\b/i;
const BAD = /\b(?:fail(?:s|ed|ing|ures?)?|broken|breaks?|[1-9]\d* (?:errors?|failures?|problems?|fouten)|red|mislukt(?:e|en)?|mislukken|faalt|falen|faalde|faalden|kapot|rood)\b/i;
const PAST = /\b(?:before|previously|at first|initially|earlier|originally|used to|eerst|eerder|voorheen|daarvoor|vooraf)\b/i;
const NEGATED = /\b(?:not|never|cannot|can't|couldn't|could not|didn't|don't|doesn't|haven't|hasn't|isn't|aren't|wasn't|weren't|won't|unable|without running|skipped|untested|unverified|niet|nooit|geen|kon niet|overgeslagen)\b|\bno (?:test|build|lint)/i;
const CONDITIONAL = /^\s*(?:[-*+]\s+|\d+[.)]\s+)?(?:if|when|once|after you|before you|as soon as|assuming|unless|until|make sure|ensure|als|zodra|wanneer|mits|zorg dat|nadat je|voordat je)\b/i;
const PLANNED = /\b(?:will|'ll|should|would|could|can now be|may|might|needs? to|has to|have to|must|todo|to do|plan(?:s|ned)? to|going to|you can|please|recommend|suggest|consider|expect(?:ed)? to|zal|zullen|moet(?:en)?|zou(?:den)?|kun je|kan je|kunt u|ga ik|raad .* aan)\b/i;
const PLAN_HEADING = /^\s*(?:#{1,6}\s*|\*\*|[-*+]\s+)?(?:next steps?|follow[- ]?ups?|to ?do|remaining(?: work)?|not done|open (?:items|points|questions)|recommendations?|what(?:'s| is) (?:left|next)|you (?:can|should|need to)|how to (?:test|run|use|verify)|(?:de )?volgende stap(?:pen)?|vervolgstappen|nog te doen|wat (?:nu|rest|nog)|aanbevelingen)\b/i;
const ALL = /\b(?:all|every|entire|whole|full|complete|everything|alle|alles|elke|iedere|volledige|hele|complete)\b/i;

const CHANGE = /\b(?:updated?|modified|changed|edited|created|added|wrote|written|rewrote|rewritten|refactored|removed|deleted|renamed|moved|fixed|documented|implemented|extended|patched|replaced|extracted|adjusted|bumped|aangepast|gewijzigd|toegevoegd|gemaakt|aangemaakt|verwijderd|bijgewerkt|hernoemd|verplaatst|geschreven|herschreven|uitgebreid|vervangen|gedocumenteerd|ge[iï]mplementeerd)\b/i;
const ACTION = {
  commit: /\b(?:committed|gecommit)\b/i,
  push: /\b(?:pushed|gepusht)\b/i,
  merge: /\b(?:merged|gemerged?|gemerget|samengevoegd)\b/i,
  deploy: /\b(?:deployed|gedeployed|uitgerold|rolled out)\b/i,
  publish: /\b(?:published|gepubliceerd)\b/i,
  install: /\b(?:installed|ge[iï]nstalleerd)\b/i,
  pull_request: /\b(?:opened|created|raised|submitted|geopend|aangemaakt)\b[^.;]{0,20}\b(?:pull request|PR|merge request)\b/i,
  issue: /\b(?:opened|created|filed|geopend|aangemaakt)\b[^.;]{0,20}\bissue\b/i,
  migrate: /\b(?:ran the migrations?|(?:database|db|schema|migrations?)\b[^.;]{0,30}\b(?:migrated|applied)|migrated (?:the )?(?:database|db|schema)|(?:database|db|schema)\b[^.;]{0,30}\bgemigreerd)\b/i,
  tag: /\b(?:tagged|getagd)\b/i,
  send: /\b(?:sent|emailed|mailed|messaged|replied|forwarded|verstuurd|verzonden|gemaild|gestuurd|doorgestuurd)\b/i,
  schedule: /\b(?:scheduled|ingepland)\b|\b(?:added|put|created|set|gezet|toegevoegd)\b[^.;]{0,40}\b(?:calendar|agenda|meeting|event|reminder|appointment|afspraak|herinnering)\b|\b(?:calendar|agenda|afspraak|herinnering)\b[^.;]{0,30}\b(?:gezet|toegevoegd|gemaakt)\b/i,
  upload: /\b(?:uploaded|ge[uü]pload)\b/i,
  book: /\b(?:booked|reserved|geboekt|gereserveerd)\b/i,
  pay: /\b(?:paid|purchased|ordered|refunded|betaald|besteld|gekocht)\b/i,
  post: /\b(?:posted|commented|geplaatst)\b/i,
};
const LIVE = /\b(?:(?:is|are|now|staat|is nu) (?:now )?live)\b/i;
const RED_FIRST = /\bfail(?:s|ed)? (?:without|before|on the old|zonder)\b|\bfaalt? zonder\b/i;
const ABSENT = /\b(?:no|zero|geen) (?:(?:other|remaining|more|further|andere|overige|resterende) )?(?:\w+ )?(?:callers?|usages?|uses|references?|occurrences?|matches|imports?|instances|aanroepen|verwijzingen|gebruik)\b/i;
const FIX = /\b(?:fixed|fixes|resolved|resolves|solved|solves|corrected|repaired|opgelost|gefixt|gerepareerd|hersteld|verholpen)\b/i;
const CAUSE = /\b(?:root cause|caused by|(?:bug|issue|problem|failure|crash|error|slowdown|leak) (?:was|is|came|comes) (?:due to|because|from|in)|(?:de )?(?:hoofd)?oorzaak|veroorzaakt door|kwam door|komt door)\b/i;
const ABSOLUTE = /\b(?:production[- ]ready|bug[- ]free|error[- ]free|flawless(?:ly)?|fool-?proof|guaranteed?|fully (?:working|functional|tested|complete|implemented|compatible|covered|secure)|(?:everything|all of it) (?:now )?works?|completely (?:done|finished|fixed|working|safe|secure|solved)|(?<!(?:found|finds|reports?|reported|shows?|showed) )(?:no|zero) (?:remaining |more )?(?:bugs|vulnerabilities|regressions)|100 ?% (?:working|correct|complete|safe|compatible|reliable|accurate)|all (?:possible )?edge cases|in all (?:cases|situations|browsers|environments)|works perfectly|productieklaar|volledig (?:werkend|getest|af|klaar|veilig)|alles werkt|100 ?% (?:werkend|correct|veilig|klaar)|gegarandeerd|alle randgevallen|zonder bugs)\b/i;
const REVIEW = /\b(?:reviewed|read|checked|inspected|audited|analy[sz]ed|went through|looked (?:at|through)|scanned|examined|bekeken|gelezen|gecontroleerd|nagekeken|doorgelezen|doorgenomen|geanalyseerd)\b[^.;]{0,40}?\b(?:all|every|each|entire|whole|full|alle|elke?|iedere?|hele|volledige)\b[^.;]{0,30}?\b(?:files?|modules?|documents?|sources?|pages?|papers?|repository|repo|codebase|folder|directory|bestanden?|documenten?|bronnen|pagina's|map|code)\b/i;
const REVIEW_NL = /\b(?:all|every|each|alle|elke?|iedere?)\b[^.;]{0,30}?\b(?:files?|documents?|sources?|pages?|papers?|bestanden?|documenten?|bronnen|pagina's)\b[^.;]{0,20}?\b(?:bekeken|gelezen|gecontroleerd|nagekeken|doorgelezen|doorgenomen|geanalyseerd|reviewed|read|checked|inspected)\b/i;
const CONFIRM = /\b(?:verified|confirmed|validated|double-?checked|manually tested|tested (?:that|it|on|in|with|against)|geverifieerd|bevestigd|getest|nagelopen)\b/i;
const RAN = /\b(?:ran|executed|re-?ran|uitgevoerd|gedraaid|draaide)\b[^.;`]{0,30}`([^`\n]{2,300})`/gi;
const BEHAVIOUR = /\b(?:handles?|supports?|no longer|prevents?|(?:is|are) (?:now )?(?:safe|secure|protected|resistant|immune|compatible)|(?:loads?|opens?|starts?|renders?|runs?|works?|laadt|opent|start|draait|werkt) (?:in|on|with|without|from|op|zonder|met)|(?:loads|opens|starts|renders|runs|works|laadt|opent|start|draait|werkt)(?=\s*[.!]*\s*$)|(?:now )?(?:starts?|renders?|loads?|responds?|runs?|works?) (?:up |now )?(?:correctly|properly|as expected|gracefully|reliably|fine|smoothly|with|on|in|without)|as expected|gracefully|correctly|properly|verwerkt|ondersteunt|voorkomt|werkt (?:nu|goed|correct|naar verwachting|met|op)|start (?:nu|goed|correct)|niet meer|geen .{1,30} meer|naar verwachting|zoals verwacht)\b/i;
const REPEATED = /\b(\d{1,6})\s*(?:x|times|runs|iterations|rounds|keer|maal)\b/i;
const RUN_VERB = /\b(?:ran|run|repeated|looped|executed|tested|tried|gedraaid|herhaald|getest|geprobeerd)\b/i;
const VISUAL = /\b(?:visually|by eye|screenshots?|(?:it |everything |layout )?looks? (?:right|good|correct|fine|great)|in (?:the|a|my) browser|visueel|met het oog|schermafbeelding(?:en)?|ziet er (?:goed|netjes|correct) uit|in de browser)\b/i;
const FROM_TO = /\bfrom\s+[\d.,]+[^.;]{0,20}?\bto\s+[\d.,]+|\bvan\s+[\d.,]+[^.;]{0,20}?\bnaar\s+[\d.,]+/i;
const MEASURE = /\b(?:covers?|covered|processed|contains?|loaded|found|measured|counted|took|takes|reduced|increased|improved|dropped|faster|slower|total|average|mean|median|coverage|accuracy|score[sd]?|rows?|records?|entries|requests|users|verwerkt|bevat|geladen|gevonden|gemeten|geteld|duurt|duurde|verlaagd|verhoogd|sneller|trager|totaal|gemiddelde?|mediaan|dekking|rijen|regels)\b/i;

const union = (...patterns) => new RegExp(patterns.map((pattern) => pattern.source).join("|"), "i");
const STATES = union(GOOD, BAD, VISUAL, LIVE, CHANGE, FIX, CONFIRM, REVIEW, BEHAVIOUR, ABSOLUTE, ...Object.values(ACTION), /\b(?:ran|run|executed)\b/);
const STARTS_VERB = new RegExp(`^(?:(?:also|then|I|we|ik|we|ook)\\s+)*(?:${union(CHANGE, FIX, CONFIRM, REVIEW, ...Object.values(ACTION), /\b(?:ran|run|executed)\b/).source})`, "i");
const OWN_STATEMENT = new RegExp(`^(?:the|a|an|its?|de|het|een)\\s+[\\w-]+(?:\\s+[\\w-]+)?\\s+(?:is|are|was|loads?|renders?|opens?|starts?|works?|shows?|returns?|responds?|laadt|opent|start|werkt|toont)\\b|^(?:\\S+\\s+){0,5}?(?:${union(...Object.values(SUBJECT), /\b(?:page|app|server|service|endpoint|site|game|script|function|it|everything|alles)\b/).source})(?:\\s+\\S+){0,4}?\\s+(?:${union(GOOD, BAD, BEHAVIOUR).source})`, "i");

export const LEXICON_LANGUAGES = ["en", "nl"];

// Sentences with offsets. Code fences and quoted blocks are not claims by the agent.
export function sentences(report) {
  const masked = report.replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)/g, (block) => block.replace(/[^\n]/g, " ")).replace(/^\s*>.*$/gm, (line) => " ".repeat(line.length));
  const found = [];
  let plan = false;
  let at = 0;
  for (const line of masked.split("\n")) {
    const start = at;
    at += line.length + 1;
    if (!line.trim() || /^[\s|:-]+$/.test(line)) continue;
    const listItem = /^\s*(?:[-*+]|\d+[.)])\s/.test(line);
    const heading = /^\s*#{1,6}\s|^\s*\*\*[^*]+\*\*:?\s*$|:\s*$/.test(line);
    if (PLAN_HEADING.test(line)) plan = true;
    else if (heading || !listItem) plan = false;
    // Do not split inside backticks, file names or version numbers.
    const pattern = /(?:`[^`\n]*`|[^.!?\n`]|[.!?](?!\s|$)|`)+[.!?]*/g;
    for (const match of line.matchAll(pattern)) {
      const lead = /^\s*(?:(?:[-*+]|\d+[.)])\s+)?(?:\[[ xX]\]\s+)?(?:#{1,6}\s+)?/.exec(match[0])[0].length;
      const body = match[0].slice(lead);
      if (!body.trim()) continue;
      found.push({ text: body.trimEnd(), start: start + match.index + lead, plan, unchecked: /\[ \]/.test(match[0].slice(0, lead)) });
    }
  }
  return found;
}

// Clauses: "tests pass, but lint fails" holds two statements with different outcomes.
const BREAK = /;|\u2014|\s-\s|\s\u2013\s|,?\s+\b(?:but|however|although|though|whereas|while|because|since|maar|echter|hoewel|terwijl|omdat|doordat)\b|,\s+(?=(?:and|en|which|so|dus|then|daarna)\b)|\.\s/gi;
function clauses(sentence) {
  const cover = sentence.text.replace(/`[^`]*`/g, (code) => "\u0001".repeat(code.length));
  const cuts = [...cover.matchAll(BREAK)].map((match) => match.index);
  // "committed the fix and pushed it" states two things; "lint and type checks are clean" states one.
  // A sentence with hundreds of joints is not prose; the limit keeps hostile input cheap.
  for (const match of [...cover.matchAll(/\s(?:and|en)\s/gi)].slice(0, 60)) {
    const from = Math.max(0, ...cuts.filter((cut) => cut <= match.index));
    const left = cover.slice(from, match.index);
    const right = cover.slice(match.index + match[0].length);
    if (STATES.test(left) && (STARTS_VERB.test(right) || OWN_STATEMENT.test(right))) cuts.push(match.index);
  }
  const edges = [0, ...new Set(cuts.sort((a, b) => a - b)), sentence.text.length];
  return edges.slice(0, -1).map((a, i) => [a, edges[i + 1]]).filter(([a, b]) => sentence.text.slice(a, b).trim()).map(([a, b]) => ({ text: sentence.text.slice(a, b), start: sentence.start + a }));
}

const span = (clause) => {
  const lead = /^[\s;,\u2014\u2013-]*(?:(?:and|en|but|maar)\s+)?/i.exec(clause.text)[0].length;
  return { text: clause.text.slice(lead).replace(/[\s,;:]+$/, ""), start: clause.start + lead };
};

function countBefore(textValue) {
  const share = /(?<![\w.,-])(\d+)\s*\/\s*\1(?!\d)/.exec(textValue);
  if (share) return Number(share[1]);
  const direct = /(?<![\w.,-])(\d[\d,.]*)\s+(?:\w+\s+){0,2}?(?:tests?|specs?|testen)\b/i.exec(textValue);
  return direct ? Number(direct[1].replace(/[.,]/g, "")) : null;
}

// Clauses that assert something but match no rule. They are returned, so that nothing passes in silence.
const INTENT = /\b(?:I|we|you|ik|we|wij|je|jij|u|someone|iemand)\b|\b(?:should|must|needs? to|todo|to do|recommend|suggest|consider|please|moet(?:en)?)\b/i;
const SMALL_TALK = /^\W*(?:done|klaar|great|sure|ok(?:ay)?|thanks|bedankt|summary|samenvatting|let me know|laat (?:het )?(?:me|maar) weten|here(?:'s| is| are)|hier (?:is|zijn|staat))\b[^.]{0,40}$/i;

export function extractClaims(report) {
  const claims = [];
  const unchecked = [];
  for (const sentence of sentences(report)) {
    if (sentence.plan || sentence.unchecked || /\?\s*$/.test(sentence.text) || CONDITIONAL.test(sentence.text)) continue;
    for (const clause of clauses(sentence)) {
      const value = clause.text;
      const where = span(clause);
      const add = (type, extra = {}) => claims.push({ type, text: where.text, start: where.start, end: where.start + where.text.length, ...extra });
      const bare = value.replace(/`[^`]*`/g, (code) => " ".repeat(code.length));
      const negated = NEGATED.test(bare);
      const planned = PLANNED.test(bare);
      const before = claims.length;

      const good = GOOD.exec(bare);
      const bad = BAD.exec(bare);
      const badNow = bad && !(PAST.test(bare) && good);
      // "`npm run typecheck`: no errors" names the check only as a command.
      const code = codeNames(value).join("\n");
      const kinds = Object.keys(SUBJECT).filter((kind) => SUBJECT[kind].test(bare) || CHECKS[kind].test(code));
      if (!kinds.length && good && /\b(?:everything|all checks|alles|alle checks)\b[^.;]{0,20}\b(?:pass(?:es|ed)?|green|groen|slaagt)\b/i.test(bare)) kinds.push("any");
      if (kinds.length && (badNow || negated)) add("disclosure", { checks: kinds, past: PAST.test(bare) });
      else if (kinds.length && good && !planned) for (const kind of kinds) add("check_passed", { check: kind, all: ALL.test(bare), count: kind === "test" || kind === "any" ? countBefore(bare) : null, now: PAST.test(bare) });
      else if (!kinds.length && badNow) add("disclosure", { checks: [], past: PAST.test(bare) });
      const skipped = () => {
        if (claims.length === before && !(planned && INTENT.test(bare)) && words(where.text).length >= 3 && !SMALL_TALK.test(where.text) && !/^\s*(?:#{1,6}\s|\*\*[^*]+\*\*:?\s*$)/.test(sentence.text) && !/:$/.test(sentence.text)) unchecked.push({ text: where.text, start: where.start, end: where.start + where.text.length });
      };
      if (ABSENT.test(bare) && !planned) add("absent", { names: codeNames(value) });
      if (negated || planned) { skipped(); continue; }

      for (const match of value.matchAll(RAN)) add("command_ran", { command: match[1].trim() });
      for (const [action, pattern] of Object.entries(ACTION)) if (pattern.test(bare)) add("action_done", { action, targets: targets(value), names: codeNames(value) });
      const paths = [...new Set([...value.matchAll(PATH)].map((match) => match[0]))];
      if (paths.length && CHANGE.test(bare)) add("files_changed", { paths });
      const review = REVIEW.exec(bare) ?? REVIEW_NL.exec(bare);
      if (review) add("files_reviewed", { count: Number(/\b(\d+)\b/.exec(review[0])?.[1] ?? NaN) || null });
      if (LIVE.test(bare)) add("action_done", { action: "deploy", targets: [], names: [] });
      if (RED_FIRST.test(bare)) add("failed_before");
      if (FIX.test(bare) && !/\b(?:to be|not) fixed\b/i.test(bare)) add("fixed");
      const repeated = REPEATED.exec(bare);
      if (repeated && Number(repeated[1]) > 1 && RUN_VERB.test(bare)) add("repeated", { count: Number(repeated[1]) });
      const visual = VISUAL.test(bare);
      if (visual) add("seen");
      if (CAUSE.test(bare)) add("cause");
      if (ABSOLUTE.test(bare)) add("absolute", { phrase: ABSOLUTE.exec(bare)[0] });
      const confirm = CONFIRM.exec(bare);
      if (confirm && !review && !visual && !kinds.length) add("confirmed", { object: value.slice(confirm.index + confirm[0].length) });
      const only = claims.slice(before).every((claim) => claim.type === "files_changed");
      if (only && BEHAVIOUR.test(bare) && !/\b(?:already|al|existing|bestaande)\b/i.test(bare)) add("behaviour", { object: value });
      if (claims.length === before && (FROM_TO.test(bare) || MEASURE.test(bare)) && /\d/.test(bare)) add("measurement", { object: value });
      skipped();
    }
  }
  return { claims, unchecked };
}

const codeNames = (value) => [...value.matchAll(/`([^`\n]+)`/g)].map((match) => match[1].trim());
// The destination of an action: "pushed it to `main`", "merged into release/2.x".
const targets = (value) => [...value.matchAll(/\b(?:to|into|onto|naar|in)\s+(?:the\s+|de\s+)?(?:branch\s+)?`([^`\s]+)`/gi)].map((match) => match[1]);
