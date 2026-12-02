// Starts the fixture server as a child process and proves that the URL it returns is
// served by THAT process: the address comes from the child's own readiness line and
// the response must carry the child's unique instance header. Bind errors, early exit
// and readiness timeouts all reject.
import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";

export interface FixtureServer {
  url: string;
  instance: string;
  /** Throws if the server process is no longer running. */
  assertAlive: () => void;
  stop: () => Promise<void>;
}

export const READY_RE = /^BEAST fixture served on (http:\/\/[^\s]+) instance (\S+)$/m;

export function startFixtureServer(root: string, port = 0, timeoutMs = 15_000): Promise<FixtureServer> {
  const instance = randomUUID();
  const child: ChildProcess = spawn(process.execPath, [join(root, "web", "server.ts")], {
    cwd: root,
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", BEAST_INSTANCE_ID: instance },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  let exited = false;
  // Last line of defence: whatever path ends this process (process.exit, an uncaught
  // error, SIGINT/SIGTERM), the fixture server goes with it.
  const killOnExit = (): void => {
    if (!exited) child.kill("SIGKILL");
  };
  const onSignal = (sig: NodeJS.Signals): void => {
    killOnExit();
    process.exit(sig === "SIGINT" ? 130 : 143);
  };
  process.on("exit", killOnExit);
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  child.on("exit", () => {
    exited = true;
    process.off("exit", killOnExit);
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  });
  const stop = (): Promise<void> =>
    new Promise((resolve) => {
      if (exited) return resolve();
      child.once("exit", () => resolve());
      child.kill("SIGTERM");
    });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      void stop();
      reject(new Error(`fixture server not ready within ${timeoutMs} ms: ${out.trim()}`));
    }, timeoutMs);
    const onData = (d: Buffer): void => {
      out += d.toString();
      const m = READY_RE.exec(out);
      if (!m?.[1] || m[2] !== instance) return;
      child.stdout?.off("data", onData);
      const url = m[1];
      fetch(url)
        .then((res) => {
          const got = res.headers.get("x-beast-instance");
          if (res.status !== 200 || got !== instance) {
            throw new Error(
              `${url} answered status ${res.status}, instance ${JSON.stringify(got)}; expected ${instance}`,
            );
          }
          clearTimeout(timer);
          resolve({
            url,
            instance,
            assertAlive: () => {
              if (exited) throw new Error("fixture server exited during the check");
            },
            stop,
          });
        })
        .catch((e: Error) => {
          clearTimeout(timer);
          void stop();
          reject(e);
        });
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", (d: Buffer) => {
      out += d.toString();
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`fixture server exited with code ${code} before it was ready: ${out.trim()}`));
    });
  });
}
