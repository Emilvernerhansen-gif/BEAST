// Entry point: serves web/public on $HOST:$PORT (default 127.0.0.1:4173; PORT=0 = a free port).
// On success it prints exactly one readiness line with the bound address and the instance id
// (BEAST_INSTANCE_ID, echoed in the X-Beast-Instance header), so a caller can prove it talks
// to this process. Any bind error exits non-zero.
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { repoRoot } from "../scripts/lib/paths.ts";
import { createStaticServer } from "./static-server.ts";

const port = Number(process.env.PORT ?? 4173);
const host = process.env.HOST ?? "127.0.0.1";
const instance = process.env.BEAST_INSTANCE_ID ?? "";
const server = createStaticServer(join(repoRoot(), "web", "public"), instance ? { "X-Beast-Instance": instance } : {});
server.on("error", (err) => {
  console.error(`BEAST fixture server failed: ${err.message}`);
  process.exit(1);
});
server.listen(port, host, () => {
  const { port: bound } = server.address() as AddressInfo;
  console.log(`BEAST fixture served on http://${host}:${bound}/${instance ? ` instance ${instance}` : ""}`);
});
