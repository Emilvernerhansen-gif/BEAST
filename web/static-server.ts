// Minimal static file server for the gate fixture. Dependency-free on purpose.
// Implements the ASVS v5.0.0 controls that apply to static delivery:
// 3.4.1 HSTS, 3.4.3/3.4.6 CSP incl. frame-ancestors, 3.4.4 nosniff, 3.4.5 Referrer-Policy,
// 3.4.8 COOP, 4.1.1 Content-Type with charset, 13.4.3 no directory listing,
// 13.4.4 no TRACE (only GET/HEAD), 16.5.1 generic error messages.
import { readFile, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
};

const MIME: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};

/**
 * Maps a request path to a file inside `root`, or null when the path is
 * malformed or escapes the root. Directory requests map to index.html.
 */
export function resolveRequestPath(root: string, urlPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath.split("?")[0] ?? "/");
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  const rootAbs = resolve(root);
  const target = resolve(rootAbs, `.${normalize(`/${decoded}`)}`);
  if (target !== rootAbs && !target.startsWith(rootAbs + sep)) return null;
  // Never serve dotfiles (e.g. .git, .env): ASVS 13.4.1.
  if (
    target
      .slice(rootAbs.length)
      .split(sep)
      .some((seg) => seg.startsWith("."))
  )
    return null;
  return decoded.endsWith("/") ? join(target, "index.html") : target;
}

function send(
  res: ServerResponse,
  status: number,
  body: string,
  extra: Readonly<Record<string, string>> = {},
  type = "text/plain; charset=utf-8",
): void {
  res.writeHead(status, { ...SECURITY_HEADERS, ...extra, "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
}

export async function handle(
  root: string,
  req: IncomingMessage,
  res: ServerResponse,
  extra: Readonly<Record<string, string>> = {},
): Promise<void> {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    send(res, 405, "Method Not Allowed", extra);
    return;
  }
  const file = resolveRequestPath(root, req.url ?? "/");
  if (!file) {
    send(res, 404, "Not Found", extra);
    return;
  }
  try {
    const info = await stat(file);
    if (!info.isFile()) {
      send(res, 404, "Not Found", extra);
      return;
    }
    const body = await readFile(file);
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      ...extra,
      "Content-Type": MIME[extname(file).toLowerCase()] ?? "application/octet-stream",
      "Content-Length": body.length,
      "Cache-Control": "no-cache",
    });
    res.end(req.method === "HEAD" ? undefined : body);
  } catch {
    send(res, 404, "Not Found", extra);
  }
}

/** `extra` headers are added to every response (used for the instance identity header). */
export function createStaticServer(root: string, extra: Readonly<Record<string, string>> = {}): Server {
  return createServer((req, res) => {
    handle(root, req, res, extra).catch(() => send(res, 500, "Internal Server Error", extra));
  });
}
