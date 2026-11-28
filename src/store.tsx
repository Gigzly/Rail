import { tidyPhotos } from "./jobs";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { sb } from "./supabase";
import type { Approval, BorrowRequest, Item, Listing, Message, Notice, Offer, Profile, Purchase, RailEvent, Tab, Thread } from "./types";

type Toast = { id: number; title: string; body?: string };
type Data = {
  uid: string;
  profile: Profile | null; friends: Profile[]; items: Item[]; friendItems: Item[]; events: RailEvent[]; approvals: Approval[];
  borrows: BorrowRequest[]; listings: Listing[]; offers: Offer[]; purchases: Purchase[]; threads: Thread[]; messages: Message[]; notices: Notice[];
};
type Ctx = Data & {
  loaded: boolean; reload: () => Promise<void>; tab: Tab; setTab: (t: Tab) => void;
  toasts: Toast[]; toast: (title: string, body?: string) => void;
  respond: (approvalId: string, decision: string) => Promise<void>;
  openThread: string | null; setOpenThread: (id: string | null) => void;
  itemById: (id?: string | null) => Item | null; personById: (id?: string | null) => Profile | null;
  needsYou: Approval[]; unreadMsgs: number; unreadNotices: number;
};
const C = createContext<Ctx>(null as unknown as Ctx);
export const useRail = () => useContext(C);

const empty = (uid: string): Data => ({ uid, profile: null, friends: [], items: [], friendItems: [], events: [], approvals: [], borrows: [], listings: [], offers: [], purchases: [], threads: [], messages: [], notices: [] });

export function systemNotify(title: string, body?: string) {
  try {
    if (typeof Notification === "undefined" || Notification.permission !== "granted" || document.visibilityState === "visible") return;
    void navigator.serviceWorker?.getRegistration().then((r) => {
      if (r) void r.showNotification(title, { body, icon: "/icon.svg", tag: title });
      else new Notification(title, { body });
    });
  } catch { /* notifications unsupported */ }
}

export function RailProvider({ uid, children }: { uid: string; children: ReactNode }) {
  const [d, setD] = useState<Data>(empty(uid));
  const [loaded, setLoaded] = useState(false);
  const [tab, setTabRaw] = useState<Tab>(() => { try { const v = sessionStorage.getItem("rail-tab") as Tab; return ["chat", "wardrobe", "sell", "friends"].includes(v) ? v : "chat"; } catch { return "chat"; } });
  const setTab = useCallback((t: Tab) => { setTabRaw(t); try { sessionStorage.setItem("rail-tab", t); } catch { /* storage blocked */ } }, []);
  const [openThread, setOpenThread] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seenNotices = useRef<Set<string> | null>(null);
  const tabRef = useRef<Tab>("chat");
  const timer = useRef<number | undefined>();

  const toast = useCallback((title: string, body?: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-1), { id, title, body }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
  }, []);

  const reload = useCallback(async () => {
    const [pr, fr, it, ev, ap, br, ls, of, pu, th, ms, no] = await Promise.all([
      sb.from("profiles").select("*").eq("id", uid).maybeSingle(),
      sb.from("profiles").select("*").neq("id", uid).order("name"),
      sb.from("items").select("*").order("created_at", { ascending: false }),
      sb.from("events").select("*").gte("starts_at", new Date(Date.now() - 86400000).toISOString()).order("starts_at"),
      sb.from("approvals").select("*").order("created_at", { ascending: false }).limit(80),
      sb.from("borrow_requests").select("*").order("created_at", { ascending: false }),
      sb.from("listings").select("*").order("created_at", { ascending: false }),
      sb.from("offers").select("*").order("created_at", { ascending: false }),
      sb.from("purchases").select("*").order("created_at", { ascending: false }),
      sb.from("threads").select("*").order("updated_at", { ascending: false }),
      sb.from("messages").select("*").order("created_at").limit(600),
      sb.from("notifications").select("*").order("created_at", { ascending: false }).limit(50),
    ]);
    const items = (it.data ?? []) as Item[];
    // Items still waiting for a clean photo (e.g. from a scan that finished while the app was closed).
    if (items.some((i) => i.owner === uid && i.photo_source && !i.image_url)) tidyPhotos();
    const notices = (no.data ?? []) as Notice[];
    if (seenNotices.current) {
      for (const n of notices) if (!seenNotices.current.has(n.id)) { if (tabRef.current !== "chat") toast(n.title, n.body); systemNotify(n.title, n.body); }
    }
    seenNotices.current = new Set(notices.map((n) => n.id));
    setD({
      uid, profile: (pr.data as Profile) ?? null, friends: (fr.data ?? []) as Profile[],
      items: items.filter((i) => i.owner === uid), friendItems: items.filter((i) => i.owner !== uid),
      events: (ev.data ?? []) as RailEvent[], approvals: (ap.data ?? []) as Approval[], borrows: (br.data ?? []) as BorrowRequest[],
      listings: (ls.data ?? []) as Listing[], offers: (of.data ?? []) as Offer[], purchases: (pu.data ?? []) as Purchase[],
      threads: (th.data ?? []) as Thread[], messages: (ms.data ?? []) as Message[], notices,
    });
    setLoaded(true);
  }, [uid, toast]);

  const soon = useCallback(() => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => { void reload(); }, 250); }, [reload]);

  useEffect(() => {
    void reload();
    const ch = sb.channel("rail-" + uid);
    for (const t of ["notifications", "messages", "approvals", "threads", "events", "items", "listings", "offers", "purchases", "borrow_requests", "profiles"])
      ch.on("postgres_changes", { event: "*", schema: "public", table: t }, soon);
    ch.subscribe();
    // keep the agent moving while the app is open (the server also runs it every 10s)
    const tick = window.setInterval(() => { void sb.auth.getSession().then(({ data }) => { if (data.session) void sb.rpc("rail_tick", {}).then(soon); }); }, 8000);
    const poll = window.setInterval(soon, 15000);
    const vis = () => document.visibilityState === "visible" && soon();
    document.addEventListener("visibilitychange", vis);
    return () => { void sb.removeChannel(ch); window.clearInterval(tick); window.clearInterval(poll); document.removeEventListener("visibilitychange", vis); };
  }, [uid, reload, soon]);

  const respond = useCallback(async (approvalId: string, decision: string) => {
    const { error } = await sb.rpc("rail_respond", { p_approval: approvalId, p_decision: decision });
    if (error) toast("Couldn't do that", error.message);
    await reload();
  }, [reload, toast]);

  tabRef.current = tab;
  const value = useMemo<Ctx>(() => {
    const all = [...d.items, ...d.friendItems];
    return {
      ...d, loaded, reload, tab, setTab, toasts, toast, respond, openThread, setOpenThread,
      itemById: (id) => (id ? all.find((i) => i.id === id) ?? null : null),
      personById: (id) => (id ? (id === uid ? d.profile : d.friends.find((f) => f.id === id) ?? null) : null),
      needsYou: d.approvals.filter((a) => a.status === "pending"),
      unreadMsgs: d.threads.reduce((s, t) => s + t.unread, 0),
      unreadNotices: d.notices.filter((n) => !n.read).length,
    };
  }, [d, loaded, reload, tab, toasts, toast, respond, openThread, uid]);

  return <C.Provider value={value}>{children}</C.Provider>;
}
