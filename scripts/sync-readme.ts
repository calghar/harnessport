// Regenerate the support matrix in README.md and the docs support-matrix page from
// Converter.capabilities, or verify both are current.
//   npm run docs:matrix [files...]   rewrite the region in each file
//   npm run docs:check [files...]    exit 1 if any is stale (runs as part of npm run check)
// With no files, the two repository files are used.

import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { syncReadme } from "../src/matrix.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");
const args = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const files = (
  args.length > 0
    ? args
    : [
        path.join(root, "README.md"),
        path.join(root, "docs/src/content/docs/reference/support-matrix.md"),
      ]
).map((file) => path.resolve(file));

let drifted = false;
for (const file of files) {
  const outcome = syncReadme(file, { check });
  if (check && outcome.drifted) {
    console.error(outcome.message);
    drifted = true;
  } else {
    console.log(outcome.drifted ? `Updated ${file}` : `${file} matrix is up to date`);
  }
}
if (drifted) process.exit(1);
