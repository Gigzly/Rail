import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Toasts } from "./components/ui";
import { RailProvider, useRail } from "./store";
import { sb } from "./supabase";
import { useJobs } from "./jobs";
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
        </div>
      ))}
    </div>
  );
}

function Shell() {
  const { loaded, profile, tab } = useRail();
  if (!loaded) return <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}><span className="spin" /></div>;
  if (!profile) return <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}><span className="spin" /></div>;
  if (!profile.bootstrapped) return <><ChatHome /><JobBar /><Toasts /></>;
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
      <Toasts />
    </>
  );
}

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    void sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSession(s));
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    return () => data.subscription.unsubscribe();
  }, []);
  return (
    <div className="app">
      {session === undefined ? null : session ? (
        <RailProvider key={session.user.id} uid={session.user.id}><Shell /></RailProvider>
      ) : <Auth />}
    </div>
  );
}
