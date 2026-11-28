import { useState } from "react";
import { Icon, Logo } from "../components/Icons";
import { signInWith } from "../oauth";
import { getRemember, sb, setRemember, SUPABASE_KEY, SUPABASE_URL } from "../supabase";

const GoogleLogo = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);
const AppleLogo = () => (
  <svg width="17" height="17" viewBox="0 0 384 512" aria-hidden="true" fill="currentColor">
    <path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z" />
  </svg>
);

export default function Auth() {
  const [mode, setMode] = useState<"signup" | "login">("signup");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const [remember, setRememberState] = useState(getRemember);
  const [oauth, setOauth] = useState<"google" | "apple" | null>(null);

  // Leaves the page for Google/Apple; the app picks the session up when it comes back.
  const social = async (p: "google" | "apple") => {
    setErr(null); setOauth(p);
    setRemember(remember);
    try { await signInWith(p); } catch (e) { setErr((e as Error).message); setOauth(null); }
  };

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
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <button type="button" className="btn g big" onClick={() => void social("google")} disabled={busy || !!oauth}>{oauth === "google" ? <span className="spin" /> : <><GoogleLogo />Continue with Google</>}</button>
        <button type="button" className="btn big" onClick={() => void social("apple")} disabled={busy || !!oauth}>{oauth === "apple" ? <span className="spin" /> : <><AppleLogo />Continue with Apple</>}</button>
        <div className="t2" style={{ fontSize: 12.5, textAlign: "center" }}>With Google, Rail also reads your calendar to plan outfits and adds clothes from order emails in Gmail. Read-only; disconnect any time in Profile.</div>
      </div>
      <div className="t2" style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12.5 }}><span style={{ flex: 1, height: 1, background: "var(--line)" }} />or use email<span style={{ flex: 1, height: 1, background: "var(--line)" }} /></div>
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
        <button className="btn big" type="submit" disabled={busy || !!oauth}>{busy ? <span className="spin" /> : mode === "signup" ? "Create account" : "Log in"}</button>
      </form>
    </div>
  );
}
