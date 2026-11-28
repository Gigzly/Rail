import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

// Rail waitlist: one self-contained page. Sign-ups go to Rail's own Supabase (join_waitlist RPC).
const API = "https://vjvacusyadeuctivcirn.supabase.co/rest/v1/rpc/";
const KEY = "sb_publishable_x_lIBuU8yRg0dtpjgTkrKQ_kC90xYrt";
const call = async (fn: string, body: Record<string, unknown>) => {
  const r = await fetch(API + fn, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || "Something went wrong. Try again.");
  return j;
};

export const Route = createFileRoute("/waitlist")({
  head: () => ({ meta: [{ title: "Rail · Join the waitlist" }, { name: "description", content: "Rail runs your wardrobe on a student budget. It plans outfits around your week, borrows from friends before it buys and sells what you never wear. You just tap approve." }] }),
  component: Waitlist,
});

function Waitlist() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<{ position: number; code: string; referrals: number; total: number } | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const ref = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("ref") : null;

  useEffect(() => { void call("waitlist_count", {}).then((n) => setCount(Number(n))).catch(() => undefined); }, []);

  const join = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null); setBusy(true);
    try { setRes(await call("join_waitlist", { p_email: email, p_name: name || null, p_pain: null, p_ref: ref })); }
    catch (x) { setErr((x as Error).message); }
    setBusy(false);
  };
  const link = res && typeof window !== "undefined" ? `${window.location.origin}/waitlist?ref=${res.code}` : "";
  const share = async () => {
    try { if (navigator.share) { await navigator.share({ title: "Rail", text: "Rail runs your wardrobe for you. Join me on the waitlist:", url: link }); return; } } catch { /* cancelled */ }
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* show link */ }
  };

  const toForm = () => { const el = document.getElementById("wl-email"); el?.scrollIntoView({ behavior: "smooth", block: "center" }); el?.focus({ preventScroll: true }); };

  return (
    <div className="wl">
      <style>{CSS}</style>
      <header className="wl-top"><span className="wl-logo"><Hanger /></span><b>Rail</b></header>

      <section className="wl-hero">
        <h1>We got your wardrobe covered.</h1>
        <p className="wl-lede">Rail is an AI agent that runs your wardrobe on a student budget. It plans outfits around your week, borrows from friends before it buys and sells what you never wear. <b>You just tap approve.</b></p>

        {!res ? (
          <form className="wl-form" onSubmit={join}>
            <div className="wl-row">
              <input id="wl-email" type="email" required placeholder="Email address" aria-label="Email address" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => { setEmail(e.target.value); setErr(null); }} />
              <input id="wl-name" placeholder="First name (optional)" aria-label="First name (optional)" autoComplete="given-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <button className="wl-cta" disabled={busy}>{busy ? "Joining…" : "Join the waitlist"}</button>
            {err && <div className="wl-err" role="alert">{err}</div>}
            <div className="wl-fine">{count && count >= 10 ? `${count} people are already waiting. ` : ""}Free. No spam, just your invite when it's ready.</div>
          </form>
        ) : (
          <div className="wl-done" role="status">
            <div className="wl-label">You're on the list{name ? `, ${name}` : ""}</div>
            <div className="wl-pos">#{res.position}<span> in line</span></div>
            <p>Each friend who joins with your link moves you <b>5 places</b> up. Drop it in the group chat.{res.referrals ? ` You've brought ${res.referrals} so far.` : ""}</p>
            <div className="wl-link"><span>{link}</span><button onClick={() => void share()}>{copied ? "Copied" : "Share"}</button></div>
          </div>
        )}
      </section>

      <section className="wl-demo" aria-label="Example of Rail at work">
        <div className="wl-phone">
          <div className="wl-ex">Example</div>
          <div className="wl-bub">Interview on Friday at 10 and nothing smart in your wardrobe. Fionn has a navy blazer in your size.</div>
          <div className="wl-acts"><span className="p">Ask Fionn</span><span>Buy one (€35)</span></div>
          <div className="wl-bub ok">Fionn said yes. Pick it up Thursday after your 4pm lecture. It's in your calendar.</div>
          <div className="wl-bub">Your stripe tee and light jeans haven't been worn since September. Want me to sell them for about €40?</div>
          <div className="wl-acts"><span className="p">Sell for me</span><span>Keep them</span></div>
          <div className="wl-bub ok">Sold the jeans for €18. The postage label is in your email.</div>
        </div>
        <p className="wl-caption">Rail does the work. You approve with one tap.</p>
      </section>

      <section className="wl-how">
        <h2>How it works</h2>
        <ol>
          <li><b>Show it your clothes once.</b> Film a quick sweep, snap a receipt or tap what you own.</li>
          <li><b>It plans around your week.</b> Lectures, nights out, interviews and the weather. Outfits are ready before you wake up.</li>
          <li><b>It borrows before it buys.</b> Your friends' wardrobes come first. Buying second-hand is the last resort.</li>
          <li><b>It sells what you don't wear.</b> Rail lists it on Vinted, answers buyers and sorts postage. You approve every sale.</li>
        </ol>
        {!res && <button type="button" className="wl-cta wl-again" onClick={toForm}>Join the waitlist</button>}
      </section>

      <footer className="wl-foot">Rail · built at TES Startup Weekend Dublin</footer>
    </div>
  );
}

