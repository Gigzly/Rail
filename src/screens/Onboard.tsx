import { useState } from "react";
import { AvatarSvg } from "../components/Avatar";
import CameraCapture from "../components/CameraCapture";
import { ClothSvg, clothType } from "../components/Cloth";
import { Sheet } from "../components/ui";
import { useRail } from "../store";
import { connectGoogle } from "../oauth";
import { sb } from "../supabase";
import { SIZE_KEYS, SIZE_LABEL, SIZES, sizeList, sizeText, toggleSize, type Sizes } from "../sizes";
import type { Category, Item } from "../types";
import AddClothes, { type Mode } from "./AddClothes";
import { BASIC_IMG } from "../catalog";

export const SKINS = ["#F3D9C2", "#E4B994", "#C99A6E", "#9A6A47", "#5E3B28"];
export const HAIRS = ["#1C1512", "#4A2F1F", "#8C5A33", "#D6B36E", "#8D8D8D"];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const STEPS = ["welcome", "look", "sizes", "wardrobe", "calendar", "vinted", "budget", "card", "autopilot", "notify", "done"] as const;
export const Q: Record<(typeof STEPS)[number], string> = {
  welcome: "",
  look: "First, how should I show your outfits?\n\nTake a full-body photo and I'll style the real you, or keep it simple with an avatar.",
  sizes: "What sizes do you wear? I use these whenever I borrow or buy for you.",
  wardrobe: "Now your clothes. Pick the fastest way. You can always add more later with the camera.",
  calendar: "Want me to plan around your calendar? I'll pick an outfit for everything that's on and check the weather first.",
  vinted: "Should I sell for you on Vinted? I list your stuff, reply to buyers and arrange postage. You approve every sale.",
  budget: "How much can I spend for you each month without asking? Anything over that, I check with you first.",
  card: "Add a card so I can buy what you're missing. Nothing gets charged without your OK.",
  autopilot: "Nearly done. How hands-off should I be?",
  notify: "Last one: turn on notifications so I can tell you when a friend says yes or something sells?",
  done: "You're all set. Planning your week now…",
};
export const welcome = (name: string) => `Hey ${name}, I'm Rail, your wardrobe agent.\n\nI plan outfits around your week, borrow from friends, sell what you don't wear and buy what's missing. You approve, I do the work.\n\nSetup takes about two minutes. Ready?`;

type Basic = { name: string; category: Category; color: string; color_name: string; waterproof?: boolean };
export const BASICS: Basic[] = [
  { name: "White tee", category: "top", color: "#F2F2F0", color_name: "White" }, { name: "Black tee", category: "top", color: "#1D1D1F", color_name: "Black" },
  { name: "Grey hoodie", category: "top", color: "#7A7A7C", color_name: "Grey" }, { name: "Navy jumper", category: "top", color: "#22324F", color_name: "Navy" },
  { name: "Stripe tee", category: "top", color: "#1F3A68", color_name: "Navy" }, { name: "White shirt", category: "top", color: "#FAFAF8", color_name: "White" },
  { name: "Black jeans", category: "bottom", color: "#1D1D1F", color_name: "Black" }, { name: "Blue jeans", category: "bottom", color: "#2C4A74", color_name: "Blue" },
  { name: "Light jeans", category: "bottom", color: "#7EA0C4", color_name: "Light blue" }, { name: "Black trousers", category: "bottom", color: "#18181A", color_name: "Black" },
  { name: "Khaki bomber", category: "jacket", color: "#6F7146", color_name: "Khaki" }, { name: "Black puffer", category: "jacket", color: "#1A1A1A", color_name: "Black" },
  { name: "Rain jacket", category: "jacket", color: "#22324F", color_name: "Navy", waterproof: true }, { name: "White trainers", category: "shoes", color: "#F4F4F2", color_name: "White" },
  { name: "Black boots", category: "shoes", color: "#1D1D1F", color_name: "Black" }, { name: "Black dress", category: "dress", color: "#151515", color_name: "Black" },
];

export async function uploadPhoto(uid: string, b64: string, name = "me") {
  const path = `${uid}/${name}-${Date.now()}.jpg`;
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const up = await sb.storage.from("items").upload(path, bytes, { contentType: "image/jpeg" });
  if (up.error) throw up.error;
  return sb.storage.from("items").getPublicUrl(path).data.publicUrl;
}

