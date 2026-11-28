import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRail } from "../store";
import { ago, eur, sb } from "../supabase";
import type { Approval, Tab } from "../types";
import { Cloth, ClothSvg } from "./Cloth";
import { Icon, Logo } from "./Icons";

/** Render overlays at the app root so no scrolling area (or iOS Safari layering) can sit on top of them. */
export function Portal({ children }: { children: ReactNode }) {
  const root = typeof document !== "undefined" ? (document.querySelector(".app") as HTMLElement | null) ?? document.body : null;
  return root ? createPortal(children, root) : <>{children}</>;
}

export function Sheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  return (
    <Portal>
      <div className="sheetWrap" onClick={onClose}>
        <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog">
          <div className="grab" />
          {children}
        </div>
      </div>
    </Portal>
  );
}

export function Me({ size = 40 }: { size?: number }) {
  const { profile } = useRail();
  const initials = (profile?.name ?? "?").slice(0, 2).toUpperCase();
  if (profile?.avatar_mode === "photo" && profile.photo_url) return <div className="me" style={{ width: size, height: size, overflow: "hidden" }}><img src={profile.photo_url} alt="Profile" style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "top" }} /></div>;
  return <div className="me" style={{ background: "var(--surf)", color: "var(--ink)", border: "1px solid var(--line)", width: size, height: size }}>{initials}</div>;
}

export function Header({ title, logo, right }: { title: string; logo?: boolean; right?: ReactNode }) {
  return (
    <div className="hdr">
      <h1>{logo && <Logo />}{title}</h1>
      <div className="acts">{right}</div>
    </div>
  );
}

export function Bell({ onOpen }: { onOpen: () => void }) {
  const { unreadNotices } = useRail();
  return (
    <button className="ib" onClick={onOpen} aria-label="Notifications">
      <Icon name="bell" />
      {unreadNotices > 0 && <span className="badge">{unreadNotices}</span>}
    </button>
  );
}

export function Toasts() {
  const { toasts } = useRail();
  return (
    <div className="toastBox" aria-live="polite">
      {toasts.map((t) => (
        <div className="toast" key={t.id}>
          <i><Logo size={18} /></i>
          <div><div className="t1" style={{ color: "#fff", fontSize: 14 }}>{t.title}</div>{t.body && <div className="t2" style={{ color: "#bbb" }}>{t.body}</div>}</div>
        </div>
      ))}
    </div>
  );
}

export function NoticeSheet({ onClose }: { onClose: () => void }) {
  const { notices, setTab, reload } = useRail();
  const markRead = async () => { await sb.from("notifications").update({ read: true }).eq("read", false); await reload(); };
  return (
    <Sheet onClose={() => { void markRead(); onClose(); }}>
      <div className="sec"><b>Notifications</b><button className="t2" onClick={() => void markRead()}>Mark all read</button></div>
      {notices.length === 0 && <div className="empty">Nothing yet. Rail will tell you when something happens.</div>}
      <div>
        {notices.map((n) => (
          <button key={n.id} className="li" style={{ width: "100%", textAlign: "left" }}
            onClick={() => { const l = n.link ?? "chat"; setTab((["wardrobe", "sell", "friends"].includes(l) ? l : "chat") as Tab); void markRead(); onClose(); }}>
            <div className="ib" style={{ background: n.kind === "needs_you" ? "var(--warnBg)" : n.kind === "done" ? "var(--okBg)" : "var(--surf)" }}><Logo size={18} /></div>
            <div style={{ flex: 1, minWidth: 0 }}><div className="t1" style={{ fontWeight: n.read ? 600 : 800 }}>{n.title}</div><div className="t2">{n.body}</div></div>
            <span className="t2" style={{ fontSize: 12 }}>{ago(n.created_at)}</span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}

/** One-tap approval card: the person approves, Rail does the work. */
export function ApprovalCard({ a }: { a: Approval }) {
  const { respond, itemById } = useRail();
  const [busy, setBusy] = useState<string | null>(null);
  const go = async (d: string) => { setBusy(d); await respond(a.id, d); setBusy(null); };
  const p = a.payload;
  const item = itemById(p.item_id);
  let thumb: ReactNode = <Logo size={28} />;
  let primary: [string, string] = ["Approve", "approve"];
  let secondary: [string, string] | null = ["No", "decline"];
  let warn = false;
  if (a.kind === "borrow") { thumb = item ? <Cloth item={item} /> : <ClothSvg type="rain" color={p.item_color ?? "#22324f"} />; primary = [`Ask ${p.lender_name}`, "approve"]; secondary = p.alt_price ? [`Buy ${eur(p.alt_price)}`, "buy"] : null; warn = true; }
  if (a.kind === "buy") { thumb = <ClothSvg type="rain" color="#22324f" />; primary = [`Buy ${eur(p.price)}`, "approve"]; }
  if (a.kind === "sell_batch") { thumb = <ClothSvg type="jeans" color="#7ea0c4" />; primary = ["Sell for me", "approve"]; secondary = ["Keep", "decline"]; }
  if (a.kind === "offer") { thumb = <ClothSvg type="tee" color="#888" />; primary = [`Accept ${eur(p.amount)}`, "approve"]; secondary = ["Decline", "decline"]; }
  if (a.kind === "lend") { primary = ["Lend it", "approve"]; }
  return (
    <div className="wcard" style={{ display: "flex", flexDirection: "column", gap: 12, ...(warn ? { background: "var(--warnBg)", borderColor: "#FCD9A8" } : {}) }}>
      <div className="row">
        <div className="th" style={{ background: warn ? "#fff" : undefined }}>{thumb}</div>
        <div style={{ flex: 1, minWidth: 0 }}><div className="t1">{a.title}</div><div className="t2">{a.body}</div></div>
      </div>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn s" style={{ flex: 1.4 }} disabled={!!busy} onClick={() => void go(primary[1])}>{busy === primary[1] ? <span className="spin" /> : primary[0]}</button>
        {secondary && <button className="btn g s" style={{ flex: 1 }} disabled={!!busy} onClick={() => void go(secondary![1])}>{busy === secondary[1] ? <span className="spin" /> : secondary[0]}</button>}
      </div>
    </div>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button className={"tg" + (on ? " on" : "")} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}><i /></button>;
}
