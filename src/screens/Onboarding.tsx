import { useState } from "react";
import { AvatarSvg } from "../components/Avatar";
import { ClothSvg, clothType } from "../components/Cloth";
import { Icon } from "../components/Icons";
import { Toggle } from "../components/ui";
import { useRail } from "../store";
import { sb } from "../supabase";
import type { Category, Item } from "../types";

const SKINS = ["#F1D3B5", "#E2B48C", "#C99A6E", "#9A6A47", "#6B4430"];
const HAIRS = ["#1d1410", "#4a2f1f", "#a66b3c", "#d9b56b", "#8a8a8a"];
type Basic = { name: string; category: Category; color: string; waterproof?: boolean };
const BASICS: Basic[] = [
  { name: "White tee", category: "top", color: "#f2f2f2" }, { name: "Black tee", category: "top", color: "#1d1d1f" },
  { name: "Grey hoodie", category: "top", color: "#6b6b6b" }, { name: "Navy jumper", category: "top", color: "#22324f" },
  { name: "Stripe tee", category: "top", color: "#1f3a68" }, { name: "White shirt", category: "top", color: "#fafafa" },
  { name: "Black jeans", category: "bottom", color: "#1d1d1f" }, { name: "Blue jeans", category: "bottom", color: "#2c4a74" },
  { name: "Light jeans", category: "bottom", color: "#7ea0c4" }, { name: "Black trousers", category: "bottom", color: "#151515" },
  { name: "Khaki bomber", category: "jacket", color: "#6f7146" }, { name: "Black puffer", category: "jacket", color: "#1a1a1a" },
  { name: "Rain jacket", category: "jacket", color: "#22324f", waterproof: true }, { name: "White trainers", category: "shoes", color: "#f4f4f4" },
  { name: "Black boots", category: "shoes", color: "#1d1d1f" }, { name: "Black dress", category: "dress", color: "#151515" },
];
type State = 0 | 1 | 2; // 0 not owned, 1 owned, 2 owned but rarely worn
const DEFAULTS: Record<string, State> = { "White tee": 1, "Grey hoodie": 1, "Black jeans": 1, "Blue jeans": 1, "White trainers": 1, "Light jeans": 2, "Khaki bomber": 2, "Stripe tee": 2 };

