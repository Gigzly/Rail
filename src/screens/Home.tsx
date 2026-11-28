import { useMemo, useState } from "react";
import { Avatar } from "../components/Avatar";
import { Cloth } from "../components/Cloth";
import { Icon } from "../components/Icons";
import { ApprovalCard, Bell, Header, Me, NoticeSheet, Sheet, Toggle } from "../components/ui";
import { useRail } from "../store";
import { dayName, sameDay, sb, timeStr } from "../supabase";
import type { RailEvent } from "../types";
import Settings from "./Settings";

export function useOutfit(ev: RailEvent | undefined) {
  const { itemById } = useRail();
  if (!ev) return { top: null, bottom: null, shoes: null, jacket: null };
  return { top: itemById(ev.outfit.top), bottom: itemById(ev.outfit.bottom), shoes: itemById(ev.outfit.shoes), jacket: itemById(ev.outfit.jacket) };
}

function EventCard({ ev }: { ev: RailEvent }) {
  const { profile, setTab, toast, reload } = useRail();
  const o = useOutfit(ev);
  const pieces = [o.top, o.bottom, o.shoes, o.jacket].filter(Boolean);
  const wore = async () => {
    const ids = pieces.filter((p) => p!.owner === profile!.id).map((p) => p!.id);
    await sb.rpc("rail_mark_worn", { p_items: ids });
    toast("Logged ✓", "Rail uses this to know what you actually wear");
    await reload();
  };
  const { items } = useRail();
  const replan = async () => {
    const next = (cat: string, cur?: string) => {
      const opts = items.filter((i) => i.owner === profile!.id && i.status === "owned" && i.category === cat);
      if (opts.length < 2) return cur;
      const k = opts.findIndex((i) => i.id === cur);
      return opts[(k + 1) % opts.length].id;
    };
    const outfit = { ...ev.outfit, top: next("top", ev.outfit.top), bottom: next("bottom", ev.outfit.bottom) };
    if (outfit.top === ev.outfit.top && outfit.bottom === ev.outfit.bottom) { toast("Nothing to swap yet", "Add more clothes and Rail will mix it up"); return; }
    await sb.from("events").update({ outfit }).eq("id", ev.id);
    toast("Swapped ✓");
    await reload();
  };
  return (
    <div className="card row" style={{ gap: 14, alignItems: "stretch", padding: 14, background: ev.status === "gap" ? "var(--warnBg)" : undefined }}>
      <Avatar w={104} h={164} rain={ev.rain} skin={profile!.skin} hair={profile!.hair} top={o.top} bottom={o.bottom} shoes={o.shoes} jacket={o.jacket} />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 7, minWidth: 0 }}>
        <div className="lbl">{dayName(ev.starts_at)} {timeStr(ev.starts_at)} · {ev.title}</div>
        <span className={"chip " + (ev.rain ? "warn" : "")} style={{ alignSelf: "flex-start", background: ev.rain ? undefined : "#fff" }}>{ev.wx} {ev.temp}°{ev.rain ? " · rain" : ""}</span>
        {ev.status === "gap"
          ? <div className="t2" style={{ color: "var(--warn)", fontWeight: 600 }}>No jacket goes with this. Rail sent you a fix below.</div>
          : <div className="t2" style={{ color: "var(--ink)" }}>{pieces.map((p) => p!.name).join(" · ") || "Add clothes so Rail can plan this"}</div>}
        {ev.status === "sorted" && <span className="chip ok" style={{ alignSelf: "flex-start" }}>✓ Sorted by Rail</span>}
        <div className="row" style={{ gap: 8, marginTop: "auto" }}>
          {pieces.length > 0 && <button className="btn g s" onClick={() => void wore()}>Wore it</button>}
          <button className="btn g s" onClick={() => void replan()}>Swap</button>
          {pieces.length === 0 && <button className="btn s" onClick={() => setTab("wardrobe")}>Add clothes</button>}
        </div>
      </div>
    </div>
  );
}

export function AddEvent({ onClose, day }: { onClose: () => void; day: Date }) {
  const { profile, reload, toast } = useRail();
  const [title, setTitle] = useState("");
  const pad = (n: number) => String(n).padStart(2, "0");
  const [date, setDate] = useState(`${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`);
  const [time, setTime] = useState("19:00");
  const [rain, setRain] = useState(false);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!title.trim()) return;
    const starts = new Date(`${date}T${time || "19:00"}`);
    if (!date || isNaN(starts.getTime())) { toast("Pick a day", "Choose when it's on"); return; }
    if (starts.getTime() < Date.now() - 3600000) { toast("That's in the past", "Pick today or later"); return; }
    if (starts.getTime() > Date.now() + 7 * 86400000) toast("Added for later", "Rail plans outfits for the next 7 days");
    setBusy(true);
    const { error } = await sb.from("events").insert({ owner: profile!.id, title: title.trim(), starts_at: starts.toISOString(), rain, temp: rain ? 8 : 11, wx: rain ? "🌧️" : "☁️", kind: "casual" });
    if (error) { toast("Couldn't add it", error.message); setBusy(false); return; }
    await sb.rpc("rail_plan_week");
    await reload();
    toast("Added ✓", "Rail planned an outfit for it");
    onClose();
  };
  return (
    <Sheet onClose={onClose}>
      <b style={{ font: "800 20px Inter" }}>Add to your week</b>
      <label className="field"><span>What's on?</span><input className="inp" id="ev-title" placeholder="e.g. Dinner with Aoife" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <div className="row"><label className="field" style={{ flex: 1 }}><span>Day</span><input className="inp" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="field" style={{ width: 130 }}><span>Time</span><input className="inp" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label></div>
      <div className="row" style={{ justifyContent: "space-between" }}><div><div className="t1">Rain forecast</div><div className="t2">Sample weather in this prototype</div></div><Toggle on={rain} onChange={setRain} label="Rain" /></div>
      <button className="btn big" disabled={busy || !title.trim()} onClick={() => void save()}>{busy ? <span className="spin" /> : "Add + plan outfit"}</button>
    </Sheet>
  );
}