/** Tap the basics you own (fastest way to start). */
export function StarterSheet({ onClose, onAdded }: { onClose: () => void; onAdded: (n: number) => void }) {
  const { reload, toast, items } = useRail();
  const have = new Set(items.map((i) => i.name.toLowerCase()));
  const [owned, setOwned] = useState<Record<string, 0 | 1 | 2>>({});
  const [busy, setBusy] = useState(false);
  const count = Object.values(owned).filter(Boolean).length;
  const save = async () => {
    setBusy(true);
    const items = BASICS.filter((b) => owned[b.name]).map((b) => ({ ...b, source: "onboarding", rarely: owned[b.name] === 2, image_url: BASIC_IMG[b.name] ?? null }));
    const { error } = await sb.rpc("rail_add_items", { p_items: items });
    if (error) { toast("Couldn't add them", error.message); setBusy(false); return; }
    await reload(); onAdded(items.length); onClose();
  };
  return (
    <Sheet onClose={onClose}>
      <div><b className="h2">Tap what you own</b><div className="t2" style={{ marginTop: 4 }}>Tap once if you own it, twice if you <b style={{ color: "var(--warn)" }}>rarely wear it</b> (I'll offer to sell those).</div></div>
      <div className="g3">
        {BASICS.map((b) => {
          const s = owned[b.name] ?? 0;
          const had = have.has(b.name.toLowerCase());
          return (
            <button key={b.name} className={"pick" + (had ? " had" : s === 1 ? " own" : s === 2 ? " rare" : "")} aria-pressed={s > 0} disabled={had}
              onClick={() => setOwned((o) => ({ ...o, [b.name]: (((o[b.name] ?? 0) + 1) % 3) as 0 | 1 | 2 }))}>
              {had ? <span className="tag">Added</span> : s > 0 && <span className="tag">{s === 1 ? "Own" : "Rarely"}</span>}
              {BASIC_IMG[b.name] ? <img src={BASIC_IMG[b.name]} alt="" loading="lazy" /> : <ClothSvg type={clothType({ ...b, waterproof: !!b.waterproof } as Pick<Item, "name" | "category" | "waterproof">)} color={b.color} />}{b.name}
            </button>
          );
        })}
      </div>
      <div className="sheetCta"><button className="btn big" disabled={busy || count === 0} onClick={() => void save()}>{busy ? <span className="spin" /> : `Add ${count || ""} item${count === 1 ? "" : "s"}`}</button></div>
    </Sheet>
  );
}

export function VintedSheet({ onClose, onDone }: { onClose: () => void; onDone: (username: string) => void }) {
  const { profile, reload, toast } = useRail();
  const [user, setUser] = useState(profile?.vinted_username ?? "");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const { error } = await sb.from("profiles").update({ vinted_connected: true, vinted_username: user.trim().replace(/^@/, "") }).eq("id", profile!.id);
    if (error) { toast("Couldn't connect", error.message); setBusy(false); return; }
    await reload(); onDone(user.trim().replace(/^@/, "")); onClose();
  };
  return (
    <Sheet onClose={onClose}>
      <div className="row" style={{ gap: 12 }}><div className="brandTile vin">V</div><div><b className="h2">Connect Vinted</b><div className="t2">Rail sells and buys from your own account</div></div></div>
      <ul className="facts">
        <li>You sign in on Vinted. Rail never sees your password.</li>
        <li>Rail lists items, replies to buyers and books postage.</li>
        <li>Every sale and purchase waits for your tap.</li>
      </ul>
      <label className="field"><span>Vinted username</span><input className="inp" id="vinted-user" autoCapitalize="none" autoCorrect="off" placeholder="e.g. conor.r" value={user} onChange={(e) => setUser(e.target.value)} /></label>
      <button className="btn big" disabled={busy || user.trim().length < 2} onClick={() => void save()}>{busy ? <span className="spin" /> : "Connect Vinted"}</button>
      <div className="note">Beta: Vinted has no public API, so sales are simulated with demo buyers for now.</div>
    </Sheet>
  );
}

