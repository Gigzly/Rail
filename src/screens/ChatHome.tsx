import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Avatar } from "../components/Avatar";
import { Icon, Logo } from "../components/Icons";
import { Bell, Me, NoticeSheet, Portal, Sheet } from "../components/ui";
import { useRail } from "../store";
import { dayName, sameDay, sb, timeStr } from "../supabase";
import type { RailEvent } from "../types";
import AddClothes from "./AddClothes";
import { AddEvent } from "./Home";
import { ChatLog, takeQueuedAsk, Typing, useAskRail } from "./Messages";
import { OnboardAsk, STEPS, welcome } from "./Onboard";
import Settings from "./Settings";

/** Avatar wearing the outfit for the chosen day, with a tiny day picker. */
let nudged = false;
/** Try-on looks already attempted this session (by look key), so a failure never loops and burns AI credits. */
const triedLooks = new Set<string>();
const lookKeyOf = (photo: string | null | undefined, ev: RailEvent) =>
  `${photo}|${["jacket", "top", "bottom", "shoes"].map((k) => (ev.outfit as Record<string, string | undefined>)[k]).filter(Boolean).join(",")}`;

function OutfitOfTheDay({ onProfile }: { onProfile?: () => void }) {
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
  // AI try-on: the person's own photo wearing this outfit (Lovable AI image model).
  const usePhoto = profile!.avatar_mode === "photo" && !!profile!.photo_url;
  const lookKey = ev ? lookKeyOf(profile!.photo_url, ev) : "";
  const look = ev && ev.look_url && ev.look_key === lookKey ? ev.look_url : null;
  const [styling, setStyling] = useState(false);
  // Style the next 7 days in the background, one look at a time. Each (photo, outfit) is made once and saved;
  // days with the same outfit reuse it for free, and only a changed outfit gets restyled.
  const [autoId, setAutoId] = useState<string | null>(null);
  const todo = usePhoto ? events.filter((e) => e.status !== "errand" && Object.values(e.outfit ?? {}).some(Boolean)
    && new Date(e.starts_at) >= days[0] && new Date(e.starts_at) < new Date(days[6].getTime() + 86400000)
    && !(e.look_url && e.look_key === lookKeyOf(profile!.photo_url, e)) && !triedLooks.has(lookKeyOf(profile!.photo_url, e))) : [];
  const next = todo.sort((a, b) => +new Date(a.starts_at) - +new Date(b.starts_at))[0];
  useEffect(() => {
    if (!next || autoId || styling) return;
    const key = lookKeyOf(profile!.photo_url, next);
    triedLooks.add(key);
    setAutoId(next.id);
    void sb.functions.invoke("rail-tryon", { body: { event_id: next.id } })
      .then(({ error }) => { if (!error) return reload(); })
      .finally(() => setAutoId(null));
  }, [next?.id, next && lookKeyOf(profile!.photo_url, next), autoId, styling]); // eslint-disable-line react-hooks/exhaustive-deps
  const busy = styling || (!!ev && autoId === ev.id);
  const [zoom, setZoom] = useState(false);
  const tryOn = async () => {
    if (!ev || styling) return;
    setStyling(true);
    try {
      const { data, error } = await sb.functions.invoke("rail-tryon", { body: { event_id: ev.id, force: !!look } });
      if (error || !data?.url) {
        let msg = "Try again in a moment.";
        try { msg = (await (error as { context?: Response })?.context?.json())?.error ?? data?.error ?? msg; } catch { /* keep default */ }
        toast("Couldn't style that one", msg);
      } else { await reload(); setZoom(true); }
    } finally { setStyling(false); }
  };
  // You can only log an outfit as worn on the day itself or the day after.
  const canLogWear = !!ev && (() => { const d = new Date(ev.starts_at); d.setHours(0, 0, 0, 0); const t = new Date(); t.setHours(0, 0, 0, 0); const diff = (t.getTime() - d.getTime()) / 86400000; return diff >= 0 && diff <= 1; })();
  // Swipe the outfit card left/right to move between days.
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const moveDay = (dir: 1 | -1) => { const i = days.findIndex((d) => sameDay(d, day)); const n = days[i + dir]; if (n) setSel(n); };
  const dayIdx = days.findIndex((d) => sameDay(d, day));
  const onSwipeEnd = (e: React.TouchEvent) => { const s0 = swipe.current; swipe.current = null; if (!s0) return; const dx = e.changedTouches[0].clientX - s0.x, dy = e.changedTouches[0].clientY - s0.y; if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) moveDay(dx < 0 ? 1 : -1); };
  // The open outfit view moves between days too: swipe, the arrow buttons, or the keyboard arrows.
  useEffect(() => {
    if (!zoom) return;
    const key = (e: KeyboardEvent) => { if (e.key === "ArrowRight") moveDay(1); else if (e.key === "ArrowLeft") moveDay(-1); else if (e.key === "Escape") setZoom(false); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const wore = async () => {
    const ids = pieces.filter((p) => p!.owner === profile!.id).map((p) => p!.id);
    await sb.rpc("rail_mark_worn", { p_items: ids });
    toast("Logged ✓", "Rail learns what you actually wear");
    await reload();
  };

  return (
    <div style={{ padding: "0 14px 10px", flex: "none" }}>
      <div className="card row" onTouchStart={(e) => { swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
        onTouchEnd={onSwipeEnd}
        style={{ gap: 10, padding: 10, alignItems: "stretch", touchAction: "pan-y", background: ev?.status === "gap" ? "var(--warnBg)" : undefined }}>
        <button className="lookBtn" onClick={() => (look || pieces.length ? setZoom(true) : undefined)} aria-label="Open this outfit" style={{ position: "relative", flex: "none" }}>
          {look ? <div className="av photo" style={{ width: 64, height: 100 }}><img src={look} alt="You in this outfit" /></div>
            : <Avatar w={64} h={100} rain={ev?.rain} photo={usePhoto ? profile!.photo_url : null} skin={profile!.skin} hair={profile!.hair} top={o.top} bottom={o.bottom} shoes={o.shoes} jacket={o.jacket} />}
          {busy && <div className="lookBusy"><span className="spin" /></div>}
          {pieces.length > 0 && !busy && <span className="lookTag">Open</span>}
        </button>
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 5 }}>
          <div className="row" style={{ gap: 4 }}>
            {days.map((d) => (
              <button key={d.toISOString()} onClick={() => setSel(d)} aria-label={d.toDateString()}
                style={{ flex: sameDay(d, days[0]) ? 1.7 : 1, minWidth: 0, padding: "4px 0", borderRadius: 9, background: sameDay(d, day) ? "var(--ink)" : "#fff", color: sameDay(d, day) ? "#fff" : "var(--muted)", font: "700 11px Inter", display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
                {sameDay(d, days[0]) ? "Today" : dayName(d).slice(0, 2)}
                <i style={{ width: 5, height: 5, borderRadius: 3, background: dot(d) }} />
              </button>
            ))}
          </div>
          {ev ? <>
            <div className="t1" style={{ fontSize: 14 }}>{ev.title} · {timeStr(ev.starts_at)} <span className="t2">{ev.wx} {ev.temp}°</span></div>
            {ev.status === "gap"
              ? <div className="t2" style={{ color: "var(--warn)", fontWeight: 600 }}>Rain and no jacket. Rail's sorting it below.</div>
              : <div className="t2" style={{ color: "var(--ink)" }}>{pieces.map((p) => p!.name).join(" · ") || "Add clothes so Rail can dress you"}</div>}
            <div className="row" style={{ gap: 6, marginTop: "auto" }}>
              {ev.status === "sorted" && <span className="chip ok" style={{ height: 28 }}>Sorted</span>}
              {pieces.length > 0 && canLogWear && <button className="btn g s" style={{ height: 30 }} onClick={() => void wore()}>Wore it</button>}
              <button className="btn g s" style={{ height: 30 }} onClick={() => void swap()}>Swap</button>
            </div>
          </> : <>
            <div className="t1" style={{ fontSize: 14 }}>Nothing planned</div>
            <button className="btn s" style={{ alignSelf: "flex-start", height: 30, marginTop: "auto" }} onClick={() => setAdding(true)}><Icon name="plus" size={14} />Add a plan</button>
          </>}
        </div>
      </div>
      {adding && <AddEvent onClose={() => setAdding(false)} day={day} />}
      {zoom && <Portal><div className="lightbox" onClick={() => setZoom(false)} style={{ touchAction: "pan-y" }}
        onTouchStart={(e) => { swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }} onTouchEnd={onSwipeEnd}>
        <div className="row" style={{ gap: 10, alignItems: "center" }} onClick={(e) => e.stopPropagation()}>
          <button className="btn g s" aria-label="Previous day" disabled={dayIdx <= 0} onClick={() => moveDay(-1)} style={{ width: 34, height: 34, padding: 0, opacity: dayIdx <= 0 ? 0.3 : 1 }}>‹</button>
          <div style={{ color: "#fff", font: "700 18px Inter", textAlign: "center", minWidth: 0 }}>
            <div style={{ color: "#aaa", font: "600 12px Inter", marginBottom: 2 }}>{dayIdx === 0 ? "Today" : dayName(day)}</div>
            {ev ? <>{ev.title} · {timeStr(ev.starts_at)} <span style={{ color: "#aaa", fontWeight: 500 }}>{ev.wx} {ev.temp}°</span></> : "Nothing planned"}
          </div>
          <button className="btn g s" aria-label="Next day" disabled={dayIdx >= days.length - 1} onClick={() => moveDay(1)} style={{ width: 34, height: 34, padding: 0, opacity: dayIdx >= days.length - 1 ? 0.3 : 1 }}>›</button>
        </div>
        {(look || pieces.length > 0) && <div className="board" onClick={(e) => e.stopPropagation()}>
              <div className="me" style={{ position: "relative" }}>{look ? <img src={look} alt="You in this outfit" /> : usePhoto ? <img src={profile!.photo_url!} alt="You" style={busy ? { filter: "blur(3px) brightness(.7)" } : undefined} /> : <Avatar w={180} h={240} rain={ev?.rain} skin={profile!.skin} hair={profile!.hair} top={o.top} bottom={o.bottom} shoes={o.shoes} jacket={o.jacket} />}
                {busy && <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", gap: 8, alignItems: "center", justifyContent: "center", color: "#fff", font: "600 13px Inter" }}><span className="spin" />Styling you…</div>}</div>
              <div className="bits">{pieces.map((p) => <div key={p!.id} className="bit">{p!.image_url ? <img src={p!.image_url} alt={p!.name} /> : <span style={{ font: "600 11px Inter", padding: 6, textAlign: "center" }}>{p!.name}</span>}</div>)}</div>
            </div>}
        <div style={{ color: "#ddd", font: "500 13px/1.4 Inter", textAlign: "center", maxWidth: 340 }}>{pieces.map((p) => p!.name).join(" · ")}</div>
        <div className="row" style={{ gap: 8 }} onClick={(e) => e.stopPropagation()}>
          <button className="btn g" onClick={() => setZoom(false)}>Close</button>
          {!(look || pieces.length > 0) ? null : usePhoto
            ? (look ? <button className="btn g" disabled={busy} onClick={() => void tryOn()}>{styling ? <span className="spin" /> : "Restyle"}</button>
                    : <button className="btn l" disabled={busy} onClick={() => void tryOn()}>{busy ? <><span className="spin" /> Styling you…</> : "See it on me"}</button>)
            : <button className="btn l" onClick={() => { setZoom(false); onProfile?.(); }}>Add a full-body photo</button>}
        </div>
        {(look || pieces.length > 0) && <div className="note" style={{ color: "#aaa", textAlign: "center" }}>{usePhoto ? (look ? "AI preview made from your photo. Colours and fit are approximate." : "Rail dresses your own photo in these exact clothes with AI (about 15 seconds).") : "Add a full-body photo in Profile → Outfit view and Rail can show every outfit on you."}</div>}
        {dayIdx < days.length - 1 && <div className="note" style={{ color: "#777", textAlign: "center" }}>Swipe for other days</div>}
      </div></Portal>}
    </div>
  );
}

const MENU: [ "wardrobe" | "sell" | "friends", string, string][] = [["wardrobe", "hanger", "My wardrobe"], ["sell", "tag", "Buy & Sell"], ["friends", "users", "Friends"]];

/** Footer menu: My wardrobe · Buy & Sell · Friends · Home → (back to the chat). */
export function MenuFooter({ active, onHome, anim }: { active: string; onHome?: () => void; anim?: "in" | "out" }) {
  const { setTab, setOpenThread, threads, needsYou } = useRail();
  const badge: Record<string, number> = {
    sell: needsYou.filter((a) => a.kind === "offer" || a.kind === "lend").length + threads.filter((t) => t.kind === "buyer" && t.unread).length,
    friends: threads.filter((t) => t.kind === "friend" && t.unread).length,
  };
  return (
    <nav className={"tabbar" + (anim ? " sw-" + anim : "")}>
      {MENU.map(([k, icon, label]) => (
        <button key={k} className={"tab" + (active === k ? " on" : "")} onClick={() => { setOpenThread(null); setTab(k); }} aria-label={label}>
          <Icon name={icon} /><span>{label}</span>{!!badge[k] && <span className="badge">{badge[k]}</span>}
        </button>
      ))}
      <button className={"tab home" + (active === "chat" ? " on" : "")} onClick={() => { setOpenThread(null); setTab("chat"); onHome?.(); }} aria-label="Home">
        <span className="homeIc"><Icon name="home" /><Icon name="arrow" size={16} /></span><span>Home</span>
      </button>
    </nav>
  );
}

export default function ChatHome() {
  const { threads, profile, messages, reload } = useRail();
  const rail = threads.find((t) => t.kind === "rail");
  const { ask, thinking, pending } = useAskRail();
  // Sent from Buy & Sell: ask it here so it shows in order, with the typing dots, through the AI search.
  useEffect(() => { const t = takeQueuedAsk(); if (t) void ask(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [obTyping, setObTyping] = useState(false);
  const [text, setText] = useState("");
  const [phase, setPhase] = useState<"bar" | "toMenu" | "menu" | "toBar">("bar");
  const [bell, setBell] = useState(false);
  const [settings, setSettings] = useState(false);
  const [camera, setCamera] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [hideTop, setHideTop] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);
  const [topH, setTopH] = useState(0);
  const others = threads.filter((t) => t.kind !== "rail" && t.unread).length;
  const onboarding = !!profile && !profile.bootstrapped;
  // Rail messages first: at most every 12 hours (the server decides), suggest something to borrow for the week.
  useEffect(() => { if (onboarding || nudged) return; nudged = true; void sb.functions.invoke("rail-chat", { body: { nudge: true } }).then(({ data }) => { if (data?.suggested) void reload(); }); }, [onboarding]); // eslint-disable-line react-hooks/exhaustive-deps
  const posted = useRef(false);

  useLayoutEffect(() => {
    const el = topRef.current; if (!el) return;
    const ro = new ResizeObserver(() => setTopH(el.offsetHeight));
    ro.observe(el); setTopH(el.offsetHeight);
    return () => ro.disconnect();
  }, []);

  // First open after sign-up: Rail says hello and starts the setup chat.
  useEffect(() => {
    if (!onboarding || posted.current || profile!.onboard_step !== 0) return;
    const has = rail && messages.some((m) => m.thread_id === rail.id);
    if (has) return;
    posted.current = true;
    void sb.rpc("rail_ob", { p_sender: "rail", p_body: welcome(profile!.name) }).then(() => reload());
  }, [onboarding, rail, messages, profile, reload]);

  const openMenu = () => { if (phase !== "bar") return; setPhase("toMenu"); window.setTimeout(() => setPhase("menu"), 200); };
  const closeMenu = () => { if (phase !== "menu") return; setPhase("toBar"); window.setTimeout(() => setPhase("bar"), 200); };
  const step = profile ? STEPS[Math.min(profile.onboard_step, STEPS.length - 1)] : "welcome";

  return (
    <div className="chatWrap">
      <div className={"topbar" + (hideTop ? " hide" : "")} ref={topRef}>
        <div className="hdr">
          <h1><span className="logoTile"><Logo size={18} /></span>Rail</h1>
          <div className="acts">{!onboarding && <button className="ib" aria-label="Fresh start" onClick={() => setClearing(true)}><Icon name="refresh" /></button>}{!onboarding && <Bell onOpen={() => setBell(true)} />}<button onClick={() => setSettings(true)} aria-label="Profile"><Me /></button></div>
        </div>
        {onboarding ? <div className="obProg"><i style={{ width: `${Math.round((profile!.onboard_step / (STEPS.length - 1)) * 100)}%` }} /></div> : profile && <OutfitOfTheDay onProfile={() => setSettings(true)} />}
      </div>
      <div className="satCover" />
      <ChatLog t={rail} onScrollDir={setHideTop} padTop={topH}
        after={<>{pending && <div className="bub mine">{pending}</div>}{(thinking || obTyping) && <Typing />}{onboarding && rail && !obTyping && <OnboardAsk key={step} setTyping={setObTyping} />}</>} />
      {phase === "menu" || phase === "toBar" ? (
        <MenuFooter active="chat" anim={phase === "toBar" ? "out" : "in"} onHome={closeMenu} />
      ) : (
        <form className={"inbar" + (phase === "toMenu" ? " sw-out" : " sw-in")} onSubmit={(e) => { e.preventDefault(); const b = text; setText(""); void ask(b); }}>
          {!onboarding && <button type="button" className="ib" aria-label="Add clothes with camera" onClick={() => setCamera(true)}><Icon name="camera" /></button>}
          <input id="msg" placeholder={onboarding ? "Ask Rail anything…" : "Message Rail…"} value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" enterKeyHint="send" />
          {text.trim() ? <button className="ib dk" type="submit" aria-label="Send"><Icon name="send" /></button>
            : !onboarding && <button type="button" className="ib dk" aria-label="Menu" onClick={openMenu}><Icon name="menu" />{others > 0 && <span className="badge">{others}</span>}</button>}
        </form>
      )}
      {bell && <NoticeSheet onClose={() => setBell(false)} />}
      {clearing && <Sheet onClose={() => setClearing(false)}>
        <b className="h2">Start a fresh chat?</b>
        <div className="t2">Rail starts a new conversation. Your wardrobe, plans, friends and anything waiting for your OK stay as they are.</div>
        <button className="btn big" onClick={() => void (async () => { await sb.rpc("rail_clear_chat"); setClearing(false); await reload(); })()}>Start fresh</button>
        <button className="btn g big" onClick={() => setClearing(false)}>Cancel</button>
      </Sheet>}
      {settings && <Settings onClose={() => setSettings(false)} />}
      {camera && <AddClothes onClose={() => setCamera(false)} />}
    </div>
  );
}
