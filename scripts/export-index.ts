// node scripts/export-index.ts <dest>  — writes the raw staged blobs of this repository's index.

import { exportIndex } from "./lib/index-export.ts";
import { repoRoot } from "./lib/paths.ts";

const dest = process.argv[2];
if (!dest) {
  console.error("usage: export-index.ts <dest-dir>");
  process.exit(64);
}
const n = exportIndex(repoRoot(), dest);
console.log(`export-index: ${n} raw staged blobs written`);
