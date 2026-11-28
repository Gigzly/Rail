import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon, Logo } from "../components/Icons";
import { PersonPic } from "../components/ui";
import { useRail } from "../store";
import { ago, sb, timeStr } from "../supabase";
import { openManualAdd } from "../manualAdd";
import type { MessageAction, Thread } from "../types";

export function Pic({ t, size = 48 }: { t: Thread; size?: number }) {
  const { personById } = useRail();
  const st = { width: size, height: size };
  if (t.kind === "rail") return <div className="pp" style={{ ...st, background: "var(--accent)" }}><Logo size={size / 2} /></div>;
  if (t.kind === "buyer") return <div className="pp" style={{ ...st, background: "var(--vinBg)", color: "var(--vin)" }}>{t.title.slice(0, 2).toUpperCase()}</div>;
  const p = personById(t.peer_id);
  return <PersonPic p={p ?? { name: t.title }} size={size} />;
}

/** The conversation itself, with Rail's tap-to-approve buttons. */
export function Typing() {
  return <div className="bub typing" aria-label="Rail is typing"><i /><i /><i /></div>;
}

/** Message text, or a photo when the body is "[img]<url> caption". */
function Body({ text }: { text: string }) {
  const m = text.match(/^\[img\](\S+)\s?([\s\S]*)$/);
  if (!m) return <>{text}</>;
  return <><img className="bubImg" src={m[1]} alt="" />{m[2] && <div style={{ marginTop: 6 }}>{m[2]}</div>}</>;
}

export function ChatLog({ t, onScrollDir, after, padTop }: { t: Thread | undefined; onScrollDir?: (down: boolean) => void; after?: ReactNode; padTop?: number }) {
  const { messages, approvals, respond, reload } = useRail();
  const [busy, setBusy] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const stick = useRef(true); // follow new messages only while the reader is at the bottom
  const last = useRef({ y: 0, h: 0, ch: 0 });
  const auto = useRef(0);
  const toBottom = () => { const el = box.current; if (!el) return; auto.current = Date.now() + 120; el.scrollTop = el.scrollHeight; };
  const onScroll = () => {
    const el = box.current!; const y = el.scrollTop, h = el.scrollHeight, ch = el.clientHeight;
    const prev = last.current; last.current = { y, h, ch };
    if (h !== prev.h || ch !== prev.ch || Date.now() < auto.current) return; // layout change or our own scroll, not the user
    stick.current = h - ch - y < 80;
    if (!onScrollDir) return;
    if (y < 8) { onScrollDir(false); return; }
    const dy = y - prev.y;
    if (Math.abs(dy) >= 6) onScrollDir(dy > 0);
  };
  const msgs = t ? messages.filter((m) => m.thread_id === t.id) : [];
  const lastMine = msgs.length > 0 && msgs[msgs.length - 1].sender === "me";
  // Keep pinned to the bottom when content or the viewport (keyboard, header) changes size.
  useEffect(() => {
    const el = box.current, c = inner.current; if (!el || !c) return;
    const ro = new ResizeObserver(() => { if (stick.current) toBottom(); last.current = { y: el.scrollTop, h: el.scrollHeight, ch: el.clientHeight }; });
    ro.observe(el); ro.observe(c);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { if (lastMine) stick.current = true; if (stick.current) toBottom(); }, [msgs.length, lastMine, padTop]);
  useEffect(() => { if (t?.unread) void sb.rpc("rail_read_thread", { p_thread: t.id }).then(() => reload()); }, [t?.id, t?.unread, reload]);
  const tap = async (approval: string, decision: string) => { setBusy(approval + decision); await respond(approval, decision); setBusy(null); };
  const peerLabel = !t ? "" : t.kind === "buyer" ? t.title.split(" · ")[0] : t.title;
  return (
    <div className="chat" ref={box} onScroll={onScroll} style={padTop ? { paddingTop: padTop + 10 } : undefined}>
      <div className="chatIn" ref={inner}>
      {msgs.map((m) => {
        const mine = m.sender === "me";
        const onBehalf = m.sender === "rail" && t!.kind !== "rail";
        return (
          <div key={m.id} style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: mine || onBehalf ? "flex-end" : "flex-start" }}>
            {onBehalf && <div className="who">Rail · on your behalf</div>}
            {m.sender === "peer" && t!.kind !== "rail" && <div className="who">{peerLabel}</div>}
            <div className={"bub" + (mine ? " mine" : "") + (onBehalf ? " onbehalf" : "")} style={onBehalf ? { alignSelf: "flex-end" } : undefined}>
              <Body text={m.body} /><small>{timeStr(m.created_at)}</small>
            </div>
            {m.actions && m.actions.some((a) => a.open === "add_manual") && (
              <div className="qr">
                {m.actions.filter((a) => a.open === "add_manual").map((a, i) => <button key={i} className="p" onClick={() => openManualAdd()}>{a.label}</button>)}
              </div>
            )}
            {m.actions && m.actions.some((a) => a.approval_id) && (() => {
              const acts = m.actions!.filter((a): a is MessageAction & { approval_id: string; decision: string } => !!a.approval_id);
              const ap = approvals.find((a) => a.id === acts[0].approval_id);
              const done = !ap || ap.status !== "pending";
              return (
                <div className="qr">
                  {acts.map((a, i) => (
                    <button key={i} className={i === 0 ? "p" : ""} disabled={done || !!busy} onClick={() => void tap(a.approval_id, a.decision)}>
                      {busy === a.approval_id + a.decision ? "…" : a.label}
                    </button>
                  ))}
                  {done && ap && <span className="t2" style={{ alignSelf: "center", fontSize: 12 }}>{ap.status === "declined" ? "Declined" : "Done"}</span>}
                </div>
              );
            })()}
          </div>
        );
      })}
      {after}
      </div>
    </div>
  );
}

