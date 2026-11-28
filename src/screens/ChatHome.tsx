import { useMemo, useState } from "react";
import { Avatar } from "../components/Avatar";
import { Icon, Logo } from "../components/Icons";
import { Bell, Me, NoticeSheet } from "../components/ui";
import { useRail } from "../store";
import { dayName, sameDay, sb, timeStr } from "../supabase";
import type { RailEvent } from "../types";
import AddClothes from "./AddClothes";
import { AddEvent } from "./Home";
import { ChatLog, useSend } from "./Messages";
import Settings from "./Settings";

/** Avatar wearing the outfit for the chosen day, with a tiny day picker. */
function OutfitOfTheDay() {
  const { events, profile, items, itemById, toast, reload } = useRail();
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + i); return d; }), []);
  const firstWithPlan = days.find((d) => events.some((e) => e.status !== "errand" && sameDay(new Date(e.starts_at), d))) ?? days[0];
  const [sel, setSel] = useState<Date | null>(null);
  const day = sel ?? firstWithPlan;
  const [adding, setAdding] = useState(false);
  const ev: RailEvent | undefined = events.find((e) => e.status !== "errand" && sameDay(new Date(e.starts_at), day));
  const o = ev ? { top: itemById(ev.outfit.top), bottom: itemById(ev.outfit.bottom), shoes: itemById(ev.outfit.shoes), jacket: itemById(ev.outfit.jacket) } : { top: null, bottom: null, shoes: null, jacket: null };
  const pieces = [o.top, o.bottom, o.shoes, o.jacket].filter(Boolean);
  const dot = (d: Date) => { const es = events.filter((e) => e.status !== "errand" && sameDay(new Date(e.starts_at), d)); return es.some((e) => e.status === "gap") ? "var(--warn)" : es.length ? "var(--ok)" : "transparent"; };

  const swap = async () => {
    if (!ev) return;
    const next = (cat: string, cur?: string) => {
      const opts = items.filter((i) => i.owner === profile!.id && i.status === "owned" && i.category === cat);
      if (opts.length < 2) return cur;
      const k = opts.findIndex((i) => i.id === cur);
      return opts[(k + 1) % opts.length].id;
    };
    const outfit = { ...ev.outfit, top: next("top", ev.outfit.top), bottom: next("bottom", ev.outfit.bottom) };
    if (outfit.top === ev.outfit.top && outfit.bottom === ev.outfit.bottom) { toast("Nothing to swap yet", "Add more clothes and Rail will mix it up"); return; }
    await sb.from("events").update({ outfit }).eq("id", ev.id);
    await reload();
  };
  const wore = async () => {
    const ids = pieces.filter((p) => p!.owner === profile!.id).map((p) => p!.id);
    await sb.rpc("rail_mark_worn", { p_items: ids });
    toast("Logged ✓", "Rail learns what you actually wear");
    await reload();
  };

  return (
    <div style={{ padding: "0 14px 10px", flex: "none" }}>
      <div className="card row" style={{ gap: 12, padding: 12, alignItems: "stretch", background: ev?.status === "gap" ? "var(--warnBg)" : undefined }}>
        <Avatar w={78} h={124} rain={ev?.rain} skin={profile!.skin} hair={profile!.hair} top={o.top} bottom={o.bottom} shoes={o.shoes} jacket={o.jacket} />
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 5 }}>
          <div className="row" style={{ gap: 4 }}>
            {days.map((d) => (
              <button key={d.toISOString()} onClick={() => setSel(d)} aria-label={d.toDateString()}
                style={{ flex: 1, padding: "4px 0", borderRadius: 9, background: sameDay(d, day) ? "var(--ink)" : "#fff", color: sameDay(d, day) ? "#fff" : "var(--muted)", font: "700 11px Inter", display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
                {sameDay(d, days[0]) ? "Today" : dayName(d).slice(0, 2)}
                <i style={{ width: 5, height: 5, borderRadius: 3, background: dot(d) }} />
              </button>
            ))}
          </div>
          {ev ? <>
            <div className="t1" style={{ fontSize: 14 }}>{ev.title} · {timeStr(ev.starts_at)} <span className="t2">{ev.wx} {ev.temp}°</span></div>
            {ev.status === "gap"
              ? <div className="t2" style={{ color: "var(--warn)", fontWeight: 600 }}>Rain and no jacket. Rail's sorting it below 👇</div>
              : <div className="t2" style={{ color: "var(--ink)" }}>{pieces.map((p) => p!.name).join(" · ") || "Add clothes so Rail can dress you"}</div>}
            <div className="row" style={{ gap: 6, marginTop: "auto" }}>
              {ev.status === "sorted" && <span className="chip ok" style={{ height: 28 }}>✓ Sorted</span>}
              {pieces.length > 0 && <button className="btn g s" style={{ height: 30 }} onClick={() => void wore()}>Wore it</button>}
              <button className="btn g s" style={{ height: 30 }} onClick={() => void swap()}>Swap</button>
            </div>
          </> : <>
            <div className="t1" style={{ fontSize: 14 }}>Nothing planned</div>
            <button className="btn s" style={{ alignSelf: "flex-start", height: 30, marginTop: "auto" }} onClick={() => setAdding(true)}><Icon name="plus" size={14} />Add a plan</button>
          </>}
        </div>
      </div>
      {adding && <AddEvent onClose={() => setAdding(false)} day={day} />}
    </div>
  );
}

