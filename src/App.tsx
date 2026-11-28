import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Toasts } from "./components/ui";
import { RailProvider, useRail } from "./store";
import { sb } from "./supabase";
import { resumeScans, useJobs } from "./jobs";
import { closeManualAdd, openManualAdd, useManualAdd } from "./manualAdd";
import AddClothes from "./screens/AddClothes";
import { syncGoogle } from "./calendar";
import { finishOAuth, needsFinish } from "./oauth";
import Auth from "./screens/Auth";
import BuySell from "./screens/BuySell";
import Friends from "./screens/Friends";
import ChatHome, { MenuFooter } from "./screens/ChatHome";
import { OpenThread } from "./screens/Messages";
import Wardrobe from "./screens/Wardrobe";

function JobBar() {
  const jobs = useJobs();
  if (!jobs.length) return null;
  return (
    <div className="jobs" aria-live="polite">
      {jobs.map((j) => (
        <div key={j.id} className={"job" + (j.done ? " done" : "") + (j.error ? " bad" : "")}>
          <div className="row" style={{ justifyContent: "space-between", gap: 8 }}><b>{j.done ? j.stage : j.label}</b><span>{j.done ? "" : j.stage}</span></div>
          <div className="jobTrack"><i style={{ width: `${j.pct}%` }} /></div>
          {(j.retry || j.dismiss || j.manual) && <div className="row" style={{ gap: 6, justifyContent: "flex-end", marginTop: 6 }}>
            {j.dismiss && <button className="btn g s" onClick={j.dismiss}>Dismiss</button>}
            {j.manual && <button className={"btn s" + (j.retry ? " g" : "")} onClick={() => { j.dismiss?.(); openManualAdd(); }}>Add manually</button>}
            {j.retry && <button className="btn s" onClick={j.retry}>Try again</button>}
          </div>}
        </div>
      ))}
    </div>
  );
}

/** The manual "Add to wardrobe" form, opened from a failed scan (job bar or Rail's chat button). */
function ManualAddHost() {
  const req = useManualAdd();
  if (!req) return null;
  return <AddClothes initialMode="manual" initialPhoto={req.photo ?? null} onClose={closeManualAdd} />;
}

function Shell({ warn }: { warn?: string }) {
  const { loaded, profile, tab, reload, toast } = useRail();
  const uid = profile?.id, bootstrapped = !!profile?.bootstrapped;
  // Finish wardrobe scans that were interrupted by a reload or the app being closed.
  useEffect(() => { if (uid) void resumeScans(uid, { bootstrapped, reload }); }, [uid]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (warn) toast("Signed in, but Google isn't linked", warn); }, [warn, toast]);
  const google = !!(profile?.calendar_google || profile?.gmail_connected);
  // Pull fresh Google Calendar events and Gmail receipts when the app opens (the server skips it if it synced recently).
  useEffect(() => { if (google) void syncGoogle().catch(() => undefined).then(() => reload()); }, [google, reload]);
  if (!loaded) return <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}><span className="spin" /></div>;
  if (!profile) return <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}><span className="spin" /></div>;
  if (!profile.bootstrapped) return <><ChatHome /><JobBar /><ManualAddHost /><Toasts /></>;
  return (
    <>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }} data-tab={tab}>
        {tab === "chat" && <ChatHome />}
        {tab === "wardrobe" && <Wardrobe />}
        {tab === "sell" && <BuySell />}
        {tab === "friends" && <Friends />}
      </div>
      {tab !== "chat" && <MenuFooter active={tab} />}
      <OpenThread />
      <JobBar />
      <ManualAddHost />
      <Toasts />
    </>
  );
}

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [finishing, setFinishing] = useState<"busy" | string | null>(null);
  const [warn, setWarn] = useState<string>();
  const finish = (s: Session) => { setFinishing("busy"); void finishOAuth(s).then((r) => { setFinishing(r.fatal ?? null); setWarn(r.warn); }); };
  // Back from Google/Apple: make sure the profile exists and Google Calendar/Gmail are linked before the app loads.
  useEffect(() => { if (session && needsFinish(session)) finish(session); }, [session?.user.id, session?.provider_token]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSession(s));
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    return () => data.subscription.unsubscribe();
  }, []);
  return (
    <div className="app">
      {session === undefined || finishing === "busy" ? (session !== undefined && <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}><span className="spin" /></div>)
      : session && finishing ? (
        <div className="scroll" style={{ paddingTop: "calc(60px + var(--sat))", gap: 14 }}>
          <div className="err" role="alert">{finishing}</div>
          <button className="btn big" onClick={() => finish(session)}>Try again</button>
          <button className="btn g big" onClick={() => { setFinishing(null); void sb.auth.signOut(); }}>Log out</button>
        </div>
      ) : session ? (
        <RailProvider key={session.user.id} uid={session.user.id}><Shell warn={warn} /></RailProvider>
      ) : <Auth />}
    </div>
  );
}
