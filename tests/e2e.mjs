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

const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const ctx = await browser.newContext({ ...devices["iPhone 13"], permissions: ["camera"] });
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
  await page.locator(".chat").getByText(/I'm Rail, your wardrobe agent/).waitFor({ timeout: 20000 });
});
const ask = (re) => page.locator(".chat .ask button", { hasText: re }).first();
await step("chat onboarding: welcome", async () => { await ask(/Let's go/).click(); await ask(/full-body photo/).waitFor({ timeout: 10000 }); });
await step("chat onboarding: live camera full-body photo", async () => {
  await ask(/full-body photo/).click();
  await page.locator(".camView video").waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "Timer" }).click(); await page.getByRole("button", { name: "Timer" }).click(); // 3s → 10s → off
  await page.getByRole("button", { name: "Take photo" }).click();
  await page.getByRole("button", { name: "Use this photo" }).click();
  await page.locator(".chat .bubImg").first().waitFor({ timeout: 15000 });
  await page.locator(".chat").getByText(/What sizes do you wear/).waitFor({ timeout: 10000 });
});
await step("chat onboarding: sizes", async () => {
  for (const v of ["M", "L", "W32", "43"]) await page.locator(".askCard .chip", { hasText: new RegExp("^" + v + "$") }).first().click();
  await page.getByRole("button", { name: "Save sizes" }).click();
  await page.locator(".chat").getByText(/Now your clothes/).waitFor({ timeout: 10000 });
});
await step("chat onboarding: tap what I own", async () => {
  await ask(/Tap what I own/).click();
  for (const n of ["White tee", "Grey hoodie", "Black jeans", "Blue jeans", "White trainers"]) await page.locator(".pick", { hasText: n }).click();
  for (const n of ["Light jeans", "Khaki bomber", "Stripe tee"]) { await page.locator(".pick", { hasText: n }).click(); await page.locator(".pick", { hasText: n }).click(); }
  await page.getByRole("button", { name: /Add 8 items/ }).click();
  await page.locator(".chat").getByText(/Got 8 items in/).waitFor({ timeout: 10000 });
  await ask(/^Next$/).click();
  await page.locator(".chat").getByText(/plan around your calendar/).waitFor({ timeout: 10000 });
});
await step("chat onboarding: calendar", async () => { await ask(/sample week/).click(); await page.locator(".chat").getByText(/sell for you on Vinted/).waitFor({ timeout: 10000 }); });
await step("ask a question mid-onboarding", async () => {
  const before = await page.locator(".chat .bub:not(.mine):not(.typing)").count();
  await page.fill("#msg", "do I need to connect my vinted?");
  await page.getByRole("button", { name: "Send" }).click();
  await page.waitForFunction((n) => document.querySelectorAll(".chat .bub:not(.mine):not(.typing)").length > n, before, { timeout: 40000 });
  await ask(/Connect Vinted/).waitFor({ timeout: 10000 });
});
await step("chat onboarding: connect Vinted", async () => {
  await ask(/Connect Vinted/).click();
  await page.fill("#vinted-user", "conor.test");
  await page.locator(".sheet").getByRole("button", { name: "Connect Vinted" }).click();
  await page.locator(".chat").getByText(/spend for you each month/).waitFor({ timeout: 10000 });
});
await step("chat onboarding: budget", async () => { await ask(/^€50$/).click(); await page.locator(".chat").getByText(/Add a card/).first().waitFor({ timeout: 10000 }); });
await step("chat onboarding: card", async () => {
  await ask(/Add a card/).click();
  await page.fill("#card-num", "4242 4242 4242 4242"); await page.fill("#card-exp", "1230"); await page.fill("#card-cvc", "123");
  await page.getByRole("button", { name: "Save card" }).click();
  await page.locator(".chat").getByText(/Added Visa •••• 4242/).waitFor({ timeout: 10000 });
});
await step("chat onboarding: autopilot + notifications", async () => {
  await ask(/Only ask me about money/).click();
  await ask(/Not now/).click();
  await page.locator(".chat").getByText(/You're all set/).waitFor({ timeout: 15000 });
});
await step("chat home: photo outfit, no footer", async () => {
  await page.locator(".topbar .av.photo").first().waitFor({ timeout: 20000 });
  if (await page.locator("nav.tabbar").count()) throw new Error("footer should be hidden on chat home");
  await page.getByRole("button", { name: "Menu" }).waitFor();
});
await step("Rail texts first: rain + borrow offer", async () => { await chatBtn(/Yes, ask Aoife/).waitFor({ timeout: 20000 }); });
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
  await page.locator(".chat").getByText(/^Sold/).first().waitFor({ timeout: 20000 });
});
await step("type a need to Rail", async () => {
  await page.fill("#msg", "I need black shoes");
  await page.getByRole("button", { name: "Send" }).click();
  await chatBtn(/Ask|Buy/).waitFor({ timeout: 30000 });
  await chatBtn(/Ask|Buy/).first().click();
  await page.locator(".chat").getByText(/Bought|Asked /).first().waitFor({ timeout: 20000 });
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
  await page.locator(".full .bub", { hasText: "Thanks for the jacket!" }).waitFor();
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
  await page.getByRole("button", { name: "Add clothes", exact: true }).click();
  await page.getByRole("button", { name: "Receipt" }).click();
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.setInputFiles(".cam input[type=file]", "tests/receipt.jpg");
  await page.locator(".job").first().waitFor({ timeout: 10000 }); // background scan with a progress bar
  await page.locator(".job", { hasText: /Added \d+ items/ }).first().waitFor({ timeout: 60000 });
  await page.locator(".it", { hasText: /jeans/i }).first().waitFor({ timeout: 15000 });
});
await step("notifications + logout/login", async () => {
  await menuTo("Home");
  await page.getByRole("button", { name: "Notifications" }).click();
  await page.getByText("Notifications", { exact: true }).waitFor();
  await page.mouse.click(10, 60);
  await page.getByRole("button", { name: "Profile" }).click();
  await page.locator(".sheet").getByText("Visa •••• 4242").waitFor();
  await page.locator(".sheet").getByText("@conor.test").waitFor();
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
