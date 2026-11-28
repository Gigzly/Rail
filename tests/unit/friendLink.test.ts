// Unit tests for friend links and QR codes (issue #4). Run with: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { friendError, friendLink, normCode, parseFriendCode, withoutFriendParam } from "../../src/friendLink.ts";

test("friendLink builds the app link with the code", () => {
  assert.equal(friendLink("https://rail-wardrobe.lovable.app", "7f3k2a"), "https://rail-wardrobe.lovable.app/?friend=7F3K2A");
  assert.equal(friendLink("http://localhost:5173", " ab12 cd "), "http://localhost:5173/?friend=AB12CD");
});

test("parseFriendCode reads a Rail link from any host", () => {
  assert.equal(parseFriendCode("https://rail-wardrobe.lovable.app/?friend=7F3K2A"), "7F3K2A");
  assert.equal(parseFriendCode("http://localhost:4173/?friend=ab12cd&utm=x"), "AB12CD");
  assert.equal(parseFriendCode(friendLink("https://example.com", "QWER12")), "QWER12");
});

test("parseFriendCode reads a bare code", () => {
  assert.equal(parseFriendCode("7f3k2a"), "7F3K2A");
  assert.equal(parseFriendCode("  7F3-K2A "), "7F3K2A");
});

test("parseFriendCode rejects other QR codes", () => {
  assert.equal(parseFriendCode("https://example.com/menu"), null);
  assert.equal(parseFriendCode("https://example.com/?friend=<script>"), null);
  assert.equal(parseFriendCode("WIFI:S:home;T:WPA;P:secret;;"), null);
  assert.equal(parseFriendCode("abc"), null, "too short");
  assert.equal(parseFriendCode(""), null);
});

test("normCode", () => {
  assert.equal(normCode(" ab-12 cd "), "AB12CD");
});

test("withoutFriendParam keeps the rest of the URL", () => {
  assert.equal(withoutFriendParam("https://a.app/?friend=AB12CD"), "/");
  assert.equal(withoutFriendParam("https://a.app/waitlist?x=1&friend=AB12CD#top"), "/waitlist?x=1#top");
});

test("friendError turns server errors into plain English", () => {
  assert.match(friendError("own code"), /your own code/);
  assert.match(friendError("You are already friends"), /already friends/);
  assert.match(friendError("Friend code not found"), /No one has that code/);
  assert.equal(friendError("Something else broke"), "Something else broke");
});

test("QR round trip: the generated QR scans back to the same friend code", async () => {
  const { default: QRCode } = await import("qrcode");
  const { default: jsQR } = await import("jsqr");
  const link = friendLink("https://rail-wardrobe.lovable.app", "7F3K2A");
  // Draw the QR modules into an RGBA image (4px per module, 4-module quiet zone), like a camera frame.
  const qr = QRCode.create(link, { errorCorrectionLevel: "M" });
  const n = qr.modules.size, px = 4, quiet = 4, side = (n + quiet * 2) * px;
  const rgba = new Uint8ClampedArray(side * side * 4).fill(255);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (!qr.modules.get(y, x)) continue;
    for (let dy = 0; dy < px; dy++) for (let dx = 0; dx < px; dx++) {
      const p = (((y + quiet) * px + dy) * side + (x + quiet) * px + dx) * 4;
      rgba[p] = rgba[p + 1] = rgba[p + 2] = 0;
    }
  }
  const read = jsQR(rgba, side, side);
  assert.ok(read, "jsQR found the code");
  assert.equal(read.data, link);
  assert.equal(parseFriendCode(read.data), "7F3K2A");
});
