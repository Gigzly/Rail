// End-to-end test of Rail's sign-up and core agent flows against the real Supabase backend.
// Usage: node tests/e2e.mjs [baseUrl] [shotsDir]
import { createRequire } from "node:module";
const { chromium, devices } = createRequire(import.meta.url)("playwright");
import fs from "node:fs";

const BASE = process.argv[2] ?? "http://127.0.0.1:4173";
const SHOTS = process.argv[3] ?? "tests/shots";
fs.mkdirSync(SHOTS, { recursive: true });
const email = `rail.test+${Date.now()}@example.com`;
const results = [];
const errors = [];
let n = 0;

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["iPhone 13"] });
const page = await ctx.newPage();
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
page.on("response", (r) => { if (r.status() >= 400) errors.push(`http ${r.status()}: ${r.request().method()} ${r.url().split("?")[0]}`); });

async function step(name, fn) {
  const t = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - t }); }
  catch (e) { results.push({ name, ok: false, ms: Date.now() - t, err: String(e.message ?? e).split("\n")[0] }); }
  await page.screenshot({ path: `${SHOTS}/${String(++n).padStart(2, "0")}_${name.replace(/\W+/g, "_")}.png` }).catch(() => {});
}
async function closeBadge() {
  for (const f of [page, ...page.frames()]) {
    const x = f.locator('#lovable-badge-close, [aria-label*="lose" i][id*="lovable" i], #lovable-badge button');
    if (await x.count().catch(() => 0)) { await x.first().click({ timeout: 2000 }).catch(() => {}); }
  }
  await page.evaluate(() => document.querySelectorAll('#lovable-badge, [id^="lovable-badge"]').forEach((e) => e.remove())).catch(() => {});
}
const tab = (label) => page.locator("nav.tabbar button", { hasText: label }).click();

await step("open app", async () => { await page.goto(BASE); await page.waitForTimeout(1500); await closeBadge(); await page.getByRole("button", { name: "Create account" }).waitFor({ timeout: 15000 }); });
await step("sign up", async () => {
  await page.fill("#name", "Conor");
  await page.fill("#email", email);
  await page.fill("#password", "railtest123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByText("Make your avatar").waitFor({ timeout: 20000 });
});
await step("onboarding avatar", async () => { await page.getByRole("button", { name: "Next", exact: true }).click(); await page.getByText("Tap what you own").waitFor(); });
await step("onboarding wardrobe", async () => { await page.getByRole("button", { name: /Next · \d+ items/ }).click(); await page.getByText("Let Rail run your wardrobe").waitFor(); });
await step("onboarding finish", async () => { await page.getByRole("button", { name: "Start" }).click(); await page.getByText("Needs you", { exact: true }).waitFor({ timeout: 25000 }); });
await step("home shows rain gap + borrow suggestion", async () => {
  await page.getByText(/rain, no jacket/).first().waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: /^Ask Aoife/ }).waitFor();
});
await step("approve borrow from Aoife", async () => {
  await page.getByRole("button", { name: /^Ask Aoife/ }).click();
  await page.getByText(/Aoife said yes/).first().waitFor({ timeout: 40000 });
});
await step("event shows sorted", async () => {
  await page.locator(".day", { hasText: "Dinner in town" }).first().click();
  await page.getByText("✓ Sorted by Rail").waitFor({ timeout: 15000 });
});
await step("approve selling unworn clothes", async () => {
  await page.getByRole("button", { name: "Sell for me" }).first().click();
  await page.getByText(/Listed \d+ items/).first().waitFor({ timeout: 15000 });
});
await step("buyer offer arrives and is accepted", async () => {
  await tab("Buy & Sell");
  const accept = page.getByRole("button", { name: /^Accept €/ }).first();
  await accept.waitFor({ timeout: 90000 });
  await accept.click();
  await page.getByText(/Sold ✓/).first().waitFor({ timeout: 20000 });
});
await step("ask Rail to buy something", async () => {
  await page.getByRole("button", { name: "Buying" }).click();
  await page.fill("#need", "black shoes");
  await page.getByRole("button", { name: "Ask Rail" }).click();
  await page.locator(".full").getByRole("button", { name: /Buy|Ask/ }).first().waitFor({ timeout: 15000 });
  await page.locator(".full .qr button.p").last().click();
  await page.getByText(/Bought ✓|Asked .* ✓/).first().waitFor({ timeout: 20000 });
});
await step("messages list", async () => {
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.locator(".thr").first().waitFor();
  if ((await page.locator(".thr").count()) < 2) throw new Error("expected Rail + friend/buyer threads");
});
await step("message a friend", async () => {
  await page.locator(".thr", { hasText: "Aoife" }).first().click();
  await page.fill("#msg", "Thanks for the jacket!");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByText("Thanks for the jacket!").waitFor();
  await page.getByRole("button", { name: "Back", exact: true }).click();
});
await step("friends wardrobes + borrow request", async () => {
  await tab("Friends");
  await page.getByText("Free to borrow").waitFor();
  await page.locator(".it", { hasText: "Black dress" }).first().click();
  await page.getByRole("button", { name: /Ask .* to borrow it/ }).click();
  await page.getByText(/Asked .* ✓/).first().waitFor({ timeout: 10000 });
});
await step("add clothes via receipt", async () => {
  await tab("Wardrobe");
  await page.getByRole("button", { name: "Add clothes with camera" }).click();
  await page.getByRole("button", { name: "Receipt" }).click();
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.setInputFiles('.cam input[type=file]', { name: "receipt.png", mimeType: "image/png", buffer: png });
  await page.getByText(/Rail found/).waitFor({ timeout: 40000 });
  await page.getByRole("button", { name: /Add \d+ to wardrobe/ }).click();
  await page.getByText(/Added \d+ item/).first().waitFor({ timeout: 15000 });
});
await step("notifications sheet", async () => {
  await tab("Home");
  await page.getByRole("button", { name: "Notifications" }).click();
  await page.getByText("Notifications", { exact: true }).waitFor();
  await page.mouse.click(10, 60);
});
await step("log out and back in", async () => {
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Log out" }).click();
  await page.getByRole("button", { name: "Log in" }).first().click();
  await page.fill("#email", email);
  await page.fill("#password", "railtest123");
  await page.locator("form").getByRole("button", { name: "Log in" }).click();
  await page.getByText("Needs you", { exact: true }).waitFor({ timeout: 20000 });
});

await browser.close();
const fails = results.filter((r) => !r.ok);
console.log(JSON.stringify({ email, passed: results.length - fails.length, failed: fails.length, results, errors: [...new Set(errors)].slice(0, 20) }, null, 2));
process.exit(fails.length ? 1 : 0);