const luhn = (n: string) => { let s = 0; for (let i = 0; i < n.length; i++) { let d = +n[n.length - 1 - i]; if (i % 2) { d *= 2; if (d > 9) d -= 9; } s += d; } return s % 10 === 0; };
const brandOf = (n: string) => (/^4/.test(n) ? "Visa" : /^(5[1-5]|2[2-7])/.test(n) ? "Mastercard" : /^3[47]/.test(n) ? "Amex" : "Card");

export function CardSheet({ onClose, onDone }: { onClose: () => void; onDone: (label: string) => void }) {
  const { profile, reload, toast } = useRail();
  const [num, setNum] = useState("");
  const [exp, setExp] = useState("");
  const [cvc, setCvc] = useState("");
  const [busy, setBusy] = useState(false);
  const digits = num.replace(/\D/g, "");
  const expFmt = /^(0[1-9]|1[0-2])\/\d\d$/.test(exp);
  const now = new Date(), yy = now.getFullYear() % 100, mm = now.getMonth() + 1;
  const expOk = expFmt && (+exp.slice(3) > yy || (+exp.slice(3) === yy && +exp.slice(0, 2) >= mm));
  const ok = digits.length >= 13 && luhn(digits) && expOk && /^\d{3,4}$/.test(cvc);
  const save = async () => {
    setBusy(true);
    const brand = brandOf(digits), last4 = digits.slice(-4);
    const { error } = await sb.from("profiles").update({ card_brand: brand, card_last4: last4 }).eq("id", profile!.id);
    if (error) { toast("Couldn't save card", error.message); setBusy(false); return; }
    await reload(); onDone(`${brand} •••• ${last4}`); onClose();
  };
  return (
    <Sheet onClose={onClose}>
      <div className="row" style={{ gap: 12 }}><div className="brandTile"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.9"><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><path d="M2.5 10h19" /></svg></div><div><b className="h2">Add a card</b><div className="t2">Used only for purchases you approve</div></div></div>
      <div className="note warnNote">Beta: use the test card 4242 4242 4242 4242. Only the last 4 digits are saved and nothing is charged.</div>
      <label className="field"><span>Card number</span><input className="inp" id="card-num" inputMode="numeric" autoComplete="cc-number" placeholder="4242 4242 4242 4242" value={num} onChange={(e) => setNum(e.target.value.replace(/[^\d ]/g, "").slice(0, 23))} /></label>
      <div className="row">
        <label className="field" style={{ flex: 1 }}><span>Expiry</span><input className="inp" id="card-exp" inputMode="numeric" autoComplete="cc-exp" placeholder="MM/YY" value={exp} onChange={(e) => { let v = e.target.value.replace(/[^\d]/g, "").slice(0, 4); if (v.length > 2) v = v.slice(0, 2) + "/" + v.slice(2); setExp(v); }} /></label>
        <label className="field" style={{ flex: 1 }}><span>CVC</span><input className="inp" id="card-cvc" inputMode="numeric" autoComplete="cc-csc" placeholder="123" value={cvc} onChange={(e) => setCvc(e.target.value.replace(/\D/g, "").slice(0, 4))} /></label>
      </div>
      {digits.length >= 13 && !luhn(digits) && <div className="err">That card number doesn't look right.</div>}
      {exp.length === 5 && !expFmt && <div className="err">Expiry should be MM/YY.</div>}
      {expFmt && !expOk && <div className="err">That card has expired.</div>}
      {digits.length > 0 && digits.length < 13 && num.length > 10 && <div className="t2">Card numbers are 13–19 digits.</div>}
      <button className="btn big" disabled={busy || !ok} onClick={() => void save()}>{busy ? <span className="spin" /> : "Save card"}</button>
      <div className="note">In the full version your card is held by Stripe. Rail never stores the number.</div>
    </Sheet>
  );
}

function Chips({ opts, onPick, disabled }: { opts: [string, () => void, boolean?][]; onPick?: never; disabled?: boolean }) {
  return <div className="ask">{opts.map(([label, fn, primary]) => <button key={label} className={primary ? "p" : ""} disabled={disabled} onClick={fn}>{label}</button>)}</div>;
}

/** The answer controls for the current onboarding question, shown under Rail's message. */
export function OnboardAsk({ setTyping }: { setTyping: (b: boolean) => void }) {
  const { profile, items, reload, toast } = useRail();
  const p = profile!;
  const step = STEPS[Math.min(p.onboard_step, STEPS.length - 1)];
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<null | "camera" | "vinted" | "card" | "starter" | "avatar" | Mode>(null);
  const [skin, setSkin] = useState(p.skin);
  const [hair, setHair] = useState(p.hair);
  const [sizes, setSizes] = useState<Sizes>(p.sizes ?? {});

  const say = (sender: "me" | "rail", body: string) => sb.rpc("rail_ob", { p_sender: sender, p_body: body });
  const advance = async (answer: string, patch: Record<string, unknown> = {}, note?: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await say("me", answer);
      if (Object.keys(patch).length) await sb.from("profiles").update(patch).eq("id", p.id);
      await reload();
      setTyping(true);
      await wait(700);
      const next = STEPS[p.onboard_step + 1];
      await say("rail", (note ? note + "\n\n" : "") + Q[next]);
      await sb.from("profiles").update({ onboard_step: p.onboard_step + 1 }).eq("id", p.id);
      await reload();
      setTyping(false);
      if (next === "done") await finish();
    } catch (e) { toast("Something went wrong", (e as Error).message); setTyping(false); }
    setBusy(false);
  };
  const finish = async () => {
    setTyping(true);
    const { error } = await sb.rpc("rail_bootstrap", { p_name: p.name, p_skin: skin, p_hair: hair });
    setTyping(false);
    if (error) toast("Couldn't finish setup", error.message);
    await reload();
  };
  const addedClothes = async (n: number) => {
    if (!n) return;
    setTyping(true); await wait(600);
    await reload();
    await say("rail", `Got ${n} item${n === 1 ? "" : "s"} in. Add more, or keep going?`);
    setTyping(false); await reload();
  };


  let body: JSX.Element | null = null;
  switch (step) {
    case "welcome": body = <Chips disabled={busy} opts={[["Let's go", () => void advance("Let's go"), true]]} />; break;
    case "look": body = sheet === "avatar" ? (
      <div className="askCard">
        <div className="row" style={{ gap: 14, alignItems: "center" }}>
          <div className="av" style={{ width: 70, height: 112 }}><AvatarSvg skin={skin} hair={hair} /></div>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="field"><span>Skin tone</span><div className="row" style={{ gap: 6 }}>{SKINS.map((c) => <button key={c} aria-label={"Skin " + c} className={"sw" + (skin === c ? " on" : "")} style={{ background: c }} onClick={() => setSkin(c)} />)}</div></div>
            <div className="field"><span>Hair</span><div className="row" style={{ gap: 6 }}>{HAIRS.map((c) => <button key={c} aria-label={"Hair " + c} className={"sw" + (hair === c ? " on" : "")} style={{ background: c }} onClick={() => setHair(c)} />)}</div></div>
          </div>
        </div>
        <button className="btn s" disabled={busy} onClick={() => { setSheet(null); void advance("I'll use an avatar", { skin, hair, avatar_mode: "avatar" }); }}>Done</button>
      </div>
    ) : <Chips disabled={busy} opts={[["Take a full-body photo", () => setSheet("camera"), true], ["Use an avatar", () => setSheet("avatar")]]} />; break;
    case "sizes": body = (
      <div className="askCard">
        <div className="t2" style={{ fontSize: 12.5 }}>Pick all that fit, e.g. M and L.</div>
        {SIZE_KEYS.map((k) => (
          <div key={k} className="field"><span>{SIZE_LABEL[k]}</span>
            <div className="chips" role="group" aria-label={SIZE_LABEL[k]}>{SIZES[k].map((v) => { const on = sizeList(sizes, k).includes(v); return <button key={v} className={"chip" + (on ? " on" : "")} aria-pressed={on} onClick={() => setSizes((s) => toggleSize(s, k, v))}>{v}</button>; })}</div></div>
        ))}
        <button className="btn s" disabled={busy || SIZE_KEYS.some((k) => !sizeList(sizes, k).length)}
          onClick={() => void advance(`Tops ${sizeText(sizes, "top")} · Waist ${sizeText(sizes, "bottom")} · Shoes EU ${sizeText(sizes, "shoe")}`, { sizes })}>Save sizes</button>
      </div>
    ); break;
    case "wardrobe": body = <Chips disabled={busy} opts={[
      ...(items.length ? [["Next", () => void advance(`That's ${items.length} item${items.length === 1 ? "" : "s"} for now`), true] as [string, () => void, boolean]] : []),
      ["Film my wardrobe", () => setSheet("video"), !items.length], ["Scan a receipt", () => setSheet("receipt")], ["Snap an item", () => setSheet("item")], ["Tap what I own", () => setSheet("starter")], ["Add manually", () => setSheet("manual")],
    ]} />; break;
    case "calendar": body = <Chips disabled={busy} opts={[
      p.calendar_google
        ? ["Use my Google Calendar", () => void advance("Use my Google Calendar", { calendar_connected: true }, "Your Google Calendar is linked, so I'll plan around your real week."), true]
        : ["Connect Google Calendar", () => void connectGoogle().catch((e: Error) => toast("Couldn't open Google", e.message)), true],
      ["Use a sample week", () => void advance("Use a sample week", { calendar_connected: true })],
      ["Skip", () => void advance("Skip for now", { calendar_connected: false }, "No problem. I'll still show you a sample week so you can see how it works.")],
    ]} />; break;
    case "vinted": body = <Chips disabled={busy} opts={[["Connect Vinted", () => setSheet("vinted"), true], ["Not now", () => void advance("Not now", {}, "No problem. You can connect it any time in your profile.")]]} />; break;
    case "budget": body = <Chips disabled={busy} opts={([[0, "€0 · always ask"], [25, "€25"], [50, "€50"], [100, "€100"]] as [number, string][]).map(([v, l], i) => [l, () => void advance(v ? `Up to €${v} a month` : "Always ask me first", { spend_limit: v }), i === 2] as [string, () => void, boolean])} />; break;
    case "card": body = <Chips disabled={busy} opts={[["Add a card", () => setSheet("card"), true], ["Later", () => void advance("Later", {}, "Sure. I'll ask before I ever need one.")]]} />; break;
    case "autopilot": body = <Chips disabled={busy} opts={[
      ["Only ask me about money", () => void advance("Only ask me about money", { autopilot: "money" }), true],
      ["Ask me about everything", () => void advance("Ask me about everything", { autopilot: "all" })],
      ["Full autopilot", () => void advance("Full autopilot", { autopilot: "full" })],
    ]} />; break;
    case "notify": body = <Chips disabled={busy} opts={[
      ["Turn on notifications", () => void (async () => { let r = "default"; try { if (typeof Notification !== "undefined") r = await Notification.requestPermission(); } catch { /* unsupported */ } void advance("Turn on notifications", {}, r === "granted" ? "Notifications are on." : r === "denied" ? "Your browser blocked them. You can allow them in its settings later." : "Notifications need Rail on your home screen on iPhone. Share → Add to Home Screen."); })(), true],
      ["Not now", () => void advance("Not now")],
    ]} />; break;
    case "done": body = p.bootstrapped ? null : <Chips disabled={busy} opts={[["Finish setup", () => void finish(), true]]} />; break;
  }

  return (
    <>
      {body}
      {sheet === "camera" && <CameraCapture title="Full-body photo" hint="Stand back so your whole body fits the outline. Good light helps."
        onClose={() => setSheet(null)}
        onCapture={async (b64) => {
          const url = await uploadPhoto(p.id, b64);
          await sb.from("profiles").update({ photo_url: url, avatar_mode: "photo" }).eq("id", p.id);
          setSheet(null);
          void advance(`[img]${url} Here's me`);
        }} />}
      {sheet === "starter" && <StarterSheet onClose={() => setSheet(null)} onAdded={(n) => void addedClothes(n)} />}
      {sheet === "vinted" && <VintedSheet onClose={() => setSheet(null)} onDone={(u) => void advance(`Connected Vinted (@${u})`)} />}
      {sheet === "card" && <CardSheet onClose={() => setSheet(null)} onDone={(l) => void advance(`Added ${l}`)} />}
      {(sheet === "video" || sheet === "receipt" || sheet === "item" || sheet === "pile" || sheet === "manual") && <AddClothes initialMode={sheet} onClose={() => setSheet(null)} onAdded={(n) => void addedClothes(n)}
        onQueued={(m) => void advance({ video: "Here's my wardrobe video", receipt: "Here's a receipt", pile: "Here's a photo of my clothes", item: "Here's an item", manual: "Here's an item" }[m], {}, "Got it. I'm going through that in the background, so let's keep going. I'll message you when it's done.")} />}
    </>
  );
}
