import { useRef, useState } from "react";
import { fileToJpeg as toJpegFile } from "../components/CameraCapture";
import { ClothSvg, clothType } from "../components/Cloth";
import { Icon } from "../components/Icons";
import { useRail } from "../store";
import { sb } from "../supabase";
import type { Category } from "../types";

export type Mode = "item" | "pile" | "receipt" | "video";
type Found = { name: string; category: Category; color: string; color_name?: string; size?: string; brand?: string; waterproof?: boolean; keep: boolean };
const HINT: Record<Mode, string> = {
  item: "Snap one piece of clothing. Rail tags the type, colour and size.",
  pile: "Throw a few things on the bed and take one photo.",
  receipt: "Photograph a shop receipt. Rail adds everything you bought.",
  video: "Film a slow 10–30 second sweep of your wardrobe.",
};

const fileToJpeg = (f: Blob) => toJpegFile(f, 1024);
function drawToJpeg(src: CanvasImageSource, w: number, h: number, max: number) {
  const s = Math.min(1, max / Math.max(w, h));
  const c = document.createElement("canvas"); c.width = Math.round(w * s); c.height = Math.round(h * s);
  c.getContext("2d")!.drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.8).split(",")[1];
}
async function videoFrames(file: Blob, n = 6): Promise<string[]> {
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true; v.src = url;
  await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = rej; });
  const out: string[] = [];
  const dur = isFinite(v.duration) && v.duration > 0 ? v.duration : 5;
  for (let i = 0; i < n; i++) {
    v.currentTime = (dur * (i + 0.5)) / n;
    await new Promise((res) => { v.onseeked = res; });
    out.push(drawToJpeg(v, v.videoWidth, v.videoHeight, 768));
  }
  URL.revokeObjectURL(url);
  return out;
}

export default function AddClothes({ onClose, initialMode = "item", onAdded }: { onClose: () => void; initialMode?: Mode; onAdded?: (n: number) => void }) {
  const { profile, reload, toast } = useRail();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Found[] | null>(null);
  const [demo, setDemo] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setErr(null); setBusy(true); setFound(null);
    try {
      const images = mode === "video" ? await videoFrames(f) : [await fileToJpeg(f)];
      if (mode === "item") setPhoto(images[0]);
      const { data, error } = await sb.functions.invoke("rail-ai", { body: { mode, images: images.map((d) => ({ data: d, media_type: "image/jpeg" })) } });
      if (error) throw error;
      setDemo(!!data.demo);
      if (data.error && !data.items?.length) setErr(data.error);
      setFound((data.items ?? []).map((x: Omit<Found, "keep">) => ({ ...x, keep: true })));
    } catch (e) {
      setErr(mode === "video" ? "Couldn't read that video. Try a shorter clip or a photo." : "Couldn't read that photo. Try again.");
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
          <label style={{ width: 80, height: 80, borderRadius: "50%", border: "5px solid #fff", padding: 5, cursor: "pointer", opacity: busy ? 0.5 : 1 }} aria-label={mode === "video" ? "Record or choose a video" : "Take or choose a photo"}>
            <span style={{ display: "block", width: "100%", height: "100%", borderRadius: "50%", background: mode === "video" ? "#EF4444" : "#fff" }} />
            <input ref={input} type="file" accept={mode === "video" ? "video/*" : "image/*"} capture="environment" hidden disabled={busy} onChange={(e) => void onFile(e.target.files?.[0])} />
          </label>
        </div>
      ) : (
        <div style={{ flex: 1, background: "#fff", color: "var(--ink)", borderRadius: "26px 26px 0 0", display: "flex", flexDirection: "column" }}>
          <div className="scroll" style={{ paddingTop: 18 }}>
            <div><div className="lbl" style={{ color: "var(--accentInk)" }}>Rail found</div><div style={{ font: "800 24px Inter" }}>{found.length} item{found.length === 1 ? "" : "s"}</div>
              {demo && <div className="t2" style={{ marginTop: 4 }}>Demo mode: AI key not set, so these are example results.</div>}</div>
            {found.length === 0 && <div className="empty">Couldn't spot any clothes. Try another photo.</div>}
            {found.map((f, i) => (
              <div key={i} className="wcard row" style={{ opacity: f.keep ? 1 : 0.45 }}>
                <div className="th"><ClothSvg type={clothType({ name: f.name, category: f.category, waterproof: !!f.waterproof })} color={f.color} /></div>
                <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                  <input className="inp" style={{ height: 38 }} value={f.name} aria-label="Name" onChange={(e) => update(i, { name: e.target.value })} />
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
            <button className="btn big" style={{ flex: 1 }} disabled={busy || !found.some((f) => f.keep)} onClick={() => void save()}>{busy ? <span className="spin" /> : `Add ${found.filter((f) => f.keep).length} to wardrobe`}</button>
          </div>
        </div>
      )}
    </div>
  );
}