const MENU: [ "wardrobe" | "sell" | "friends", string, string][] = [["wardrobe", "hanger", "My wardrobe"], ["sell", "tag", "Buy & Sell"], ["friends", "users", "Friends"]];

/** Footer menu: My wardrobe · Buy & Sell · Friends · Home → (back to the chat). */
export function MenuFooter({ active, onHome }: { active: string; onHome?: () => void }) {
  const { setTab, setOpenThread, threads, needsYou } = useRail();
  const badge: Record<string, number> = {
    sell: needsYou.filter((a) => a.kind === "offer" || a.kind === "lend").length + threads.filter((t) => t.kind === "buyer" && t.unread).length,
    friends: threads.filter((t) => t.kind === "friend" && t.unread).length,
  };
  return (
    <nav className="tabbar menuUp">
      {MENU.map(([k, icon, label]) => (
        <button key={k} className={"tab" + (active === k ? " on" : "")} onClick={() => { setOpenThread(null); setTab(k); }} aria-label={label}>
          <Icon name={icon} /><span>{label}</span>{!!badge[k] && <span className="badge">{badge[k]}</span>}
        </button>
      ))}
      <button className={"tab" + (active === "chat" ? " on" : "")} onClick={() => { setOpenThread(null); setTab("chat"); onHome?.(); }} aria-label="Home">
        <span style={{ display: "flex", alignItems: "center" }}><Icon name="home" /><Icon name="arrow" size={18} /></span><span>Home</span>
      </button>
    </nav>
  );
}

export default function ChatHome() {
  const { threads, profile } = useRail();
  const rail = threads.find((t) => t.kind === "rail");
  const send = useSend(rail);
  const [text, setText] = useState("");
  const [menu, setMenu] = useState(false);
  const [bell, setBell] = useState(false);
  const [settings, setSettings] = useState(false);
  const [camera, setCamera] = useState(false);
  const [hideTop, setHideTop] = useState(false);
  const others = threads.filter((t) => t.kind !== "rail" && t.unread).length;

  return (
    <>
      <div className={"topbar" + (hideTop ? " hide" : "")}>
      <div className="hdr" style={{ paddingBottom: 10 }}>
        <h1><Logo />Rail</h1>
        <div className="acts"><Bell onOpen={() => setBell(true)} /><button onClick={() => setSettings(true)} aria-label="Settings"><Me /></button></div>
      </div>
      {profile && <OutfitOfTheDay />}
      </div>
      {rail ? <ChatLog t={rail} onScrollDir={setHideTop} /> : <div className="chat" />}
      {menu ? (
        <MenuFooter active="chat" onHome={() => setMenu(false)} />
      ) : (
        <form className="inbar slideIn" onSubmit={(e) => { e.preventDefault(); const b = text; setText(""); void send(b); }}>
          <button type="button" className="ib" aria-label="Add clothes with camera" onClick={() => setCamera(true)}><Icon name="camera" /></button>
          <input id="msg" placeholder="Tell Rail what you need…" value={text} onChange={(e) => setText(e.target.value)} />
          {text.trim() && <button className="ib l" type="submit" aria-label="Send"><Icon name="send" /></button>}
          <button type="button" className="ib dk" aria-label="Menu" onClick={() => setMenu(true)}><Icon name="menu" />{others > 0 && <span className="badge">{others}</span>}</button>
        </form>
      )}
      {bell && <NoticeSheet onClose={() => setBell(false)} />}
      {settings && <Settings onClose={() => setSettings(false)} />}
      {camera && <AddClothes onClose={() => setCamera(false)} />}
    </>
  );
}
