import { useRef, useState } from "react";
import { AvatarSvg } from "../components/Avatar";
import CameraCapture, { fileToJpeg } from "../components/CameraCapture";
import { Icon } from "../components/Icons";
import { PersonPic, Sheet, Toggle } from "../components/ui";
import { useRail } from "../store";
import { disconnectGoogle, syncGoogle, type GoogleSyncResponse } from "../calendar";
import { connectGoogle } from "../oauth";
import { sb } from "../supabase";
import { SIZE_KEYS, SIZE_LABEL, SIZES, sizeList, toggleSize, type SizeKey, type Sizes } from "../sizes";
import { CardSheet, HAIRS, SKINS, uploadPhoto, VintedSheet } from "./Onboard";


/** Profile: look, sizes, connections, payment, autopilot, account. */
export default function Settings({ onClose }: { onClose: () => void }) {
  const { profile, reload, toast } = useRail();
  const p = profile!;
  const [perm, setPerm] = useState(typeof Notification !== "undefined" ? Notification.permission : "unsupported");
  const [sub, setSub] = useState<null | "camera" | "vinted" | "card">(null);
  const save = async (patch: Record<string, unknown>) => { const { error } = await sb.from("profiles").update(patch).eq("id", p.id); if (error) toast("Couldn't save", error.message); await reload(); };
  const askNotify = async () => { if (typeof Notification === "undefined") return; setPerm(await Notification.requestPermission()); };
  const copy = async () => { try { await navigator.clipboard.writeText(p.friend_code); toast("Copied your code"); } catch { toast("Your code is " + p.friend_code); } };
  const google = p.calendar_google || p.gmail_connected;
  const [gBusy, setGBusy] = useState(false);
  const syncNow = async () => {
    setGBusy(true);
    const r: GoogleSyncResponse | null = await syncGoogle({ force: true }).catch(() => null);
    setGBusy(false);
    const cal = r?.calendar && "added" in r.calendar ? r.calendar : undefined;
    const gm = r?.gmail && !("error" in r.gmail) ? r.gmail : undefined;
    if (!r || r.error || r.reason) toast("Couldn't sync Google", r?.reason ?? r?.error ?? "Try again later.");
    else toast("Google synced", [r.calendar && `${cal?.added ?? 0} new events`, gm?.skipped === "no_ai_key" ? "receipts need the AI key" : r.gmail && `${gm?.added ?? 0} new clothes from receipts`].filter(Boolean).join(", "));
    await reload();
  };
  const unlinkGoogle = async () => {
    setGBusy(true);
    const error = await disconnectGoogle().then(() => null, (e: Error) => e);
    setGBusy(false);
    if (error) toast("Couldn't disconnect Google", "Try again."); else toast("Google disconnected", "Rail no longer reads your calendar or Gmail.");
    await reload();
  };
  // Profile picture: what friends see. Separate from the full-body photo used for outfit try-ons.
  const picRef = useRef<HTMLInputElement>(null);
  const [picBusy, setPicBusy] = useState(false);
  const pickPic = async (f?: File) => {
    if (!f) return;
    setPicBusy(true);
    try { const url = await uploadPhoto(p.id, await fileToJpeg(f, 640), "avatar"); await save({ avatar_url: url }); toast("Profile picture updated"); }
    catch (e) { toast("Couldn't use that photo", (e as Error).message); }
    finally { setPicBusy(false); if (picRef.current) picRef.current.value = ""; }
  };
  const [sizes, setSizes] = useState<Sizes>(p.sizes ?? {});
  const pickSize = (k: SizeKey, v: string) => {
    const cur = sizeList(sizes, k);
    if (cur.length === 1 && cur[0] === v) { toast("Keep at least one size", `Pick another ${SIZE_LABEL[k].toLowerCase()} size first.`); return; }
    const n = toggleSize(sizes, k, v);
    setSizes(n);
    void sb.from("profiles").update({ sizes: n }).eq("id", p.id).then(({ error }) => { if (error) toast("Couldn't save sizes", error.message); return reload(); });
  };

  if (sub === "camera") return <CameraCapture title="Full-body photo" hint="Stand back so your whole body fits the outline." onClose={() => setSub(null)}
    onCapture={async (b64) => { const url = await uploadPhoto(p.id, b64); await save({ photo_url: url, avatar_mode: "photo" }); setSub(null); toast("Photo updated"); }} />;

  return (
    <Sheet onClose={onClose}>
      <div className="row" style={{ gap: 14 }}>
        <button className="ppEdit" onClick={() => picRef.current?.click()} aria-label="Change profile picture" disabled={picBusy}>
          <PersonPic p={p} size={72} />
          <span className="ppCam">{picBusy ? <span className="spin" /> : <Icon name="camera" size={14} />}</span>
        </button>
        <input ref={picRef} type="file" accept="image/*" hidden onChange={(e) => void pickPic(e.target.files?.[0])} />
        <div style={{ flex: 1, minWidth: 0 }}><b className="h2">{p.name}</b><div className="t2">Friend code <b style={{ color: "var(--ink)", letterSpacing: ".06em" }}>{p.friend_code}</b> <button className="linkBtn" onClick={() => void copy()}>Copy</button></div>
          <div className="t2" style={{ marginTop: 2 }}><button className="linkBtn" style={{ marginLeft: 0 }} onClick={() => picRef.current?.click()}>{p.avatar_url ? "Change profile picture" : "Add profile picture"}</button>
            {p.avatar_url && <> · <button className="linkBtn" onClick={() => void save({ avatar_url: null })}>Remove</button></>}</div></div>
      </div>

      <div className="grp">
        <div className="grpT">Outfit view</div>
        <div className="row" style={{ gap: 12 }}>
          <div className="av" style={{ width: 56, height: 76, borderRadius: 12, flex: "none" }}>
            {p.avatar_mode === "photo" && p.photo_url ? <img src={p.photo_url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <AvatarSvg skin={p.skin} hair={p.hair} />}
          </div>
          <div className="t2" style={{ fontSize: 12.5 }}>A full-body photo lets Rail show each outfit on you. Only you see it; friends see your profile picture.</div>
        </div>
        <div className="seg">
          <button className={p.avatar_mode === "photo" ? "on" : ""} onClick={() => (p.photo_url ? void save({ avatar_mode: "photo" }) : setSub("camera"))}>My photo</button>
          <button className={p.avatar_mode !== "photo" ? "on" : ""} onClick={() => void save({ avatar_mode: "avatar" })}>Avatar</button>
        </div>
        {p.avatar_mode === "photo" ? <button className="btn g s" onClick={() => setSub("camera")}><Icon name="camera" size={16} />Retake full-body photo</button> : <>
          <div className="row" style={{ gap: 6 }}>{SKINS.map((c) => <button key={c} aria-label={"Skin " + c} className={"sw" + (p.skin === c ? " on" : "")} style={{ background: c }} onClick={() => void save({ skin: c })} />)}</div>
          <div className="row" style={{ gap: 6 }}>{HAIRS.map((c) => <button key={c} aria-label={"Hair " + c} className={"sw" + (p.hair === c ? " on" : "")} style={{ background: c }} onClick={() => void save({ hair: c })} />)}</div>
        </>}
      </div>

      <div className="grp">
        <div className="grpT">Sizes</div>
        <div className="t2" style={{ fontSize: 12.5 }}>Pick all that fit, e.g. M and L.</div>
        {SIZE_KEYS.map((k) => (
          <div key={k} className="field"><span>{SIZE_LABEL[k]}</span>
            <div className="chips" role="group" aria-label={SIZE_LABEL[k]}>{SIZES[k].map((v) => { const on = sizeList(sizes, k).includes(v); return <button key={v} className={"chip" + (on ? " on" : "")} aria-pressed={on} onClick={() => pickSize(k, v)}>{v}</button>; })}</div></div>
        ))}
      </div>

      <div className="grp">
        <div className="grpT">Connections</div>
        <div className="lrow"><div className="brandTile cal"><Icon name="cal" size={18} /></div><div style={{ flex: 1 }}><div className="t1">Google Calendar & Gmail</div>
          <div className="t2">{google ? [p.calendar_google && "Calendar synced", p.gmail_connected && "receipts from Gmail"].filter(Boolean).join(" · ") : p.calendar_connected ? "Using a sample week" : "Not connected"}</div></div>
          {google ? <div className="row" style={{ gap: 6 }}>
              <button className="btn g s" disabled={gBusy} onClick={() => void syncNow()}>{gBusy ? <span className="spin" /> : "Sync"}</button>
              <button className="btn g s" disabled={gBusy} onClick={() => void unlinkGoogle()}>Disconnect</button></div>
            : <button className="btn s" onClick={() => void connectGoogle().catch((e: Error) => toast("Couldn't open Google", e.message))}>Connect</button>}</div>
        <div className="lrow"><div className="brandTile vin">V</div><div style={{ flex: 1 }}><div className="t1">Vinted</div><div className="t2">{p.vinted_connected ? `@${p.vinted_username ?? "connected"}` : "Not connected"}</div></div>
          {p.vinted_connected ? <button className="btn g s" onClick={() => void save({ vinted_connected: false, vinted_username: null })}>Disconnect</button> : <button className="btn s" onClick={() => setSub("vinted")}>Connect</button>}</div>
      </div>

      <div className="grp">
        <div className="grpT">Payment</div>
        <div className="lrow"><div className="brandTile"><Icon name="card" size={18} /></div><div style={{ flex: 1 }}><div className="t1">{p.card_last4 ? `${p.card_brand} •••• ${p.card_last4}` : "No card"}</div><div className="t2">Only charged for purchases you approve</div></div>
          {p.card_last4 ? <button className="btn g s" onClick={() => void save({ card_brand: null, card_last4: null })}>Remove</button> : <button className="btn s" onClick={() => setSub("card")}>Add</button>}</div>
      </div>

      <div className="grp">
        <div className="grpT">Autopilot</div>
        {([["all", "Ask me about everything", "Nothing happens without a tap."], ["money", "Only ask me about money", "Rail plans, lists and borrows on its own. You approve every sale and buy."], ["full", "Full autopilot", "Accepts offers at or above your lowest price, within your limits."]] as const).map(([k, t, d]) => (
          <button key={k} className={"opt" + (p.autopilot === k ? " on" : "")} onClick={() => void save({ autopilot: k })}>
            <div style={{ flex: 1 }}><div className="t1">{t}</div><div className="t2">{d}</div></div>
          </button>
        ))}
        <label className="lrow"><span className="t1" style={{ flex: 1 }}>Lowest I'll sell for</span><select className="inp" style={{ width: 104, height: 40 }} value={p.floor_pct} onChange={(e) => void save({ floor_pct: +e.target.value })}>{[60, 70, 80, 90].map((v) => <option key={v} value={v}>{v}%</option>)}</select></label>
        <label className="lrow"><span className="t1" style={{ flex: 1 }}>Spend without asking</span><select className="inp" style={{ width: 104, height: 40 }} value={p.spend_limit} onChange={(e) => void save({ spend_limit: +e.target.value })}>{[0, 25, 40, 50, 100].map((v) => <option key={v} value={v}>€{v}/mo</option>)}</select></label>
        <div className="lrow"><div style={{ flex: 1 }}><div className="t1">Phone notifications</div><div className="t2">{perm === "granted" ? "On" : perm === "denied" ? "Blocked in your browser settings" : perm === "unsupported" ? "Add Rail to your home screen to get them" : "Off"}</div></div>
          <Toggle on={perm === "granted"} onChange={() => void askNotify()} label="Phone notifications" /></div>
      </div>

      <button className="btn g big" onClick={() => void sb.auth.signOut()}>Log out</button>
      {sub === "vinted" && <VintedSheet onClose={() => setSub(null)} onDone={() => toast("Vinted connected")} />}
      {sub === "card" && <CardSheet onClose={() => setSub(null)} onDone={(l) => toast("Card added", l)} />}
    </Sheet>
  );
}
