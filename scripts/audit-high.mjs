// Fails if any dependency, runtime or build-time, has a high or critical
// advisory, with one exception: tar, while it is build-time only. CI and the
// release workflow run it instead of `npm audit --audit-level=high`:
//   node scripts/audit-high.mjs
//   node scripts/audit-high.mjs --report=<file> --lockfile=<file>
//     checks a saved `npm audit --json` against a lockfile (default: the repo's)
//   AUDIT_TODAY=YYYY-MM-DD node scripts/audit-high.mjs
//     runs as if on that date, to test the review date
//
// Why tar is allowed for now: tar gets new advisories every few days, every
// tar 7.x is in their range, and the fix is tar 8. But tar 8 no longer accepts
// extract() as a stream, which is how node-gyp unpacks Node's headers. npm
// runs the project's node-gyp (from @electron/rebuild) for better-sqlite3's
// install step, so with tar 8 a fresh `npm ci` fails. No node-gyp (13.1.0) or
// app-builder-lib (26.18.0) release uses tar 8 yet. tar runs only at build
// time, on archives the build downloads itself (Node's headers, Electron and
// its tools), and none of it ships in the app.
//
// So a high or critical advisory on tar is allowed, with two guards:
// - only while every copy of tar in package-lock.json is dev-only, so none of
//   it can ship in the app;
// - only until TAR_REVIEW_BY. After that date the audit fails until someone
//   checks whether node-gyp and app-builder-lib accept tar 8 (then update tar
//   and remove this allowance) or sets a new date on purpose.
// Every other high or critical advisory fails, and an npm audit error exits 2.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// The last day the tar allowance holds. Moving it is a decision: check
// node-gyp and app-builder-lib first (see above).
const TAR_REVIEW_BY = "2027-01-31";
const BUILD_TIME_ONLY = "tar";
const BLOCKING = new Set(["high", "critical"]);
const DAY_MS = 24 * 60 * 60 * 1000;

function option(name) {
  return process.argv.find((argument) => argument.startsWith(`--${name}=`))?.slice(name.length + 3);
}

function stop(message) {
  console.error(message);
  process.exit(2);
}

const today = process.env.AUDIT_TODAY ?? new Date().toISOString().slice(0, 10);
if (!/^\d{4}-\d{2}-\d{2}$/u.test(today) || Number.isNaN(Date.parse(today))) {
  stop(`AUDIT_TODAY must be a date such as 2026-12-31, not "${today}".`);
}

const savedReport = option("report");
let output;
if (savedReport === undefined) {
  // npm audit exits non-zero whenever it finds anything, so read its JSON either way.
  output = spawnSync("npm audit --json", { shell: true, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).stdout;
} else {
  output = readFileSync(savedReport, "utf8");
}

let report;
try {
  report = JSON.parse(output);
} catch {
  stop("npm audit did not return JSON:\n" + output);
}
if (report.error !== undefined) {
  stop(`npm audit failed: ${report.error.summary ?? JSON.stringify(report.error)}`);
}

// Each advisory, once: a package's `via` lists its own advisories as objects
// and the packages it is vulnerable through as names.
const advisories = new Map();
for (const vulnerability of Object.values(report.vulnerabilities ?? {})) {
  for (const via of vulnerability.via) {
    if (typeof via === "object") advisories.set(`${via.name} ${via.url}`, via);
  }
}
const serious = [...advisories.values()].filter((advisory) => BLOCKING.has(advisory.severity));
const tarAdvisories = serious.filter((advisory) => advisory.name === BUILD_TIME_ONLY);
const blocking = serious.filter((advisory) => advisory.name !== BUILD_TIME_ONLY);

const describe = (advisory) => `${advisory.severity}  ${advisory.name} ${advisory.range}  ${advisory.url.split("/").pop()}  ${advisory.title}`;
let failed = false;

const daysLeft = Math.round((Date.parse(TAR_REVIEW_BY) - Date.parse(today)) / DAY_MS);
if (daysLeft < 0) {
  failed = true;
  console.error(
    `The build-time allowance for ${BUILD_TIME_ONLY} ended on ${TAR_REVIEW_BY} (today is ${today}).\n` +
    `Check whether node-gyp and app-builder-lib now accept tar 8. If they do, update tar and remove the allowance\n` +
    `from scripts/audit-high.mjs. If they do not, set TAR_REVIEW_BY to a new date on purpose.`
  );
  blocking.push(...tarAdvisories);
} else if (tarAdvisories.length > 0) {
  const lockfilePath = option("lockfile") ?? join(dirname(fileURLToPath(import.meta.url)), "..", "package-lock.json");
  let packages;
  try {
    packages = JSON.parse(readFileSync(lockfilePath, "utf8")).packages;
  } catch (error) {
    stop(`Could not read ${lockfilePath}: ${error.message}`);
  }
  const copies = Object.entries(packages ?? {}).filter(([path]) => new RegExp(`(^|/)node_modules/${BUILD_TIME_ONLY}$`, "u").test(path));
  const shipped = copies.filter(([, entry]) => entry.dev !== true).map(([path]) => path);
  if (copies.length === 0 || shipped.length > 0) {
    failed = true;
    console.error(
      `${BUILD_TIME_ONLY} now ships in the app (${shipped.join(", ") || "no copy found in package-lock.json"} is not dev-only),\n` +
      `so its advisories can no longer be allowed.`
    );
    blocking.push(...tarAdvisories);
  } else {
    console.log(`Allowed while ${BUILD_TIME_ONLY} is build-time only (every copy in package-lock.json is dev-only), until ${TAR_REVIEW_BY}, ${daysLeft} ${daysLeft === 1 ? "day" : "days"} from now:`);
    for (const advisory of tarAdvisories) console.log(`  ${describe(advisory)}`);
  }
} else {
  console.log(`No high or critical ${BUILD_TIME_ONLY} advisories. If tar is on 8 now, remove its allowance from scripts/audit-high.mjs (review date ${TAR_REVIEW_BY}, ${daysLeft} days from now).`);
}

if (blocking.length > 0) {
  failed = true;
  console.error(`${blocking.length} high or critical ${blocking.length === 1 ? "advisory" : "advisories"}:`);
  for (const advisory of blocking) console.error(`  ${describe(advisory)}  ${advisory.url}`);
}
if (failed) process.exit(1);
console.log("No other high or critical advisories.");
