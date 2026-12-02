// Verifies (default) or rewrites (--write) the integrity manifest of vendored third-party code.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildManifest, diffManifest, formatManifest, isClean, parseManifest } from "./lib/integrity.ts";
import { repoRoot } from "./lib/paths.ts";

interface Lock {
  impeccable: { paths: string[]; manifest: string };
}

const root = repoRoot();
const lock = JSON.parse(readFileSync(join(root, "third_party/lock.json"), "utf8")) as Lock;
const manifestPath = join(root, lock.impeccable.manifest);
const actual = buildManifest(root, lock.impeccable.paths);

if (process.argv.includes("--write")) {
  writeFileSync(manifestPath, formatManifest(actual));
  console.log(`third-party: wrote ${actual.length} entries to ${lock.impeccable.manifest}`);
} else {
  if (!existsSync(manifestPath)) {
    console.error(`third-party: manifest ${lock.impeccable.manifest} is missing`);
    process.exit(1);
  }
  const diff = diffManifest(parseManifest(readFileSync(manifestPath, "utf8")), actual);
  if (!isClean(diff)) {
    console.error("third-party: vendored files differ from the pinned manifest");
    for (const [k, v] of Object.entries(diff)) for (const p of v) console.error(`  ${k}: ${p}`);
    process.exit(1);
  }
  console.log(`third-party: ${actual.length} vendored files match the pinned manifest`);
}