function Hanger() {
  return <svg viewBox="0 0 100 90" width="20" height="18"><path d="M42 22a8 8 0 1 1 10 8q-2 1-2 6v6L92 72q4 5-3 6H11q-7-1-3-6L50 42" fill="none" stroke="#0A0A0B" strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

const CSS = `
.wl{--ink:#0c0c0d;--muted:#6b6b70;--line:#e7e6e1;--bg:#fafaf7;--card:#fff;--lime:#d4ff3f;--ok:#2f7a3b;min-height:100vh;background:var(--bg);color:var(--ink);--f:Inter,system-ui,-apple-system,sans-serif;font-family:var(--f);-webkit-font-smoothing:antialiased;padding:0 max(18px,env(safe-area-inset-left)) 40px;max-width:640px;margin:0 auto;display:flex;flex-direction:column;gap:34px}
.wl *{box-sizing:border-box}
.wl ::selection{background:var(--lime);color:var(--ink)}
.wl :focus-visible{outline:2px solid var(--ink);outline-offset:2px}
.wl-top{display:flex;align-items:center;gap:10px;padding-top:22px;font-size:20px;letter-spacing:-.02em}
.wl-logo{width:34px;height:34px;border-radius:10px;background:var(--lime);display:inline-flex;align-items:center;justify-content:center}
.wl h1{font:800 clamp(38px,9.5vw,60px)/1.02 var(--f);letter-spacing:-.04em;margin:0 0 16px;text-wrap:balance}
.wl-lede{font:400 18px/1.5 var(--f);color:#2a2a2c;margin:0 0 22px;max-width:34em}
.wl-form,.wl-done{background:var(--card);border:1px solid var(--line);border-radius:22px;padding:18px;display:flex;flex-direction:column;gap:12px;box-shadow:0 20px 40px -30px rgba(0,0,0,.25)}
.wl-label{font:600 13px var(--f);color:var(--muted)}
.wl-row{display:flex;gap:8px;flex-wrap:wrap}
.wl-row input{flex:1 1 180px;min-width:0;height:50px;border-radius:14px;border:1px solid var(--line);padding:0 14px;font:400 16px var(--f);color:var(--ink);background:#fff;outline:none}
.wl-row input:focus{border-color:var(--ink)}
.wl-cta{height:54px;border:0;border-radius:999px;background:var(--ink);color:#fff;font:600 16px var(--f);cursor:pointer}
.wl-cta:disabled{opacity:.5}
.wl-err{background:#feecec;color:#b91c1c;border-radius:12px;padding:10px 12px;font:500 14px var(--f)}
.wl-fine{font:400 13px var(--f);color:var(--muted);text-align:center}
.wl-pos{font:800 64px/1 var(--f);letter-spacing:-.04em}.wl-pos span{font:500 16px var(--f);color:var(--muted);letter-spacing:0;margin-left:6px}
.wl-done p{margin:0;font:400 15px/1.5 var(--f)}
.wl-link{display:flex;gap:8px;align-items:center;background:var(--bg);border:1px dashed var(--line);border-radius:14px;padding:6px 6px 6px 12px}
.wl-link span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:500 13px ui-monospace,Menlo,monospace;color:#2a2a2c;user-select:all}
.wl-link button{height:40px;padding:0 16px;border:0;border-radius:999px;background:var(--lime);font:600 14px var(--f);cursor:pointer}
.wl-demo{display:flex;flex-direction:column;align-items:center;gap:12px}
.wl-phone{width:100%;max-width:380px;background:#f2f1ec;border:8px solid var(--ink);border-radius:34px;padding:18px 12px;display:flex;flex-direction:column;gap:8px}
.wl-bub{align-self:flex-start;max-width:88%;background:#fff;border:1px solid var(--line);border-radius:18px;border-bottom-left-radius:6px;padding:10px 12px;font:400 14px/1.45 var(--f)}
.wl-bub.ok{border-color:#cfe6cf;background:#f3faf1}
.wl-acts{display:flex;gap:6px}
.wl-acts span{font:600 13px var(--f);padding:8px 12px;border-radius:999px;border:1px solid var(--line);background:#fff}
.wl-acts span.p{background:var(--ink);color:#fff;border-color:var(--ink)}
.wl-caption{font:600 15px var(--f);margin:0}
.wl-ex{align-self:center;font:600 11px var(--f);letter-spacing:.04em;color:var(--muted);background:#fff;border:1px solid var(--line);border-radius:999px;padding:3px 10px;margin-bottom:2px}
.wl-again{width:100%;margin-top:20px}
.wl-how h2{font:800 28px var(--f);letter-spacing:-.03em;margin:0 0 12px}
.wl-how ol{margin:0;padding-left:20px;display:flex;flex-direction:column;gap:12px;font:400 16px/1.5 var(--f);color:#2a2a2c}
.wl-how b{color:var(--ink)}
.wl-foot{font:400 13px var(--f);color:var(--muted);text-align:center;padding-top:10px;border-top:1px solid var(--line)}
@media (prefers-reduced-motion:no-preference){.wl-bub,.wl-acts,.wl-ex{animation:wlIn .5s cubic-bezier(.22,1,.36,1) both}.wl-phone>*:nth-child(2){animation-delay:.15s}.wl-phone>*:nth-child(3){animation-delay:.3s}.wl-phone>*:nth-child(4){animation-delay:.45s}.wl-phone>*:nth-child(5){animation-delay:.6s}.wl-phone>*:nth-child(6){animation-delay:.75s}.wl-phone>*:nth-child(7){animation-delay:.9s}}
@keyframes wlIn{from{opacity:0;transform:translateY(8px)}}
`;
