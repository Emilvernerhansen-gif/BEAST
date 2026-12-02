// BEAST DOCTOR: real diagnosis of the environment this repository runs in.
//   node scripts/doctor.ts [--json] [--offline]
// Exit 0 = no failures (warnings allowed), 1 = at least one failing check.
import { runDoctor } from "./lib/doctor.ts";
import { repoRoot } from "./lib/paths.ts";

const results = await runDoctor({ root: repoRoot(), offline: process.argv.includes("--offline") });
if (process.argv.includes("--json")) {
  console.log(JSON.stringify(results, null, 2));
} else {
  const mark = { ok: "OK  ", warn: "WARN", fail: "FAIL" } as const;
  console.log("BEAST DOCTOR\n");
  for (const r of results) {
    console.log(`${mark[r.level]}  ${r.id.padEnd(18)} ${r.message}`);
    if (r.fix && r.level !== "ok") console.log(`      ${"".padEnd(18)} fix: ${r.fix}`);
  }
  const fails = results.filter((r) => r.level === "fail").length;
  const warns = results.filter((r) => r.level === "warn").length;
  console.log(`\n${fails} failing, ${warns} warning(s), ${results.length - fails - warns} ok`);
}
process.exit(results.some((r) => r.level === "fail") ? 1 : 0);
