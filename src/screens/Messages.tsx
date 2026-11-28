import { useEffect, useRef, useState } from "react";
import { Icon, Logo } from "../components/Icons";
import { Header } from "../components/ui";
import { useRail } from "../store";
import { ago, sb, timeStr } from "../supabase";
import type { Thread } from "../types";

function Pic({ t }: { t: Thread }) {
  const { personById } = useRail();
  if (t.kind === "rail") return <div className="pp" style={{ background: "var(--accent)" }}><Logo size={24} /></div>;
  if (t.kind === "buyer") return <div className="pp" style={{ background: "var(--vinBg)", color: "var(--vin)" }}>{t.title.slice(0, 2).toUpperCase()}</div>;
  const p = personById(t.peer_id);
  return <div className="pp" style={{ background: p?.skin ?? "#ddd" }}>{t.title.slice(0, 2).toUpperCase()}</div>;
}

function ThreadView({ t }: { t: Thread }) {
  const { messages, approvals, respond, setOpenThread, reload, toast } = useRail();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const msgs = messages.filter((m) => m.thread_id === t.id);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs.length]);
  useEffect(() => { if (t.unread) void sb.rpc("rail_read_thread", { p_thread: t.id }).then(() => reload()); }, [t.id, t.unread, reload]);
  const send = async () => {
    if (!text.trim()) return;
    const body = text.trim(); setText("");
    const { error } = await sb.rpc("rail_send", { p_thread: t.id, p_body: body });
    if (error) toast("Couldn't send", error.message);
    await reload();
  };
  const tap = async (approval: string, decision: string) => { setBusy(approval + decision); await respond(approval, decision); setBusy(null); };
  const peerLabel = t.kind === "buyer" ? t.title.split(" · ")[0] : t.title;
  return (
    <div className="full">
      <div className="hdr" style={{ borderBottom: "1px solid var(--line)", paddingBottom: 10 }}>
        <div className="row" style={{ gap: 10 }}>
          <button className="ib" onClick={() => setOpenThread(null)} aria-label="Back"><Icon name="back" /></button>
          <Pic t={t} />
          <div><div className="t1">{t.title}</div><div className="t2" style={{ fontSize: 12 }}>{t.kind === "rail" ? "your wardrobe agent" : t.kind === "buyer" ? "Rail replies to buyers for you" : "friend"}</div></div>
        </div>
      </div>
      <div className="chat">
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
      {t.kind !== "buyer" ? (
        <form className="inbar" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <input id="msg" placeholder={t.kind === "rail" ? "Tell Rail what you need…" : "Message"} value={text} onChange={(e) => setText(e.target.value)} />
          <button className="ib dk" type="submit" aria-label="Send"><Icon name="send" /></button>
        </form>
      ) : <div className="inbar t2" style={{ justifyContent: "center" }}>Rail handles this chat. You approve the sale.</div>}
    </div>
  );
}

export default function Messages() {
  const { threads, messages, openThread, setOpenThread } = useRail();
  const [f, setF] = useState<"all" | "friend" | "buyer" | "rail">("all");
  const open = threads.find((t) => t.id === openThread);
  const list = [...threads].sort((a, b) => (a.kind === "rail" ? -1 : b.kind === "rail" ? 1 : +new Date(b.updated_at) - +new Date(a.updated_at))).filter((t) => f === "all" || t.kind === f);
  const last = (id: string) => [...messages].reverse().find((m) => m.thread_id === id);
  return (
    <>
      <Header title="Messages" />
      <div className="scroll" style={{ gap: 10 }}>
        <div className="chips">{([["all", "All"], ["friend", "Friends"], ["buyer", "Vinted"], ["rail", "Rail"]] as const).map(([k, l]) => <button key={k} className={"chip" + (f === k ? " on" : "")} onClick={() => setF(k)}>{l}</button>)}</div>
        {list.length === 0 && <div className="empty">No messages yet.</div>}
        <div>
          {list.map((t) => {
            const m = last(t.id);
            return (
              <button key={t.id} className="thr" onClick={() => setOpenThread(t.id)}>
                <Pic t={t} />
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
        <div className="t2" style={{ textAlign: "center", fontSize: 12 }}>Rail answers buyers for you. You approve anything that matters.</div>
      </div>
      {open && <ThreadView t={open} />}
    </>
  );
}
