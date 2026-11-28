import { useState } from "react";
import { Icon, Logo } from "../components/Icons";
import { getRemember, sb, setRemember, SUPABASE_KEY, SUPABASE_URL } from "../supabase";

export default function Auth() {
  const [mode, setMode] = useState<"signup" | "login">("signup");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const [remember, setRememberState] = useState(getRemember);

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
      setRemember(remember);
      const { error } = await sb.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
      if (error) throw new Error(error.message === "Invalid login credentials" ? "Email or password is wrong." : error.message);
      // Ask the browser to save the login (Chrome/Android). Safari/iCloud Keychain saves on form submit.
      try {
        const W = window as unknown as { PasswordCredential?: new (d: { id: string; password: string; name?: string }) => Credential };
        if (W.PasswordCredential && navigator.credentials?.store) await navigator.credentials.store(new W.PasswordCredential({ id: email.trim().toLowerCase(), password, name: name || undefined }));
      } catch { /* not supported */ }
    } catch (e) {
      setErr((e as Error).message);
    } finally { setBusy(false); }
  };

  return (
    <div className="scroll" style={{ paddingTop: "calc(40px + var(--sat))", gap: 18 }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, margin: "10px 0 8px" }}>
        <div className="logoTile big"><Logo size={40} /></div>
        <div style={{ font: "700 32px Inter", letterSpacing: "-.035em" }}>Rail</div>
        <div className="t2" style={{ fontSize: 15, textAlign: "center" }}>Your wardrobe, run for you.<br />It plans, borrows, sells and buys. You just approve.</div>
      </div>
      <div className="seg"><button className={mode === "signup" ? "on" : ""} onClick={() => setMode("signup")}>Sign up</button><button className={mode === "login" ? "on" : ""} onClick={() => setMode("login")}>Log in</button></div>
      <form onSubmit={submit} method="post" action="#" autoComplete="on" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {mode === "signup" && <label className="field"><span>First name</span><input className="inp" id="name" name="name" value={name} onChange={(e) => { setName(e.target.value); setErr(null); }} autoComplete="given-name" required /></label>}
        <label className="field"><span>Email</span><input className="inp" id="email" name="email" type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={email} onChange={(e) => { setEmail(e.target.value); setErr(null); }} autoComplete="username" required /></label>
        <label className="field"><span>Password</span>
          <div className="pw"><input className="inp" id="password" name="password" type={show ? "text" : "password"} value={password} onChange={(e) => { setPassword(e.target.value); setErr(null); }} autoComplete={mode === "signup" ? "new-password" : "current-password"} minLength={6} required />
            <button type="button" className="pwEye" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow((v) => !v)}><Icon name="eye" size={18} /></button></div>
          {mode === "signup" && <span className="t2" style={{ fontWeight: 500 }}>At least 6 characters. Your phone will offer to save it.</span>}</label>
        <label className="remember"><input type="checkbox" id="remember" name="remember" checked={remember} onChange={(e) => setRememberState(e.target.checked)} /><span>Remember me</span></label>
        {err && <div className="err" role="alert">{err}</div>}
        <button className="btn big" type="submit" disabled={busy}>{busy ? <span className="spin" /> : mode === "signup" ? "Create account" : "Log in"}</button>
      </form>
    </div>
  );
}
