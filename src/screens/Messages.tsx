import { useEffect, useRef, useState } from "react";
import { Icon, Logo } from "../components/Icons";
import { useRail } from "../store";
import { ago, sb, timeStr } from "../supabase";
import type { Thread } from "../types";

export function Pic({ t, size = 48 }: { t: Thread; size?: number }) {
  const { personById } = useRail();
  const st = { width: size, height: size };
  if (t.kind === "rail") return <div className="pp" style={{ ...st, background: "var(--accent)" }}><Logo size={size / 2} /></div>;
  if (t.kind === "buyer") return <div className="pp" style={{ ...st, background: "var(--vinBg)", color: "var(--vin)" }}>{t.title.slice(0, 2).toUpperCase()}</div>;
  const p = personById(t.peer_id);
  return <div className="pp" style={{ ...st, background: p?.skin ?? "#ddd" }}>{t.title.slice(0, 2).toUpperCase()}</div>;
}

/** The conversation itself, with Rail's tap-to-approve buttons. */
export function ChatLog({ t, onScrollDir }: { t: Thread; onScrollDir?: (down: boolean) => void }) {
  const { messages, approvals, respond, reload } = useRail();
  const [busy, setBusy] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const lastY = useRef(0);
  const auto = useRef(0);
  const onScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (!onScrollDir) return;
    const y = e.currentTarget.scrollTop;
    if (Date.now() < auto.current) { lastY.current = y; return; }
    const dy = y - lastY.current;
    if (y < 8) { onScrollDir(false); lastY.current = y; return; }
    if (Math.abs(dy) < 12) return;
    onScrollDir(dy > 0);
    lastY.current = y;
  };
  const msgs = messages.filter((m) => m.thread_id === t.id);
  useEffect(() => { auto.current = Date.now() + 400; end.current?.scrollIntoView({ block: "end" }); }, [msgs.length]);
  useEffect(() => { if (t.unread) void sb.rpc("rail_read_thread", { p_thread: t.id }).then(() => reload()); }, [t.id, t.unread, reload]);
  const tap = async (approval: string, decision: string) => { setBusy(approval + decision); await respond(approval, decision); setBusy(null); };
  const peerLabel = t.kind === "buyer" ? t.title.split(" · ")[0] : t.title;
  return (
    <div className="chat" onScroll={onScroll}>
      {msgs.map((m) => {
        const mine = m.sender === "me";
        const onBehalf = m.sender === "rail" && t.kind !== "rail";
        return (
          <div key={m.id} style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: mine || onBehalf ? "flex-end" : "flex-start" }}>
            {onBehalf && <div className="who">Rail · on your behalf</div>}
            {m.sender === "peer" && t.kind !== "rail" && <div className="who">{peerLabel}</div>}
            <div className={"bub" + (mine ? " mine" : "") + (onBehalf ? " onbehalf" : "")} style={onBehalf ? { alignSelf: "flex-end" } : undefined}>
              {m.body}<small>{timeStr(m.created_at)}</small>
            </div>
            {m.actions && m.actions.length > 0 && (() => {
              const ap = approvals.find((a) => a.id === m.actions![0].approval_id);
              const done = !ap || ap.status !== "pending";
              return (
                <div className="qr">
                  {m.actions.map((a, i) => (
                    <button key={i} className={i === 0 ? "p" : ""} disabled={done || !!busy} onClick={() => void tap(a.approval_id, a.decision)}>
                      {busy === a.approval_id + a.decision ? "…" : a.label}
                    </button>
                  ))}
                  {done && ap && <span className="t2" style={{ alignSelf: "center", fontSize: 12 }}>{ap.status === "declined" ? "Declined" : "✓ Done"}</span>}
                </div>
              );
            })()}
          </div>
        );
      })}
      <div ref={end} />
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