export default function Onboarding() {
  const { profile, reload, toast } = useRail();
  const [step, setStep] = useState(0);
  const [name, setName] = useState(profile?.name ?? "");
  const [skin, setSkin] = useState(profile?.skin ?? SKINS[1]);
  const [hair, setHair] = useState(profile?.hair ?? HAIRS[1]);
  const [owned, setOwned] = useState<Record<string, State>>(DEFAULTS);
  const [autopilot, setAutopilot] = useState<"all" | "money" | "full">("money");
  const [floor, setFloor] = useState(80);
  const [limit, setLimit] = useState(40);
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const count = Object.values(owned).filter(Boolean).length;
  const fake = (b: Basic) => ({ ...b, waterproof: !!b.waterproof }) as Pick<Item, "name" | "category" | "waterproof">;

  const finish = async () => {
    setBusy(true);
    try {
      if (notify && typeof Notification !== "undefined" && Notification.permission === "default") { try { await Notification.requestPermission(); } catch { /* ignore */ } }
      const items = BASICS.filter((b) => owned[b.name]).map((b) => ({ ...b, source: "onboarding", rarely: owned[b.name] === 2 }));
      const r1 = await sb.rpc("rail_add_items", { p_items: items });
      if (r1.error) throw r1.error;
      const r2 = await sb.from("profiles").update({ autopilot, floor_pct: floor, spend_limit: limit }).eq("id", profile!.id);
      if (r2.error) throw r2.error;
      const r3 = await sb.rpc("rail_bootstrap", { p_name: name, p_skin: skin, p_hair: hair });
      if (r3.error) throw r3.error;
      await reload();
    } catch (e) { toast("Something went wrong", (e as Error).message); setBusy(false); }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div style={{ padding: "calc(14px + var(--sat)) 18px 6px" }}>
        <div className="prog">{[0, 1, 2].map((i) => <i key={i} className={i <= step ? "on" : ""} />)}</div>
      </div>
      <div className="scroll">
        {step === 0 && <>
          <div><div className="lbl">Step 1 of 3</div><h2 style={{ font: "800 28px/1.1 Inter", letterSpacing: "-.02em", margin: "6px 0 0" }}>Make your avatar</h2><div className="t2" style={{ marginTop: 6 }}>Rail dresses it in your real clothes so you can see each outfit.</div></div>
          <div className="row" style={{ gap: 18, alignItems: "stretch" }}>
            <div className="av" style={{ width: 130, height: 210 }}><AvatarSvg skin={skin} hair={hair} /></div>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 12 }}>
              <label className="field"><span>First name</span><input className="inp" id="ob-name" value={name} onChange={(e) => setName(e.target.value)} /></label>
              <div className="field"><span>Skin</span><div className="row" style={{ gap: 6, flexWrap: "wrap" }}>{SKINS.map((c) => <button key={c} aria-label={"Skin " + c} className={"sw" + (skin === c ? " on" : "")} style={{ background: c }} onClick={() => setSkin(c)} />)}</div></div>
              <div className="field"><span>Hair</span><div className="row" style={{ gap: 6, flexWrap: "wrap" }}>{HAIRS.map((c) => <button key={c} aria-label={"Hair " + c} className={"sw" + (hair === c ? " on" : "")} style={{ background: c }} onClick={() => setHair(c)} />)}</div></div>
            </div>
          </div>
        </>}

        {step === 1 && <>
          <div><div className="lbl">Step 2 of 3</div><h2 style={{ font: "800 28px/1.1 Inter", letterSpacing: "-.02em", margin: "6px 0 0" }}>Tap what you own</h2>
            <div className="t2" style={{ marginTop: 6 }}>Tap once if you own it. Tap again if you <b style={{ color: "var(--warn)" }}>rarely wear it</b>. No photos needed. Add the rest later with the camera.</div></div>
          <div className="g3">
            {BASICS.map((b) => {
              const s = owned[b.name] ?? 0;
              return (
                <button key={b.name} className={"pick" + (s === 1 ? " own" : s === 2 ? " rare" : "")} aria-pressed={s > 0}
                  onClick={() => setOwned((o) => ({ ...o, [b.name]: (((o[b.name] ?? 0) + 1) % 3) as State }))}>
                  {s > 0 && <span className="tag">{s === 1 ? "✓" : "rarely"}</span>}
                  <ClothSvg type={clothType(fake(b))} color={b.color} />{b.name}
                </button>
              );
            })}
          </div>
        </>}

        {step === 2 && <>
          <div><div className="lbl">Step 3 of 3</div><h2 style={{ font: "800 28px/1.1 Inter", letterSpacing: "-.02em", margin: "6px 0 0" }}>Let Rail run your wardrobe</h2></div>
          <div className="wcard row"><div className="ib" style={{ background: "#EEF2FF", color: "#4F46E5" }}><Icon name="cal" /></div><div style={{ flex: 1 }}><div className="t1">Calendar</div><div className="t2">Sample week for the demo · weather on</div></div><span className="chip ok">✓ On</span></div>
          <div className="wcard row"><div className="ib" style={{ background: "var(--vinBg)", color: "var(--vin)", fontWeight: 800 }}>V</div><div style={{ flex: 1 }}><div className="t1">Vinted</div><div className="t2">Selling and buying are simulated in this prototype</div></div><span className="chip ok">✓ On</span></div>
          <div className="wcard row"><div className="ib" style={{ background: "#FFF1E6", color: "#C2610C" }}><Icon name="users" /></div><div style={{ flex: 1 }}><div className="t1">Friends</div><div className="t2">5 demo friends join you. Add real ones with a code.</div></div><span className="chip ok">5</span></div>
          <div className="lbl" style={{ marginTop: 4 }}>How much should Rail do on its own?</div>
          {([["all", "Ask me about everything", ""], ["money", "Only ask me about money", "Rail plans, lists and borrows on its own. You approve every sale and buy."], ["full", "Full autopilot", "Accepts offers at or above your lowest price."]] as const).map(([k, t, d]) => (
            <button key={k} className={"opt" + (autopilot === k ? " on" : "")} onClick={() => setAutopilot(k)}>
              <div style={{ flex: 1 }}><div className="t1">{t} {k === "money" && <span className="chip l" style={{ height: 22, fontSize: 11, marginLeft: 4 }}>Recommended</span>}</div>{d && <div className="t2">{d}</div>}</div>
            </button>
          ))}
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <label className="row" style={{ justifyContent: "space-between" }}><span className="t1">Lowest I'll sell for</span><select className="inp" style={{ width: 110, height: 40 }} value={floor} onChange={(e) => setFloor(+e.target.value)}>{[60, 70, 80, 90].map((v) => <option key={v} value={v}>{v}%</option>)}</select></label>
            <label className="row" style={{ justifyContent: "space-between" }}><span className="t1">Max spend a month</span><select className="inp" style={{ width: 110, height: 40 }} value={limit} onChange={(e) => setLimit(+e.target.value)}>{[20, 40, 60, 100].map((v) => <option key={v} value={v}>€{v}</option>)}</select></label>
            <div className="row" style={{ justifyContent: "space-between" }}><div><div className="t1">Notifications</div><div className="t2">So Rail can reach you</div></div><Toggle on={notify} onChange={setNotify} label="Notifications" /></div>
          </div>
        </>}
      </div>
      <div style={{ padding: "10px 18px calc(16px + var(--sab))", display: "flex", gap: 10, borderTop: "1px solid var(--line)" }}>
        {step > 0 && <button className="btn g" style={{ height: 54 }} onClick={() => setStep((s) => s - 1)}>Back</button>}
        {step < 2 && <button className="btn l big" style={{ flex: 1 }} disabled={(step === 0 && !name.trim()) || (step === 1 && count < 3)} onClick={() => setStep((s) => s + 1)}>{step === 1 ? `Next · ${count} items` : "Next"}</button>}
        {step === 2 && <button className="btn l big" style={{ flex: 1 }} disabled={busy} onClick={() => void finish()}>{busy ? <span className="spin" /> : "Start"}</button>}
      </div>
    </div>
  );
}
