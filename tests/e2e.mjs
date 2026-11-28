// End-to-end test of Rail's chat-first app against the real Supabase backend.
// Usage: NODE_PATH=$(npm root -g) node tests/e2e.mjs [baseUrl] [shotsDir]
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
  await page.evaluate(() => document.querySelectorAll('#lovable-badge, [id^="lovable-badge"]').forEach((e) => e.remove())).catch(() => {});
}
const chatBtn = (re) => page.locator(".chat .qr button:not([disabled])", { hasText: re }).last();
const menuTo = async (label) => {
  if (await page.getByRole("button", { name: "Menu" }).isVisible().catch(() => false)) await page.getByRole("button", { name: "Menu" }).click();
  await page.locator("nav.tabbar button", { hasText: label }).click();
};

await step("open app", async () => { await page.goto(BASE); await page.waitForTimeout(1200); await closeBadge(); await page.getByRole("button", { name: "Create account" }).waitFor({ timeout: 15000 }); });
await step("sign up", async () => {
  await page.fill("#name", "Conor");
  await page.fill("#email", email);
  await page.fill("#password", "railtest123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByText("Make your avatar").waitFor({ timeout: 20000 });
});
await step("onboarding", async () => {
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: /Next · \d+ items/ }).click();
  await page.getByRole("button", { name: "Start" }).click();
  await page.locator("#msg").waitFor({ timeout: 25000 });
});
await step("chat home: avatar, outfit, no footer", async () => {
  await page.locator(".av").first().waitFor();
  if (await page.locator("nav.tabbar").count()) throw new Error("footer should be hidden on chat home");
  await page.getByRole("button", { name: "Menu" }).waitFor();
});
await step("Rail texts first: rain + borrow offer", async () => { await chatBtn(/Yes, ask Aoife/).waitFor({ timeout: 15000 }); });
await step("one tap: ask Aoife", async () => {
  await chatBtn(/Yes, ask Aoife/).click();
  await page.locator(".chat").getByText(/Aoife said yes/).first().waitFor({ timeout: 40000 });
});
await step("one tap: sell unworn clothes", async () => {
  await chatBtn(/Sell for me/).click();
  await page.locator(".chat").getByText(/Listed \d+ items/).first().waitFor({ timeout: 15000 });
});
await step("buyer offer arrives in chat, accept", async () => {
  const b = chatBtn(/^✓ Accept €/);
  await b.waitFor({ timeout: 90000 });
  await b.click();
  await page.locator(".chat").getByText(/^Sold ✓/).first().waitFor({ timeout: 20000 });
});
await step("type a need to Rail", async () => {
  await page.fill("#msg", "I need black shoes");
  await page.getByRole("button", { name: "Send" }).click();
  await chatBtn(/Ask|Buy/).waitFor({ timeout: 15000 });
  await chatBtn(/Ask|Buy/).first().click();
  await page.locator(".chat").getByText(/Bought ✓|Asked .* ✓/).first().waitFor({ timeout: 20000 });
});
await step("menu slides footer in", async () => {
  await page.getByRole("button", { name: "Menu" }).click();
  for (const l of ["My wardrobe", "Buy & Sell", "Friends", "Home"]) await page.locator("nav.tabbar button", { hasText: l }).waitFor();
  if (await page.locator("#msg").isVisible().catch(() => false)) throw new Error("type bar should slide away");
});
await step("home arrow reopens chat", async () => {
  await page.locator("nav.tabbar button", { hasText: "Home" }).click();
  await page.locator("#msg").waitFor();
});
await step("friends: chat with Aoife", async () => {
  await menuTo("Friends");
  await page.locator(".thr", { hasText: "Aoife" }).first().click();
  await page.fill(".full #msg", "Thanks for the jacket!");
  await page.locator(".full").getByRole("button", { name: "Send" }).click();
  await page.getByText("Thanks for the jacket!").waitFor();
  await page.getByRole("button", { name: "Back", exact: true }).click();
});
await step("friends: borrow request", async () => {
  await page.locator(".it", { hasText: "Black dress" }).first().click();
  await page.getByRole("button", { name: /Ask .* to borrow it/ }).click();
  await page.getByText(/Asked .* ✓/).first().waitFor({ timeout: 10000 });
});
await step("buy & sell shows listings + buyer chats", async () => {
  await menuTo("Buy & Sell");
  await page.getByText("Buyer chats").waitFor();
  await page.locator(".li").first().waitFor();
});
await step("wardrobe: add via receipt", async () => {
  await menuTo("My wardrobe");
  await page.getByRole("button", { name: "Add clothes with camera" }).last().click();
  await page.getByRole("button", { name: "Receipt" }).click();
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.setInputFiles(".cam input[type=file]", { name: "receipt.png", mimeType: "image/png", buffer: png });
  await page.getByText(/Rail found/).waitFor({ timeout: 40000 });
  await page.getByRole("button", { name: /Add \d+ to wardrobe/ }).click();
  await page.getByText(/Added \d+ item/).first().waitFor({ timeout: 15000 });
});
await step("notifications + logout/login", async () => {
  await menuTo("Home");
  await page.getByRole("button", { name: "Notifications" }).click();
  await page.getByText("Notifications", { exact: true }).waitFor();
  await page.mouse.click(10, 60);
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Log out" }).click();
  await page.getByRole("button", { name: "Log in" }).first().click();
  await page.fill("#email", email);
  await page.fill("#password", "railtest123");
  await page.locator("form").getByRole("button", { name: "Log in" }).click();
  await page.locator("#msg").waitFor({ timeout: 20000 });
});

await browser.close();
const fails = results.filter((r) => !r.ok);
console.log(JSON.stringify({ email, passed: results.length - fails.length, failed: fails.length, results, errors: [...new Set(errors)].slice(0, 20) }, null, 2));
process.exit(fails.length ? 1 : 0);
