import { useState } from "react";
import { Sheet, Toggle } from "../components/ui";
import { useRail } from "../store";
import { sb } from "../supabase";

export default function Settings({ onClose }: { onClose: () => void }) {
  const { profile, reload, toast } = useRail();
  const [autopilot, setAutopilot] = useState(profile!.autopilot);
  const [floor, setFloor] = useState(profile!.floor_pct);
  const [limit, setLimit] = useState(profile!.spend_limit);
  const [perm, setPerm] = useState(typeof Notification !== "undefined" ? Notification.permission : "unsupported");
  const save = async (patch: Record<string, unknown>) => { const { error } = await sb.from("profiles").update(patch).eq("id", profile!.id); if (error) toast("Couldn't save", error.message); await reload(); };
  const askNotify = async () => { if (typeof Notification === "undefined") return; setPerm(await Notification.requestPermission()); };
  const copy = async () => { try { await navigator.clipboard.writeText(profile!.friend_code); toast("Copied your code"); } catch { toast("Your code is " + profile!.friend_code); } };
  return (
    <Sheet onClose={onClose}>
      <div className="sec"><b style={{ font: "800 22px Inter" }}>Autopilot</b><span>{profile!.name}</span></div>
      <div className="t2">How much should Rail do on its own?</div>
      {([["all", "Ask me about everything", "Nothing happens without a tap."], ["money", "Only ask me about money", "Rail plans, lists and borrows on its own. You approve every sale and buy."], ["full", "Full autopilot", "Accepts offers at or above your lowest price, within your limits."]] as const).map(([k, t, d]) => (
        <button key={k} className={"opt" + (autopilot === k ? " on" : "")} onClick={() => { setAutopilot(k); void save({ autopilot: k }); }}>
          <div style={{ flex: 1 }}><div className="t1">{t}</div><div className="t2">{d}</div></div>
        </button>
      ))}
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <label className="row" style={{ justifyContent: "space-between" }}><span className="t1">Lowest I'll sell for</span><select className="inp" style={{ width: 110, height: 40 }} value={floor} onChange={(e) => { setFloor(+e.target.value); void save({ floor_pct: +e.target.value }); }}>{[60, 70, 80, 90].map((v) => <option key={v} value={v}>{v}%</option>)}</select></label>
        <label className="row" style={{ justifyContent: "space-between" }}><span className="t1">Max spend a month</span><select className="inp" style={{ width: 110, height: 40 }} value={limit} onChange={(e) => { setLimit(+e.target.value); void save({ spend_limit: +e.target.value }); }}>{[20, 40, 60, 100].map((v) => <option key={v} value={v}>€{v}</option>)}</select></label>
        <div className="row" style={{ justifyContent: "space-between" }}><div><div className="t1">Phone notifications</div><div className="t2">{perm === "granted" ? "On" : perm === "denied" ? "Blocked in your browser settings" : perm === "unsupported" ? "Not supported here. Add Rail to your home screen." : "Off"}</div></div>
          <Toggle on={perm === "granted"} onChange={() => void askNotify()} label="Phone notifications" /></div>
      </div>
      <div className="card row" style={{ justifyContent: "space-between" }}><div><div className="t2">Your friend code</div><div style={{ font: "800 22px Inter", letterSpacing: ".08em" }}>{profile!.friend_code}</div></div><button className="btn g s" onClick={() => void copy()}>Copy</button></div>
      <button className="btn g big" onClick={() => void sb.auth.signOut()}>Log out</button>
    </Sheet>
  );
}
