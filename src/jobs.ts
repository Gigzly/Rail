import { useEffect, useState } from "react";
import { fileToJpeg } from "./components/CameraCapture";
import { contrast, gray, pickFrames, sharpness, signature, type Frame } from "./frameFilter";
import { dedupe, namesText, readScan, sampleTimes, type Existing, type Found } from "./scan";
import { clearPending, pendingFor, savePending, type PendingScan } from "./scanQueue";
import { MANUAL_ACTION } from "./manualAdd";
import { sb } from "./supabase";

/**
 * Background scans (wardrobe video, pile photos, receipt): the person keeps going while Rail works.
 * 1. prepare JPEGs (video → sharp, non-duplicate frames), 2. keep them on the device until saved (scanQueue),
 * 3. rail-ai finds the clothes, 4. drop duplicates, 5. save once, 6. re-plan + tell the person (never undoes the save).
 */
/** `manual` shows "Add manually" on a failed scan (opens the manual form). Failed jobs stay until dismissed. */
export type Job = { id: number; label: string; stage: string; pct: number; done?: boolean; error?: string; retry?: () => void; dismiss?: () => void; manual?: boolean };
let jobs: Job[] = [];
const subs = new Set<(j: Job[]) => void>();
const emit = () => subs.forEach((f) => f([...jobs]));
const add = (j: Job) => { jobs = [...jobs.filter((x) => x.id !== j.id), j]; emit(); };
const set = (id: number, patch: Partial<Job>) => { jobs = jobs.map((j) => (j.id === id ? { ...j, ...patch } : j)); emit(); };
const remove = (id: number) => { jobs = jobs.filter((j) => j.id !== id); emit(); };
const drop = (id: number, ms: number) => setTimeout(() => remove(id), ms);
const running = new Set<number>();

export function useJobs() {
  const [list, setList] = useState<Job[]>(jobs);
  useEffect(() => { subs.add(setList); return () => { subs.delete(setList); }; }, []);
  return list;
}

const timeout = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);

const AW = 160; // analysis width (same as the in-app recorder)
const OUT = 640; // longest side of frames sent to the model

/**
 * Frames from an uploaded video, about one per second, through the same blur/duplicate filter as the in-app recorder.
 * Each step has a timeout so a stubborn file can't hang the app.
 */
async function videoFrames(file: Blob, onProgress: (done: number, total: number) => void): Promise<string[]> {
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
  try {
    await timeout(new Promise((res, rej) => { v.onloadeddata = res; v.onerror = rej; v.load(); }), 12000);
    if (!v.videoWidth) throw new Error("no video track");
    const a = document.createElement("canvas"); a.width = AW; a.height = Math.max(1, Math.round((AW * v.videoHeight) / v.videoWidth));
    const k = Math.min(1, OUT / Math.max(v.videoWidth, v.videoHeight));
    const b = document.createElement("canvas"); b.width = Math.round(v.videoWidth * k); b.height = Math.round(v.videoHeight * k);
    const actx = a.getContext("2d", { willReadFrequently: true })!, bctx = b.getContext("2d")!;
    const times = sampleTimes(v.duration);
    const frames: Frame[] = [];
    for (let i = 0; i < times.length; i++) {
      v.currentTime = times[i];
      try { await timeout(new Promise((res) => { v.onseeked = res; }), 4000); } catch { continue; }
      actx.drawImage(v, 0, 0, a.width, a.height);
      const px = actx.getImageData(0, 0, a.width, a.height).data;
      const g = gray(px, a.width, a.height);
      bctx.drawImage(v, 0, 0, b.width, b.height);
      frames.push({ jpeg: b.toDataURL("image/jpeg", 0.8).split(",")[1], sharp: sharpness(g, a.width, a.height), contrast: contrast(g), sig: signature(px, a.width, a.height), t: times[i] });
      onProgress(i + 1, times.length);
    }
    return pickFrames(frames).map((f) => f.jpeg);
  } finally { URL.revokeObjectURL(url); v.removeAttribute("src"); }
}

const LABEL = { video: "Scanning your wardrobe video", pile: "Reading your photos", receipt: "Reading your receipt" } as const;
const WHAT = { video: "wardrobe video", pile: "photos", receipt: "receipt" } as const;

