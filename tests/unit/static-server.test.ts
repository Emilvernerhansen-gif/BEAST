import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createStaticServer, resolveRequestPath, SECURITY_HEADERS } from "../../web/static-server.ts";

describe("resolveRequestPath", () => {
  const root = "/srv/site";
  it("maps directories to index.html and files inside the root", () => {
    expect(resolveRequestPath(root, "/")).toBe("/srv/site/index.html");
    expect(resolveRequestPath(root, "/a/b.css?v=1")).toBe("/srv/site/a/b.css");
  });
  it("refuses traversal, dotfiles, NUL bytes and malformed encoding", () => {
    expect(resolveRequestPath(root, "/../etc/passwd")).toBe("/srv/site/etc/passwd");
    expect(resolveRequestPath(root, "/..%2f..%2fetc/passwd")).toBe("/srv/site/etc/passwd");
    expect(resolveRequestPath(root, "/.git/config")).toBeNull();
    expect(resolveRequestPath(root, "/a/.env")).toBeNull();
    expect(resolveRequestPath(root, "/a%00b")).toBeNull();
    expect(resolveRequestPath(root, "/%E0%A4%A")).toBeNull();
  });
});

describe("static server", () => {
  let base = "";
  const server = (() => {
    const root = mkdtempSync(join(tmpdir(), "beast-web-"));
    writeFileSync(join(root, "index.html"), "<!doctype html><title>x</title>");
    writeFileSync(join(root, "data.bin"), "x");
    mkdirSync(join(root, "dir"));
    return createStaticServer(root);
  })();
  beforeAll(async () => {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it("serves files with security headers and a charset", async () => {
    const res = await fetch(`${base}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) expect(res.headers.get(k)).toBe(v);
  });
  it("answers HEAD without a body and unknown types as octet-stream", async () => {
    const head = await fetch(`${base}/`, { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    expect((await fetch(`${base}/data.bin`)).headers.get("content-type")).toBe("application/octet-stream");
  });
  it("returns generic 404s without directory listings and with security headers", async () => {
    for (const path of ["/missing", "/dir", "/.git/config", "/%E0%A4%A"]) {
      const res = await fetch(`${base}${path}`);
      expect(res.status, path).toBe(404);
      expect(await res.text()).toBe("Not Found");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    }
  });
  it("rejects unsafe methods with 405 and an Allow header", async () => {
    const res = await fetch(`${base}/`, { method: "POST" });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD");
  });
});
