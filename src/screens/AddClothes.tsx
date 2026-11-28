import { useRef, useState } from "react";
import { fileToJpeg as toJpegFile } from "../components/CameraCapture";
import { ClothSvg, clothType } from "../components/Cloth";
import { Icon } from "../components/Icons";
import { Portal } from "../components/ui";
import WardrobeRecorder from "../components/WardrobeRecorder";
import { useRail } from "../store";
import { startScan } from "../jobs";
import { sb } from "../supabase";
import type { Category } from "../types";

export type Mode = "item" | "pile" | "receipt" | "video";
type Found = { name: string; category: Category; color: string; color_name?: string; size?: string; brand?: string; waterproof?: boolean; keep: boolean };
const HINT: Record<Mode, string> = {
  item: "Snap one piece of clothing. Rail tags the type, colour and size.",
  pile: "Throw a few things on the bed and take one photo.",
  receipt: "Photograph a shop receipt. Rail adds everything you bought, in the background.",
  video: "Film a slow 10–20 second sweep of your wardrobe. Rail scans it in the background while you carry on.",
};

const fileToJpeg = (f: Blob) => toJpegFile(f, 1024);
const guessCat = (n: string): Category | null => {
  const l = n.toLowerCase();
  if (/jacket|coat|parka|puffer|blazer|raincoat|gilet|fleece/.test(l)) return "jacket";
  if (/shoe|boot|trainer|sneaker|heel|loafer|sandal/.test(l)) return "shoes";
  if (/dress/.test(l)) return "dress";
  if (/jean|trouser|pant|skirt|short|chino|legging/.test(l)) return "bottom";
  if (/tee|t-shirt|shirt|top|jumper|hoodie|sweat|knit|blouse|cardigan/.test(l)) return "top";
  return null;
};
const COLORS: Record<string, string> = { black: "#1d1d1f", white: "#f2f2f0", navy: "#22324f", blue: "#2c4a74", grey: "#7a7a7c", gray: "#7a7a7c", green: "#3f5a3a", khaki: "#6f7146", brown: "#6b4a32", beige: "#d8c8a8", cream: "#efe4cf", red: "#9b2d30", pink: "#e8a0b0", yellow: "#e8c547", olive: "#5c5f36" };
const guessColor = (n: string) => { const m = n.toLowerCase().match(new RegExp(`\\b(${Object.keys(COLORS).join("|")})\\b`)); return m ? COLORS[m[1]] : null; };