type Ctx = { bootstrapped: boolean; reload: () => Promise<void> };
const say = (body: string) => sb.rpc("rail_ob", { p_sender: "rail", p_body: body });
/**
 * A failure message in the Rail chat with an "Add manually" button. The button is attached by rail_message_action
 * (migration 20261128200000); if that isn't applied yet, the message still posts, just without the button.
 */
async function sayFailed(body: string) {
  try {
    const { data: id } = await say(`${body} Or add it manually.`);
    if (typeof id === "string") await sb.rpc("rail_message_action", { p_message: id, p_actions: [MANUAL_ACTION] });
  } catch (e) { console.error("failure message", e); }
}

/** Save the frame each item is seen best in as that item's picture (the person's own photo, no AI cost). */
async function framePhotos(s: PendingScan, items: Found[]): Promise<Map<number, string>> {
  const urls = new Map<number, string>();
  if (s.mode === "receipt") return urls; // a receipt photo isn't a picture of the clothes
  const wanted = [...new Set(items.map((i) => i.photo).filter((n): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n < s.images.length))];
  await Promise.all(wanted.map(async (n) => {
    try {
      const path = `${s.uid}/scan-${s.id}-${n}.jpg`; // fixed path: a resumed scan reuses the same file
      const bytes = Uint8Array.from(atob(s.images[n]), (c) => c.charCodeAt(0));
      const up = await sb.storage.from("items").upload(path, bytes, { contentType: "image/jpeg" });
      if (up.error && !/exists|duplicate/i.test(up.error.message)) return;
      urls.set(n, sb.storage.from("items").getPublicUrl(path).data.publicUrl);
    } catch (e) { console.error("frame photo", e); }
  }));
  return urls;
}

/**
 * Scan photos the AI judged poor (several clothes in shot, blurry, half visible) are saved without a picture and
 * kept in photo_source; rail-ai turns each into a clean product shot of just that item, cut from the person's own photo.
 */
let tidying = false;
export function tidyPhotos(reload?: () => Promise<void>) {
  if (tidying) return;
  tidying = true;
  void sb.functions.invoke("rail-ai", { body: { mode: "tidy" } })
    .then(() => reload?.())
    .catch((e) => console.error("tidy photos", e))
    .finally(() => { tidying = false; });
}

