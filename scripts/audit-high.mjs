// Fails if any dependency, runtime or build-time, has a high or critical
// advisory, except the tar advisories listed below. CI and the release
// workflow run it instead of `npm audit --audit-level=high`:
//   node scripts/audit-high.mjs
//   node scripts/audit-high.mjs --report=<file>   checks a saved `npm audit --json`
//
// Why tar is allowed for now: every tar 7.x is in these advisories' range and
// the fix is tar 8, but tar 8 no longer accepts extract() as a stream, which
// is how node-gyp unpacks Node's headers. npm runs the project's node-gyp
// (from @electron/rebuild) for better-sqlite3's install step, so with tar 8 a
// fresh `npm ci` fails. No node-gyp (13.1.0) or app-builder-lib (26.18.0)
// release uses tar 8 yet. tar runs only at build time, on archives the build
// downloads itself (Node's headers, Electron and its tools); none of it ships
// in the app. Remove these entries once node-gyp and app-builder-lib move to
// tar 8; the script says when an entry is no longer reported.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const ALLOWED = new Map([
  ["tar", new Set([
    "GHSA-25mm-r35j-6hgm", "GHSA-mhqm-9wj8-w7r4", "GHSA-jmj2-9c5q-vw73", "GHSA-hqgx-p3r3-2cfg",
    "GHSA-gvrf-jx37-rjv5", "GHSA-6wwr-g865-f46r", "GHSA-4pf9-5fpx-xmr6", "GHSA-3wwj-8j6r-q339",
    "GHSA-98v3-7xjr-fg83", "GHSA-wpwg-r92p-fjjh", "GHSA-rgjp-p5j7-w36x", "GHSA-qv2w-fc3h-pm27",
    "GHSA-mpg7-vg3p-wc3m", "GHSA-ffhw-4r4q-5cwv", "GHSA-7c32-79xj-j3jp",
    "GHSA-72fp-85cc-g945", "GHSA-ph3c-p786-j4rp", "GHSA-xm6h-2993-3ch9", "GHSA-9hmx-4f52-v64x"
  ])]
]);
const BLOCKING = new Set(["high", "critical"]);

const saved = process.argv.find((argument) => argument.startsWith("--report="))?.slice("--report=".length);
let output;
if (saved === undefined) {
  // npm audit exits non-zero whenever it finds anything, so read its JSON either way.
  const audit = spawnSync("npm audit --json", { shell: true, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  output = audit.stdout;
} else {
  output = readFileSync(saved, "utf8");
}

let report;
try {
  report = JSON.parse(output);
} catch {
  console.error("npm audit did not return JSON:\n" + output);
  process.exit(2);
}
if (report.error !== undefined) {
  console.error(`npm audit failed: ${report.error.summary ?? JSON.stringify(report.error)}`);
  process.exit(2);
}

// Each advisory, once: a package's `via` lists its own advisories as objects
// and the packages it is vulnerable through as names.
const advisories = new Map();
for (const vulnerability of Object.values(report.vulnerabilities ?? {})) {
  for (const via of vulnerability.via) {
    if (typeof via === "object") advisories.set(`${via.name} ${via.url}`, via);
  }
}

const blocking = [];
const allowed = new Set();
for (const advisory of advisories.values()) {
  if (!BLOCKING.has(advisory.severity)) continue;
  const id = advisory.url.split("/").pop();
  if (ALLOWED.get(advisory.name)?.has(id)) allowed.add(`${advisory.name} ${id}`);
  else blocking.push(advisory);
}

for (const [name, ids] of ALLOWED) {
  for (const id of ids) {
    if (!allowed.has(`${name} ${id}`)) console.log(`Note: ${name} ${id} is no longer reported; remove it from scripts/audit-high.mjs.`);
  }
}
if (allowed.size > 0) console.log(`Allowed for now (see scripts/audit-high.mjs): ${allowed.size} listed ${allowed.size === 1 ? "advisory" : "advisories"}.`);

if (blocking.length > 0) {
  console.error(`${blocking.length} high or critical ${blocking.length === 1 ? "advisory" : "advisories"}:`);
  for (const advisory of blocking) {
    console.error(`  ${advisory.severity}  ${advisory.name} ${advisory.range}  ${advisory.title}  ${advisory.url}`);
  }
  process.exit(1);
}
console.log("No high or critical advisories outside the list.");