export default function AddClothes({ onClose, initialMode = "item", onAdded, onQueued }: { onClose: () => void; initialMode?: Mode; onAdded?: (n: number) => void; onQueued?: (mode: Mode) => void }) {
  const { profile, reload, toast } = useRail();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Found[] | null>(null);
  const [demo, setDemo] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const [recording, setRecording] = useState(false);

  // Video, pile and receipt scans run in the background so the person can keep going.
  const queue = (src: { file?: File; frames?: string[] }) => {
    if (mode === "item") return;
    startScan({ mode, ...src, uid: profile!.id, bootstrapped: !!profile?.bootstrapped, reload });
    if (onQueued) onQueued(mode); else toast("Rail's on it", "Keep going, I'll message you when it's done");
    onClose();
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (mode !== "item") { queue({ file: f }); return; }
    setErr(null); setBusy(true); setFound(null);
    try {
      const images = [await fileToJpeg(f)];
      if (mode === "item") setPhoto(images[0]);
      const { data, error } = await sb.functions.invoke("rail-ai", { body: { mode, images: images.map((d) => ({ data: d, media_type: "image/jpeg" })) } });
      if (error) throw error;
      setDemo(!!data.demo);
      if (data.error && !data.items?.length) setErr(data.error);
      // Without the AI key the server can't see the photo: keep the photo and let the person name it, never guess.
      if (data.demo) setFound([{ name: "", category: "top", color: "#8a8a8a", keep: true }]);
      else setFound((data.items ?? []).map((x: Omit<Found, "keep">) => ({ ...x, keep: true })));
    } catch (e) {
      setErr("Couldn't read that photo. Try again.");
      console.error(e);
    } finally { setBusy(false); if (input.current) input.current.value = ""; }
  };

  const save = async () => {
    const keep = (found ?? []).filter((f) => f.keep);
    if (!keep.length) return;
    setBusy(true);
    let image_url: string | null = null;
    if (mode === "item" && photo && keep.length === 1) {
      const path = `${profile!.id}/${Date.now()}.jpg`;
      const bytes = Uint8Array.from(atob(photo), (c) => c.charCodeAt(0));
      const up = await sb.storage.from("items").upload(path, bytes, { contentType: "image/jpeg" });
      if (!up.error) image_url = sb.storage.from("items").getPublicUrl(path).data.publicUrl;
    }
    const since = new Date(Date.now() - 5000).toISOString();
    const { error } = await sb.rpc("rail_add_items", { p_items: keep.map(({ keep: _k, ...f }) => ({ ...f, source: mode, image_url, wear_count: 0, last_worn: null })) });
    if (error) { toast("Couldn't add them", error.message); setBusy(false); return; }
    if (profile?.bootstrapped) await sb.rpc("rail_plan_week");
    await reload();
    if (!image_url) {
      // Find the real shop photo for each new item in the background (needs the AI key).
      void sb.from("items").select("id").eq("owner", profile!.id).eq("source", mode).gte("created_at", since).then(({ data }) => {
        const ids = (data ?? []).map((r: { id: string }) => r.id);
        if (ids.length) void sb.functions.invoke("rail-ai", { body: { mode: "image", item_ids: ids } }).then(() => reload());
      });
    }
    if (onAdded) onAdded(keep.length);
    else toast(`Added ${keep.length} item${keep.length > 1 ? "s" : ""}`, "Rail re-planned your week");
    onClose();
  };

  const update = (i: number, patch: Partial<Found>) => setFound((f) => f!.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  return (
    <Portal>
    <div className="cam">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "calc(12px + var(--sat)) 18px 10px" }}>
        <button className="ib" style={{ background: "rgba(255,255,255,.12)", color: "#fff" }} onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        <span style={{ font: "700 17px Inter" }}>Add to wardrobe</span><span style={{ width: 40 }} />
      </div>
      {!found ? (
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 18, padding: "12px 24px calc(20px + var(--sab))", textAlign: "center" }}>
          <div style={{ width: "min(100%, 340px, 38dvh)", aspectRatio: "1", flex: "none", borderRadius: 28, background: "linear-gradient(160deg,#4a423b,#2b2521)", display: "flex", alignItems: "center", justifyContent: "center", position: "relative", overflow: "hidden" }}>
            {photo && mode === "item" ? <img src={"data:image/jpeg;base64," + photo} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <div style={{ width: "50%", opacity: 0.9 }}><ClothSvg type={mode === "receipt" ? "tee" : "knit"} color="#EFE4CF" /></div>}
            {busy && <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,.45)", display: "flex", flexDirection: "column", gap: 12, alignItems: "center", justifyContent: "center" }}><span className="spin" /><span style={{ font: "600 14px Inter" }}>Rail is looking…</span></div>}
          </div>
          <div style={{ color: "#bbb", font: "500 14px/1.5 Inter", maxWidth: 320 }}>{HINT[mode]}</div>
          {err && <div className="err">{err}</div>}
          <div className="modes">{(["item", "pile", "receipt", "video"] as Mode[]).map((m) => <button key={m} className={mode === m ? "on" : ""} onClick={() => { setMode(m); setPhoto(null); }}>{{ item: "Item", pile: "Pile", receipt: "Receipt", video: "Wardrobe video" }[m]}</button>)}</div>
          {mode === "video" ? (
            <button style={{ width: 80, height: 80, borderRadius: "50%", border: "5px solid #fff", padding: 5, cursor: "pointer", opacity: busy ? 0.5 : 1 }} disabled={busy} onClick={() => setRecording(true)} aria-label="Record your wardrobe">
              <span style={{ display: "block", width: "100%", height: "100%", borderRadius: "50%", background: "#EF4444" }} />
            </button>
          ) : (
            <label style={{ width: 80, height: 80, borderRadius: "50%", border: "5px solid #fff", padding: 5, cursor: "pointer", opacity: busy ? 0.5 : 1 }} aria-label="Take or choose a photo">
              <span style={{ display: "block", width: "100%", height: "100%", borderRadius: "50%", background: "#fff" }} />
              <input ref={input} type="file" accept="image/*" capture="environment" hidden disabled={busy} onChange={(e) => void onFile(e.target.files?.[0])} />
            </label>
          )}
        </div>
      ) : (
        <div style={{ flex: 1, background: "#fff", color: "var(--ink)", borderRadius: "26px 26px 0 0", display: "flex", flexDirection: "column" }}>
          <div className="scroll" style={{ paddingTop: 18 }}>
            <div><div className="lbl" style={{ color: "var(--accentInk)" }}>{demo ? "Your photo" : "Rail found"}</div><div style={{ font: "800 24px Inter" }}>{demo ? "What is it?" : `${found.length} item${found.length === 1 ? "" : "s"}`}</div>
              {demo && <div className="t2" style={{ marginTop: 4 }}>Rail's AI isn't switched on yet, so it can't recognise photos. Tell it what this is and it'll use your photo.</div>}</div>
            {found.length === 0 && <div className="empty">Couldn't spot any clothes. Try another photo.</div>}
            {found.map((f, i) => (
              <div key={i} className="wcard row" style={{ opacity: f.keep ? 1 : 0.45 }}>
                <div className="th">{photo && found.length === 1 ? <img src={"data:image/jpeg;base64," + photo} alt="" /> : <ClothSvg type={clothType({ name: f.name, category: f.category, waterproof: !!f.waterproof })} color={f.color} />}</div>
                <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                  <input className="inp" style={{ height: 38 }} value={f.name} aria-label="Name" placeholder="e.g. Black rain jacket" autoFocus={demo} onChange={(e) => { const name = e.target.value; const c = guessCat(name); update(i, { name, ...(c ? { category: c, waterproof: /rain|waterproof|mac\b/i.test(name) } : {}), color: guessColor(name) ?? f.color }); }} />
                  <select className="inp" style={{ height: 36 }} value={f.category} aria-label="Type" onChange={(e) => update(i, { category: e.target.value as Category })}>
                    {["top", "bottom", "jacket", "shoes", "dress", "other"].map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <button className={"ib" + (f.keep ? " dk" : "")} aria-label={f.keep ? "Remove" : "Keep"} onClick={() => update(i, { keep: !f.keep })}><Icon name={f.keep ? "check" : "plus"} /></button>
              </div>
            ))}
          </div>
          <div style={{ padding: "10px 18px calc(16px + var(--sab))", display: "flex", gap: 10, borderTop: "1px solid var(--line)" }}>
            <button className="btn g" style={{ height: 54 }} onClick={() => { setFound(null); setPhoto(null); }}>Retake</button>
            <button className="btn big" style={{ flex: 1 }} disabled={busy || !found.some((f) => f.keep) || found.some((f) => f.keep && !f.name.trim())} onClick={() => void save()}>{busy ? <span className="spin" /> : `Add ${found.filter((f) => f.keep).length} to wardrobe`}</button>
          </div>
        </div>
      )}
      {recording && <WardrobeRecorder onClose={() => setRecording(false)} onPickFile={(f) => queue({ file: f })} onDone={(frames) => queue({ frames })} />}
    </div>
    </Portal>
  );
}
