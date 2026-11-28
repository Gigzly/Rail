import { useEffect, useState } from "react";
import { fileToJpeg } from "./components/CameraCapture";
import { sb } from "./supabase";

/** Background scans (wardrobe video, pile photo, receipt): the person keeps going while Rail works. */
export type Job = { id: number; label: string; stage: string; pct: number; done?: boolean; error?: string };
let jobs: Job[] = [];
const subs = new Set<(j: Job[]) => void>();
const emit = () => subs.forEach((f) => f([...jobs]));
const set = (id: number, patch: Partial<Job>) => { jobs = jobs.map((j) => (j.id === id ? { ...j, ...patch } : j)); emit(); };
const drop = (id: number, ms: number) => setTimeout(() => { jobs = jobs.filter((j) => j.id !== id); emit(); }, ms);

export function useJobs() {
  const [list, setList] = useState<Job[]>(jobs);
  useEffect(() => { subs.add(setList); return () => { subs.delete(setList); }; }, []);
  return list;
}

const timeout = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);

/** Pull a few small frames out of a video. Each step has a timeout so a stubborn file can't hang the app. */
async function videoFrames(file: Blob, n: number, onFrame: (i: number) => void): Promise<string[]> {
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
  try {
    await timeout(new Promise((res, rej) => { v.onloadeddata = res; v.onerror = rej; v.load(); }), 12000);
    const dur = isFinite(v.duration) && v.duration > 0 ? v.duration : 5;
    const out: string[] = [];
    for (let i = 0; i < n; i++) {
      v.currentTime = Math.min(dur - 0.05, (dur * (i + 0.5)) / n);
      try { await timeout(new Promise((res) => { v.onseeked = res; }), 4000); } catch { continue; }
      const s = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
      const c = document.createElement("canvas"); c.width = Math.round(v.videoWidth * s); c.height = Math.round(v.videoHeight * s);
      c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
      out.push(c.toDataURL("image/jpeg", 0.75).split(",")[1]);
      onFrame(i + 1);
    }
    return out;
  } finally { URL.revokeObjectURL(url); v.removeAttribute("src"); }
}

type Found = { name: string; category: string; color: string; color_name?: string; size?: string; brand?: string; waterproof?: boolean };

/** `frames` (already-picked JPEGs from the in-app recorder) skips decoding a video file. */
export function startScan(opts: { mode: "video" | "pile" | "receipt"; file?: File; frames?: string[]; uid: string; bootstrapped: boolean; reload: () => Promise<void> }) {
  const id = Date.now();
  const label = { video: "Scanning your wardrobe video", pile: "Reading your photo", receipt: "Reading your receipt" }[opts.mode];
  jobs = [...jobs, { id, label, stage: "Preparing…", pct: 5 }]; emit();
  const say = (body: string) => sb.rpc("rail_ob", { p_sender: "rail", p_body: body });
  void (async () => {
    try {
      let images: string[];
      if (opts.frames?.length) {
        images = opts.frames;
        set(id, { pct: 35 });
      } else if (!opts.file) {
        throw new Error("nothing to scan");
      } else if (opts.mode === "video") {
        set(id, { stage: "Picking frames…", pct: 10 });
        images = await videoFrames(opts.file, 8, (i) => set(id, { pct: 10 + i * 6 }));
        if (!images.length) throw new Error("no frames");
      } else {
        images = [await fileToJpeg(opts.file, 1024)];
        set(id, { pct: 35 });
      }
      set(id, { stage: "Rail is spotting your clothes…", pct: 60 });
      const { data, error } = await timeout(sb.functions.invoke("rail-ai", { body: { mode: opts.mode, images: images.map((d) => ({ data: d, media_type: "image/jpeg" })) } }), 60000);
      if (error) throw error;
      const items = (data?.items ?? []) as Found[];
      if (!items.length) { set(id, { stage: "No clothes spotted", pct: 100, done: true }); await say("I couldn't spot any clothes in that one. Try again in better light, or snap items one by one."); await opts.reload(); drop(id, 4000); return; }
      set(id, { stage: `Adding ${items.length} items…`, pct: 88 });
      const since = new Date(Date.now() - 5000).toISOString();
      const r = await sb.rpc("rail_add_items", { p_items: items.map((f) => ({ ...f, source: opts.mode, wear_count: 0, last_worn: null })) });
      if (r.error) throw r.error;
      if (opts.bootstrapped) await sb.rpc("rail_plan_week");
      const names = items.slice(0, 6).map((i) => i.name.toLowerCase()).join(", ");
      await say(`Done. Added ${items.length} item${items.length === 1 ? "" : "s"} from your ${opts.mode === "video" ? "wardrobe video" : opts.mode}: ${names}${items.length > 6 ? "…" : "."}${data?.demo ? " (Demo scan: the AI key isn't set yet, so these are example items.)" : ""} You can edit them in My wardrobe.`);
      set(id, { stage: `Added ${items.length} items`, pct: 100, done: true });
      await opts.reload();
      drop(id, 3500);
      // Look up real shop photos for the new items (needs the AI key).
      void sb.from("items").select("id").eq("owner", opts.uid).eq("source", opts.mode).gte("created_at", since).then(({ data: rows }) => {
        const ids = (rows ?? []).map((x: { id: string }) => x.id);
        if (ids.length) void sb.functions.invoke("rail-ai", { body: { mode: "image", item_ids: ids } }).then(() => opts.reload());
      });
    } catch (e) {
      console.error("scan failed", e);
      set(id, { stage: "Couldn't read that", pct: 100, done: true, error: "failed" });
      await say(opts.mode === "video" ? "That video wouldn't open on my side. Try a shorter clip (10–20 seconds), or snap a few items instead." : "I couldn't read that photo. Try again with better light.");
      await opts.reload();
      drop(id, 5000);
    }
  })();
  return id;
}