export function useSend(t: Thread | undefined) {
  const { reload, toast } = useRail();
  return async (body: string) => {
    if (!t || !body.trim()) return;
    const { error } = await sb.rpc("rail_send", { p_thread: t.id, p_body: body.trim() });
    if (error) toast("Couldn't send", error.message);
    await reload();
  };
}

/** A request typed elsewhere (e.g. Buy & Sell) that the chat sends as soon as it opens, through the same AI path. */
let queuedAsk: string | null = null;
export const queueAsk = (text: string) => { queuedAsk = text; };
export const takeQueuedAsk = () => { const t = queuedAsk; queuedAsk = null; return t; };

/** Send to Rail: post the message, then let the AI (or keyword fallback) reply and act. */
export function useAskRail() {
  const { reload, toast } = useRail();
  const [thinking, setThinking] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const ask = async (body: string) => {
    const text = body.trim(); if (!text) return;
    setPending(text); setThinking(true);
    const { error } = await sb.rpc("rail_ob", { p_sender: "me", p_body: text });
    if (error) { setPending(null); setThinking(false); toast("Couldn't send", error.message); return; }
    await reload();
    setPending(null);
    try {
      const r = await sb.functions.invoke("rail-chat", { body: { text } });
      if (r.error) throw r.error;
    } catch {
      await sb.rpc("rail_reply", { p_body: text });
    } finally { setThinking(false); await reload(); }
  };
  return { ask, thinking, pending };
}

/** Full-screen chat with a friend or a buyer. */
export function ThreadView({ t }: { t: Thread }) {
  const { setOpenThread } = useRail();
  const [text, setText] = useState("");
  const send = useSend(t);
  return (
    <div className="full">
      <div className="hdr" style={{ borderBottom: "1px solid var(--line)", paddingBottom: 10 }}>
        <div className="row" style={{ gap: 10 }}>
          <button className="ib" onClick={() => setOpenThread(null)} aria-label="Back"><Icon name="back" /></button>
          <Pic t={t} />
          <div><div className="t1">{t.title}</div><div className="t2" style={{ fontSize: 12 }}>{t.kind === "buyer" ? "Rail replies to buyers for you" : t.kind === "rail" ? "your wardrobe agent" : "friend"}</div></div>
        </div>
      </div>
      <ChatLog t={t} />
      {t.kind !== "buyer" ? (
        <form className="inbar" onSubmit={(e) => { e.preventDefault(); const b = text; setText(""); void send(b); }}>
          <input id="msg" placeholder="Message" value={text} onChange={(e) => setText(e.target.value)} />
          <button className="ib dk" type="submit" aria-label="Send"><Icon name="send" /></button>
        </form>
      ) : <div className="inbar t2" style={{ justifyContent: "center" }}>Rail handles this chat. You approve the sale.</div>}
    </div>
  );
}

/** List of chats of the given kinds. */
export function ThreadList({ kinds, empty }: { kinds: Thread["kind"][]; empty: string }) {
  const { threads, messages, setOpenThread } = useRail();
  const list = threads.filter((t) => kinds.includes(t.kind)).sort((a, b) => +new Date(b.updated_at) - +new Date(a.updated_at));
  const last = (id: string) => [...messages].reverse().find((m) => m.thread_id === id);
  if (!list.length) return <div className="t2" style={{ padding: "4px 0" }}>{empty}</div>;
  return (
    <div>
      {list.map((t) => {
        const m = last(t.id);
        return (
          <button key={t.id} className="thr" onClick={() => setOpenThread(t.id)}>
            <Pic t={t} size={44} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="row" style={{ justifyContent: "space-between" }}><span className="t1">{t.title}</span><span className="t2" style={{ fontSize: 12 }}>{ago(t.updated_at)}</span></div>
              <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
                <span className="t2" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", ...(t.unread ? { color: "var(--ink)", fontWeight: 600 } : {}) }}>{m ? (m.sender === "me" ? "You: " : "") + m.body : ""}</span>
                {t.unread > 0 && <span className="ub">{t.unread}</span>}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}

/** Opens whichever thread is selected, on top of any screen. */
export function OpenThread() {
  const { threads, openThread } = useRail();
  const t = threads.find((x) => x.id === openThread);
  return t ? <ThreadView t={t} /> : null;
}
