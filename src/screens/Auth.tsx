import { useState } from "react";
import { Logo } from "../components/Icons";
import { sb, SUPABASE_KEY, SUPABASE_URL } from "../supabase";

export default function Auth() {
  const [mode, setMode] = useState<"signup" | "login">("signup");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null); setBusy(true);
    try {
      if (mode === "signup") {
        const r = await fetch(`${SUPABASE_URL}/functions/v1/signup`, {
          method: "POST", headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY },
          body: JSON.stringify({ name, email, password }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error ?? "Sign-up failed. Try again.");
      }
      const { error } = await sb.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
      if (error) throw new Error(error.message === "Invalid login credentials" ? "Email or password is wrong." : error.message);
    } catch (e) {
      setErr((e as Error).message);
    } finally { setBusy(false); }
  };

  return (
    <div className="scroll" style={{ paddingTop: "calc(40px + var(--sat))", gap: 18 }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, margin: "10px 0 8px" }}>
        <div style={{ width: 76, height: 76, borderRadius: 22, background: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center" }}><Logo size={46} /></div>
        <div style={{ font: "800 34px Inter", letterSpacing: "-.03em" }}>Rail</div>
        <div className="t2" style={{ fontSize: 15, textAlign: "center" }}>Your wardrobe, run for you.<br />It plans, borrows, sells and buys. You just approve.</div>
      </div>
      <div className="seg"><button className={mode === "signup" ? "on" : ""} onClick={() => setMode("signup")}>Sign up</button><button className={mode === "login" ? "on" : ""} onClick={() => setMode("login")}>Log in</button></div>
      <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {mode === "signup" && <label className="field"><span>First name</span><input className="inp" id="name" value={name} onChange={(e) => { setName(e.target.value); setErr(null); }} autoComplete="given-name" required /></label>}
        <label className="field"><span>Email</span><input className="inp" id="email" type="email" value={email} onChange={(e) => { setEmail(e.target.value); setErr(null); }} autoComplete="email" required /></label>
        <label className="field"><span>Password</span><input className="inp" id="password" type="password" value={password} onChange={(e) => { setPassword(e.target.value); setErr(null); }} autoComplete={mode === "signup" ? "new-password" : "current-password"} minLength={6} required /></label>
        {err && <div className="err" role="alert">{err}</div>}
        <button className="btn l big" type="submit" disabled={busy}>{busy ? <span className="spin" /> : mode === "signup" ? "Create account" : "Log in"}</button>
      </form>
    </div>
  );
}
