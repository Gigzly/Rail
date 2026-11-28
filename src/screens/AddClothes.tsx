import { useRef, useState } from "react";
import { fileToJpeg as toJpegFile } from "../components/CameraCapture";
import { ClothSvg, clothType } from "../components/Cloth";
import { Icon } from "../components/Icons";
import { Portal } from "../components/ui";
import WardrobeRecorder from "../components/WardrobeRecorder";
import { useRail } from "../store";
import { startScan } from "../jobs";
import { CATEGORIES, COLORS, emptyRow, rowsProblem, sizeOptions, withName, type ManualRow } from "../manual";
import { sb } from "../supabase";
import type { Category } from "../types";

export type Mode = "item" | "pile" | "receipt" | "video" | "manual";
const HINT: Record<Mode, string> = {
  item: "Snap one piece of clothing. Rail tags the type, colour and size.",
  pile: "Throw a few things on the bed and take a photo, or choose up to 8 photos.",
  receipt: "Photograph a shop receipt. Rail adds everything you bought, in the background.",
  video: "Film a slow 10–20 second sweep of your wardrobe. Rail scans it in the background while you carry on.",
  manual: "Type it in. Handy when it's in the wash or the camera can't read it.",
};
const MODE_LABEL: Record<Mode, string> = { item: "Item", pile: "Pile", receipt: "Receipt", video: "Wardrobe video", manual: "Manual" };

