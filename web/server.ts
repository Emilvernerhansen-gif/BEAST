// Entry point: serves web/public on 127.0.0.1:$PORT (default 4173).
import { join } from "node:path";
import { repoRoot } from "../scripts/lib/paths.ts";
import { createStaticServer } from "./static-server.ts";

const port = Number(process.env.PORT ?? 4173);
const host = process.env.HOST ?? "127.0.0.1";
createStaticServer(join(repoRoot(), "web", "public")).listen(port, host, () => {
  console.log(`BEAST fixture served on http://${host}:${port}`);
});