/** Steps 3–6 for a scan whose frames are ready (new, retried, or resumed after a restart). */
async function runScan(s: PendingScan, ctx: Ctx) {
  if (running.has(s.id)) return;
  running.add(s.id);
  const retry = () => { set(s.id, { error: undefined, done: false, retry: undefined, dismiss: undefined, stage: "Trying again…", pct: 40 }); void runScan(s, ctx); };
  const dismiss = () => { void clearPending(s.id); remove(s.id); };
  try {
    set(s.id, { stage: "Rail is spotting your clothes…", pct: 60 });
    let res;
    try {
      const { data, error } = await timeout(sb.functions.invoke("rail-ai", { body: { mode: s.mode, images: s.images.map((d) => ({ data: d, media_type: "image/jpeg" })) } }), 90000);
      res = readScan(data, error);
    } catch (e) { console.error("rail-ai", e); res = readScan(null, e); }

    if (res.kind === "error") {
      // Keep the frames so "Try again" (or the next app open) doesn't need the video again. Nothing was saved.
      set(s.id, { stage: res.message, pct: 100, done: true, error: "failed", retry, dismiss, manual: true });
      return;
    }
    if (res.kind === "empty") {
      await clearPending(s.id);
      // Stays until dismissed, with "Add manually", so the person can still get the item in.
      set(s.id, { stage: "No clothes spotted", pct: 100, done: true, error: "empty", dismiss: () => remove(s.id), manual: true });
      await sayFailed(s.mode === "receipt" ? "I couldn't find any clothes on that receipt." : "I couldn't spot any clothes in that one. Try again in better light, or snap items one by one.");
      await ctx.reload();
      return;
    }

    // Skip anything this scan (or a retry of it) already saved, and repeats within the scan.
    const { data: have } = await sb.from("items").select("name,category,created_at").eq("owner", s.uid);
    const { fresh, skipped } = dedupe(res.items, (have ?? []) as Existing[], s.startedAt);
    if (!fresh.length) {
      await clearPending(s.id);
      set(s.id, { stage: "Already in your wardrobe", pct: 100, done: true });
      await say(`Everything in your ${WHAT[s.mode]} is already in your wardrobe, so I didn't add it again.`);
      await ctx.reload(); drop(s.id, 4000);
      return;
    }

    set(s.id, { stage: `Adding ${fresh.length} item${fresh.length === 1 ? "" : "s"}…`, pct: 85 });
    const photos = await framePhotos(s, fresh);
    const r = await sb.rpc("rail_add_items", { p_items: fresh.map(({ photo, ...f }) => ({ ...f, source: s.mode, image_url: photo != null ? photos.get(photo) ?? null : null, wear_count: 0, last_worn: null })) });
    if (r.error) {
      console.error("rail_add_items", r.error);
      set(s.id, { stage: "Couldn't save them", pct: 100, done: true, error: "failed", retry, dismiss, manual: true });
      return;
    }
    await clearPending(s.id); // saved: from here on, nothing may tell the person to scan again
    set(s.id, { stage: `Added ${fresh.length} item${fresh.length === 1 ? "" : "s"}`, pct: 100, done: true });

    try {
      await say(`Done. Added ${fresh.length} item${fresh.length === 1 ? "" : "s"} from your ${WHAT[s.mode]}: ${namesText(fresh)}${skipped ? ` (${skipped} ${skipped === 1 ? "was" : "were"} already in your wardrobe.)` : ""} You can edit them in My wardrobe.`);
    } catch (e) { console.error("scan message", e); }
    // Don't re-plan behind the person's back: Rail asks whether to use the new clothes (and leaves today alone late in the day).
    try { if (ctx.bootstrapped) await sb.rpc("rail_offer_replan"); } catch (e) { console.error("offer replan", e); }
    tidyPhotos(ctx.reload);
    await ctx.reload().catch(() => undefined);
    drop(s.id, 3500);
  } finally { running.delete(s.id); }
}

/** `frames` (already-picked JPEGs from the in-app recorder) skips decoding a video file. Pile mode takes up to 8 photos. */
export function startScan(opts: { mode: "video" | "pile" | "receipt"; files?: File[]; frames?: string[]; uid: string } & Ctx) {
  const id = Date.now();
  add({ id, label: LABEL[opts.mode], stage: "Preparing…", pct: 5 });
  void (async () => {
    let images: string[];
    try {
      const files = (opts.files ?? []).slice(0, 8);
      if (opts.frames?.length) images = opts.frames;
      else if (!files.length) throw new Error("nothing to scan");
      else if (opts.mode === "video") {
        set(id, { stage: "Picking sharp frames…", pct: 10 });
        images = await videoFrames(files[0], (d, t) => set(id, { pct: 10 + Math.round((d / t) * 30) }));
        if (!images.length) throw new Error("no frames");
      } else {
        images = [];
        for (const f of files) { images.push(await fileToJpeg(f, 1024)); set(id, { pct: 10 + Math.round((images.length / files.length) * 30) }); }
      }
    } catch (e) {
      console.error("scan prepare", e);
      set(id, { stage: opts.mode === "video" ? "Couldn't open that video" : "Couldn't open that photo", pct: 100, done: true, error: "failed", dismiss: () => remove(id), manual: true });
      await sayFailed(opts.mode === "video" ? "That video wouldn't open on my side. Try a shorter clip (10–20 seconds), or film it in the app." : "I couldn't open that photo. Try another one.");
      return;
    }
    const s: PendingScan = { id, uid: opts.uid, mode: opts.mode, images, startedAt: id };
    await savePending(s);
    set(id, { pct: 40 });
    await runScan(s, opts);
  })();
  return id;
}

/** On app open: finish scans that were interrupted (app closed, reloaded, or killed in the background). */
export async function resumeScans(uid: string, ctx: Ctx) {
  for (const s of await pendingFor(uid)) {
    if (running.has(s.id) || jobs.some((j) => j.id === s.id)) continue;
    add({ id: s.id, label: `Finishing your ${WHAT[s.mode]}`, stage: "Picking up where Rail left off…", pct: 40 });
    void runScan(s, ctx);
  }
}
