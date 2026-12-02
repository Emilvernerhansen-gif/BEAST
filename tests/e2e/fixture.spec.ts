import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test("page has no axe-core WCAG A/AA violations", async ({ page }) => {
  await page.goto("/");
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
});

test("form validates empty input and renders submitted text as text", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("status")).toHaveText("Skriv et navn.");
  await expect(page.getByLabel("Navn")).toHaveAttribute("aria-invalid", "true");

  const payload = "<img src=x onerror=alert(1)>";
  await page.getByLabel("Navn").fill(payload);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("status")).toHaveText(`Modtaget: ${payload}`);
  await expect(page.locator("#result img")).toHaveCount(0);
});

test("keyboard users can reach every control with visible focus", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Spring til indhold" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Navn")).toBeFocused();
  await page.keyboard.press("Tab");
  const button = page.getByRole("button", { name: "Send" });
  await expect(button).toBeFocused();
  const outline = await button.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe("none");
});

test("responses carry ASVS v5.0.0 V3.4 security headers", async ({ request }) => {
  const res = await request.get("/");
  const h = res.headers();
  expect(h["content-type"]).toBe("text/html; charset=utf-8");
  expect(h["strict-transport-security"]).toMatch(/max-age=(\d+)/);
  expect(Number(/max-age=(\d+)/.exec(h["strict-transport-security"] ?? "")?.[1])).toBeGreaterThanOrEqual(31536000);
  const csp = h["content-security-policy"] ?? "";
  for (const directive of ["object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'"]) {
    expect(csp).toContain(directive);
  }
  expect(csp).not.toContain("unsafe-inline");
  expect(csp).not.toContain("unsafe-eval");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["referrer-policy"]).toBe("no-referrer");
  expect(h["cross-origin-opener-policy"]).toBe("same-origin");
});

test("server refuses traversal, dotfiles and unsafe methods", async ({ request }) => {
  expect((await request.get("/..%2f..%2fpackage.json")).status()).toBe(404);
  expect((await request.get("/.git/config")).status()).toBe(404);
  expect((await request.fetch("/", { method: "TRACE" })).status()).toBe(405);
  expect((await request.post("/")).status()).toBe(405);
});

test("page produces no console errors (CSP violations included)", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByLabel("Navn").fill("Test");
  await page.getByRole("button", { name: "Send" }).click();
  expect(errors).toEqual([]);
});