const fileToJpeg = (f: Blob) => toJpegFile(f, 1024);
const toBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export default function AddClothes({ onClose, initialMode = "item", initialPhoto = null, onAdded, onQueued }: {
  onClose: () => void; initialMode?: Mode; initialPhoto?: string | null; onAdded?: (n: number) => void; onQueued?: (mode: Mode) => void;
}) {
  const { profile, reload, toast } = useRail();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<ManualRow[] | null>(initialMode === "manual" ? [emptyRow(initialPhoto)] : null);
  const [demo, setDemo] = useState(false);
  const [photo, setPhoto] = useState<string | null>(initialPhoto);
  const [err, setErr] = useState<string | null>(null);
  const [tried, setTried] = useState(false); // show the "name it" message only after a save attempt
  const input = useRef<HTMLInputElement>(null);
  const [recording, setRecording] = useState(false);
  const manual = mode === "manual";

  /** Switch to typing it in. Keeps the photo the person just took, so they only add the details. */
  const goManual = () => { setMode("manual"); setErr(null); setTried(false); setFound([emptyRow(photo)]); };

  // Video, pile and receipt scans run in the background so the person can keep going.
  const queue = (src: { files?: File[]; frames?: string[] }) => {
    if (mode === "item" || mode === "manual") return;
    startScan({ mode, ...src, uid: profile!.id, bootstrapped: !!profile?.bootstrapped, reload });
    if (onQueued) onQueued(mode); else toast("Rail's on it", "Keep going, I'll message you when it's done");
    onClose();
  };

  const onFiles = async (list: FileList | null) => {
    const files = Array.from(list ?? []);
    const f = files[0];
    if (!f) return;
    if (mode !== "item") { queue({ files }); if (input.current) input.current.value = ""; return; }
    setErr(null); setBusy(true); setFound(null);
    try {
      const images = [await fileToJpeg(f)];
      setPhoto(images[0]);
      const { data, error } = await sb.functions.invoke("rail-ai", { body: { mode, images: images.map((d) => ({ data: d, media_type: "image/jpeg" })) } });
      if (error) throw error;
      setDemo(!!data.demo);
      if (data.error && !data.items?.length) { setErr(data.error); return; }
      // Without the AI the server can't see the photo: keep the photo and let the person name it, never guess.
      if (data.demo) setFound([emptyRow()]);
      else setFound((data.items ?? []).map((x: Omit<ManualRow, "keep">) => ({ ...x, keep: true })));
    } catch (e) {
      setErr("Couldn't read that photo.");
      console.error(e);
    } finally { setBusy(false); if (input.current) input.current.value = ""; }
  };

  const save = async () => {
    setTried(true);
    if (!found || rowsProblem(found)) return;
    const keep = found.filter((f) => f.keep);
    setBusy(true);
    // Each row can have its own photo; a single item-mode result uses the photo that was scanned.
    const single = mode === "item" && keep.length === 1 ? photo : null;
    const urls = await Promise.all(keep.map(async (f, i) => {
      const img = f.photo ?? single;
      if (!img) return null;
      const path = `${profile!.id}/${Date.now()}-${i}.jpg`;
      const up = await sb.storage.from("items").upload(path, toBytes(img), { contentType: "image/jpeg" });
      return up.error ? null : sb.storage.from("items").getPublicUrl(path).data.publicUrl;
    }));
    const { error } = await sb.rpc("rail_add_items", {
      p_items: keep.map(({ keep: _k, photo: _p, touched: _t, ...f }, i) => ({
        ...f, name: f.name.trim(), brand: f.brand?.trim() || null, size: f.size || null, waterproof: !!f.waterproof,
        source: mode, image_url: urls[i], wear_count: 0, last_worn: null,
      })),
    });
    if (error) { toast("Couldn't add them", error.message); setBusy(false); return; }
    // Rail asks before working new clothes into the week's outfits.
    try { if (profile?.bootstrapped) await sb.rpc("rail_offer_replan"); } catch (e) { console.error("offer replan", e); }
    await reload();
    if (onAdded) onAdded(keep.length);
    else toast(`Added ${keep.length} item${keep.length > 1 ? "s" : ""}`, profile?.bootstrapped ? "Rail will ask before changing your outfits" : undefined);
    onClose();
  };

  const update = (i: number, patch: Partial<ManualRow>) => setFound((f) => f!.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const touch = (i: number, k: keyof NonNullable<ManualRow["touched"]>) => setFound((f) => f!.map((x, j) => (j === i ? { ...x, touched: { ...x.touched, [k]: true } } : x)));
  const rowPhoto = async (i: number, file: File | undefined) => { if (file) update(i, { photo: await fileToJpeg(file) }); };
  const problem = found ? rowsProblem(found) : null;
  const kept = (found ?? []).filter((f) => f.keep).length;
  // Show every field when typing items in, or for a single scanned item; long AI lists stay compact.
  const detailed = manual || (found?.length ?? 0) === 1;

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
          {err && <div className="err" role="alert" style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "center" }}>
            <span>{err} Try again, or type it in.</span>
            <button className="btn s" onClick={goManual}><Icon name="plus" size={14} />Add manually</button>
          </div>}
          <div className="modes">{(["item", "pile", "receipt", "video", "manual"] as Mode[]).map((m) => <button key={m} className={mode === m ? "on" : ""} onClick={() => { if (m === "manual") goManual(); else { setMode(m); setPhoto(null); setErr(null); } }}>{MODE_LABEL[m]}</button>)}</div>
          {mode === "video" ? (
            <button style={{ width: 80, height: 80, borderRadius: "50%", border: "5px solid #fff", padding: 5, cursor: "pointer", opacity: busy ? 0.5 : 1 }} disabled={busy} onClick={() => setRecording(true)} aria-label="Record your wardrobe">
              <span style={{ display: "block", width: "100%", height: "100%", borderRadius: "50%", background: "#EF4444" }} />
            </button>
          ) : (
            <label style={{ width: 80, height: 80, borderRadius: "50%", border: "5px solid #fff", padding: 5, cursor: "pointer", opacity: busy ? 0.5 : 1 }} aria-label="Take or choose a photo">
              <span style={{ display: "block", width: "100%", height: "100%", borderRadius: "50%", background: "#fff" }} />
              {/* Pile: several photos from the library (no `capture`, so the picker allows multiple). */}
              <input ref={input} type="file" accept="image/*" {...(mode === "pile" ? { multiple: true } : { capture: "environment" as const })} hidden disabled={busy} onChange={(e) => void onFiles(e.target.files)} />
            </label>
          )}
        </div>
      ) : (
        <div style={{ flex: 1, minHeight: 0, background: "#fff", color: "var(--ink)", borderRadius: "26px 26px 0 0", display: "flex", flexDirection: "column" }}>
          <div className="scroll" style={{ paddingTop: 18 }}>
            <div><div className="lbl" style={{ color: "var(--accentInk)" }}>{manual ? "Add manually" : demo ? "Your photo" : "Rail found"}</div>
              <div style={{ font: "800 24px Inter" }}>{manual ? (found.length === 1 ? "What is it?" : `${found.length} items`) : demo ? "What is it?" : `${found.length} item${found.length === 1 ? "" : "s"}`}</div>
              {manual && <div className="t2" style={{ marginTop: 4 }}>Type the name and Rail guesses the type and colour. Change anything that's wrong.</div>}
              {demo && <div className="t2" style={{ marginTop: 4 }}>Rail's AI isn't switched on yet, so it can't recognise photos. Tell it what this is and it'll use your photo.</div>}</div>
            {found.length === 0 && <div className="empty" style={{ display: "flex", flexDirection: "column", gap: 10, alignItems: "center" }}>
              Couldn't spot any clothes. Try another photo, or type it in.
              <button className="btn s" onClick={goManual}><Icon name="plus" size={14} />Add manually</button>
            </div>}
            {found.map((f, i) => {
              const pic = f.photo ?? (mode === "item" && found.length === 1 ? photo : null);
              const sizes = sizeOptions(f.category);
              return (
                <div key={i} className="wcard" style={{ opacity: f.keep ? 1 : 0.45, display: "flex", flexDirection: "column", gap: 10 }}>
                  <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
                    {manual ? (
                      <label className="th" style={{ cursor: "pointer", position: "relative" }} aria-label={pic ? "Change photo" : "Add a photo (optional)"}>
                        {pic ? <img src={"data:image/jpeg;base64," + pic} alt="" /> : <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100%", gap: 2, color: "var(--muted)", font: "500 10.5px Inter" }}><Icon name="camera" size={18} />Photo</div>}
                        <input type="file" accept="image/*" hidden onChange={(e) => { void rowPhoto(i, e.target.files?.[0]); e.target.value = ""; }} />
                      </label>
                    ) : <div className="th">{pic ? <img src={"data:image/jpeg;base64," + pic} alt="" /> : <ClothSvg type={clothType({ name: f.name, category: f.category, waterproof: !!f.waterproof })} color={f.color} />}</div>}
                    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                      <input className="inp" style={{ height: 38 }} value={f.name} aria-label="Name" placeholder="e.g. Navy rain jacket" autoFocus={(demo || manual) && i === found.length - 1}
                        aria-invalid={tried && f.keep && !f.name.trim()} onChange={(e) => setFound((rows) => rows!.map((x, j) => (j === i ? withName(x, e.target.value) : x)))} />
                      <select className="inp" style={{ height: 36 }} value={f.category} aria-label="Type" onChange={(e) => { touch(i, "category"); const category = e.target.value as Category; update(i, { category, size: sizeOptions(category).includes(f.size ?? "") ? f.size : undefined }); }}>
                        {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                    {manual
                      ? found.length > 1 && <button className="ib" aria-label="Remove this item" onClick={() => setFound((rows) => rows!.filter((_, j) => j !== i))}><Icon name="x" /></button>
                      : <button className={"ib" + (f.keep ? " dk" : "")} aria-label={f.keep ? "Remove" : "Keep"} onClick={() => update(i, { keep: !f.keep })}><Icon name={f.keep ? "check" : "plus"} /></button>}
                  </div>
                  {detailed && <>
                    <div className="field"><span>Colour{f.color_name ? ` · ${f.color_name}` : ""}</span>
                      <div className="chips" role="radiogroup" aria-label="Colour" style={{ padding: 3 }}>{Object.entries(COLORS).map(([n, hex]) => (
                        <button key={n} role="radio" aria-checked={f.color === hex} aria-label={n} className={"sw" + (f.color === hex ? " on" : "")} style={{ background: hex, flex: "none", width: 30, height: 30 }}
                          onClick={() => { touch(i, "color"); update(i, { color: hex, color_name: n[0].toUpperCase() + n.slice(1) }); }} />
                      ))}</div></div>
                    {sizes.length > 0 && <div className="field"><span>Size (optional)</span>
                      <div className="chips" role="radiogroup" aria-label="Size">{sizes.map((v) => (
                        <button key={v} role="radio" aria-checked={f.size === v} className={"chip" + (f.size === v ? " on" : "")} onClick={() => update(i, { size: f.size === v ? undefined : v })}>{v}</button>
                      ))}</div></div>}
                    <div className="row" style={{ gap: 10 }}>
                      <input className="inp" style={{ height: 38, flex: 1, minWidth: 0 }} value={f.brand ?? ""} aria-label="Brand (optional)" placeholder="Brand (optional)" onChange={(e) => update(i, { brand: e.target.value })} />
                      <label className="row" style={{ gap: 6, font: "500 13px Inter", whiteSpace: "nowrap" }}>
                        <input type="checkbox" checked={!!f.waterproof} onChange={(e) => { touch(i, "waterproof"); update(i, { waterproof: e.target.checked }); }} style={{ width: 18, height: 18, accentColor: "var(--ink)" }} />Waterproof
                      </label>
                    </div>
                  </>}
                </div>
              );
            })}
            {manual && <button className="btn g" onClick={() => { setTried(false); setFound((rows) => [...rows!, emptyRow()]); }}><Icon name="plus" size={16} />Add another</button>}
          </div>
          <div style={{ padding: "10px 18px calc(16px + var(--sab))", display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid var(--line)" }}>
            {tried && problem && <div className="err" role="alert">{problem}</div>}
            <div className="row" style={{ gap: 10 }}>
              {!manual && <button className="btn g" style={{ height: 54 }} onClick={() => { setFound(null); setPhoto(null); }}>Retake</button>}
              <button className="btn big" style={{ flex: 1 }} disabled={busy || !kept} onClick={() => void save()}>{busy ? <span className="spin" /> : `Add ${kept} to wardrobe`}</button>
            </div>
          </div>
        </div>
      )}
      {recording && <WardrobeRecorder onClose={() => setRecording(false)} onPickFile={(f) => queue({ files: [f] })} onDone={(frames) => queue({ frames })} />}
    </div>
    </Portal>
  );
}