export default function Home() {
  const { events, needsYou, profile, itemById } = useRail();
  const [sel, setSel] = useState(() => new Date());
  const [bell, setBell] = useState(false);
  const [settings, setSettings] = useState(false);
  const [adding, setAdding] = useState(false);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + i); return d; }), []);
  const dayEvents = (d: Date) => events.filter((e) => sameDay(new Date(e.starts_at), d));
  const selEvents = dayEvents(sel);
  const outfitEvents = selEvents.filter((e) => e.status !== "errand");
  const errands = selEvents.filter((e) => e.status === "errand");
  const upcoming = events.filter((e) => e.status !== "errand" && new Date(e.starts_at) > new Date(sel.getTime() + 86400000 - 1)).slice(0, 4);
  const homeNeeds = needsYou.filter((a) => a.kind !== "offer");
  const dot = (d: Date) => { const es = dayEvents(d); if (es.some((e) => e.status === "gap")) return "dot-gap"; if (es.some((e) => e.status !== "errand")) return "dot-ready"; if (es.length) return "dot-errand"; return ""; };

  return (
    <>
      <Header title="Rail" logo right={<><Bell onOpen={() => setBell(true)} /><button onClick={() => setSettings(true)} aria-label="Settings"><Me /></button></>} />
      <div className="scroll">
        <div className="wk">
          {days.map((d) => (
            <button key={d.toISOString()} className={sameDay(d, sel) ? "on" : ""} onClick={() => setSel(d)}>
              {dayName(d)}<b>{d.getDate()}</b><i className={dot(d)} />
            </button>
          ))}
        </div>
        {outfitEvents.length === 0 && (
          <div className="card row" style={{ justifyContent: "space-between" }}>
            <div><div className="t1">Nothing on {sameDay(sel, new Date()) ? "today" : dayName(sel)}</div><div className="t2">Add a plan and Rail picks the outfit</div></div>
            <button className="btn s" onClick={() => setAdding(true)}><Icon name="plus" size={16} />Add</button>
          </div>
        )}
        {outfitEvents.map((ev) => <EventCard key={ev.id} ev={ev} />)}
        {errands.map((e) => <div key={e.id} className="wcard row"><div className="ib" style={{ background: "#EFF6FF", color: "#3B82F6" }}><Icon name="cal" /></div><div style={{ flex: 1 }}><div className="t1">{e.title}</div><div className="t2">{timeStr(e.starts_at)} · added by Rail</div></div></div>)}

        <div className="sec"><b>Needs you</b><span>{homeNeeds.length || "All clear"}</span></div>
        {homeNeeds.length === 0 && <div className="card t2" style={{ textAlign: "center" }}>Nothing needs you. Rail's handling the rest 👌</div>}
        {homeNeeds.map((a) => <ApprovalCard key={a.id} a={a} />)}

        <div className="sec"><b>Coming up</b><button className="t2" onClick={() => setAdding(true)} style={{ fontWeight: 600 }}>+ Add plan</button></div>
        {upcoming.map((e) => {
          const o = [e.outfit.top, e.outfit.bottom, e.outfit.shoes, e.outfit.jacket].map(itemById).filter(Boolean);
          return (
            <button key={e.id} className="day" style={{ textAlign: "left", background: e.status === "gap" ? "var(--warnBg)" : undefined }} onClick={() => { const d = new Date(e.starts_at); d.setHours(0, 0, 0, 0); setSel(d); }}>
              <div className="d">{dayName(e.starts_at)}<small>{timeStr(e.starts_at)}</small></div>
              <div style={{ flex: 1, minWidth: 0 }}><div className="t1">{e.title}</div><div className="t2" style={e.status === "gap" ? { color: "var(--warn)" } : {}}>{e.wx} {e.temp}°{e.status === "gap" ? " · needs a jacket" : ""}</div></div>
              <div className="fit">{o.slice(0, 3).map((i) => <Cloth key={i!.id} item={{ ...i!, image_url: null }} />)}</div>
              <span style={{ color: e.status === "gap" ? "var(--warn)" : "var(--ok)", font: "700 13px Inter" }}>{e.status === "gap" ? "!" : "✓"}</span>
            </button>
          );
        })}
        {profile && <div className="t2" style={{ textAlign: "center", fontSize: 12 }}>{profile.calendar_google ? "Events from your Google Calendar. Weather is sample data in this prototype." : "Weather and calendar are sample data in this prototype."}</div>}
      </div>
      {bell && <NoticeSheet onClose={() => setBell(false)} />}
      {settings && <Settings onClose={() => setSettings(false)} />}
      {adding && <AddEvent onClose={() => setAdding(false)} day={sel} />}
    </>
  );
}
