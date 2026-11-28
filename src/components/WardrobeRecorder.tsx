import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icons";
import { Portal } from "./ui";
import { contrast, gray, pickFrames, sharpness, signature, type Frame } from "../frameFilter";

const MAX_SECONDS = 30;
const WINDOW_MS = 1000; // one frame per second goes forward…
const TICK_MS = 250;    // …the sharpest of the four looked at in that second
const AW = 160;         // width of the analysis image
const OUT = 640;        // longest side of frames sent to the model

const fmt = (s: number) => `0:${String(Math.floor(s)).padStart(2, "0")}`;

/**
 * In-app wardrobe sweep. Records nothing to a file: it samples the live camera, keeps the sharpest frame of each
 * second, then drops blurry and near-duplicate frames before handing the rest back.
 */
export default function WardrobeRecorder({ onDone, onPickFile, onClose }: {
  onDone: (jpegs: string[], stats: { seen: number; kept: number }) => void;
  onPickFile: (f: File) => void;
  onClose: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<number | null>(null);
  const frames = useRef<Frame[]>([]);
  const win = useRef<{ start: number; best: Omit<Frame, "jpeg"> | null }>({ start: 0, best: null });
  const started = useRef(0);
  const canvases = useRef<{ a: HTMLCanvasElement; b: HTMLCanvasElement } | null>(null);

  const [err, setErr] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [rec, setRec] = useState(false);
  const [secs, setSecs] = useState(0);
  const [count, setCount] = useState(0);
  const [slow, setSlow] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("unsupported");
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false });
        if (dead) { s.getTracks().forEach((t) => t.stop()); return; }
        stream.current = s;
        if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => undefined); }
        setReady(true);
      } catch (e) {
        setErr((e as Error).name === "NotAllowedError"
          ? "Camera access is off. Allow the camera for this site in your browser settings, or choose a video instead."
          : "Your camera isn't available here. Choose a video instead.");
      }
    })();
    return () => {
      dead = true;
      if (timer.current) window.clearInterval(timer.current);
      stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null;
    };
  }, []);

  /** Close the current 1-second window: encode its sharpest frame. */
  const flush = () => {
    const best = win.current.best, c = canvases.current;
    if (best && c) {
      frames.current.push({ ...best, jpeg: c.b.toDataURL("image/jpeg", 0.8).split(",")[1] });
      setCount(frames.current.length);
      const sharps = frames.current.map((f) => f.sharp).sort((x, y) => x - y);
      setSlow(sharps.length >= 3 && best.sharp < sharps[sharps.length >> 1] * 0.4);
    }
    win.current = { start: performance.now(), best: null };
  };

  const tick = () => {
    const v = video.current, c = canvases.current;
    if (!v || !c || !v.videoWidth) return;
    const now = performance.now();
    const elapsed = (now - started.current) / 1000;
    setSecs(elapsed);
    if (elapsed >= MAX_SECONDS) { stop(); return; }

    const actx = c.a.getContext("2d", { willReadFrequently: true })!;
    actx.drawImage(v, 0, 0, c.a.width, c.a.height);
    const px = actx.getImageData(0, 0, c.a.width, c.a.height).data;
    const g = gray(px, c.a.width, c.a.height);
    const s = sharpness(g, c.a.width, c.a.height);
    if (!win.current.best || s > win.current.best.sharp) {
      win.current.best = { sharp: s, contrast: contrast(g), sig: signature(px, c.a.width, c.a.height), t: now };
      c.b.getContext("2d")!.drawImage(v, 0, 0, c.b.width, c.b.height);
    }
    if (now - win.current.start >= WINDOW_MS) flush();
  };

  const start = () => {
    const v = video.current; if (!v || !v.videoWidth) return;
    const a = document.createElement("canvas"); a.width = AW; a.height = Math.max(1, Math.round((AW * v.videoHeight) / v.videoWidth));
    const k = Math.min(1, OUT / Math.max(v.videoWidth, v.videoHeight));
    const b = document.createElement("canvas"); b.width = Math.round(v.videoWidth * k); b.height = Math.round(v.videoHeight * k);
    canvases.current = { a, b };
    frames.current = []; setCount(0); setSecs(0); setSlow(false); setNote(null);
    started.current = performance.now();
    win.current = { start: started.current, best: null };
    setRec(true);
    timer.current = window.setInterval(tick, TICK_MS);
  };

  function stop() {
    if (timer.current) { window.clearInterval(timer.current); timer.current = null; }
    setRec(false);
    flush();
    const seen = frames.current.length;
    const keep = pickFrames(frames.current);
    if (seen < 2 || !keep.length) { setNote("That was too short. Film a slow 10–20 second sweep."); return; }
    stream.current?.getTracks().forEach((t) => t.stop());
    onDone(keep.map((f) => f.jpeg), { seen, kept: keep.length });
  }

  const hint = note ? <span style={{ color: "#FCA5A5" }}>{note}</span>
    : rec ? (slow ? <span style={{ color: "#FCD34D" }}>Slow down a little, that bit was blurry</span> : "Move slowly along the rail and shelves. Tap stop when you're done.")
    : "Film a slow 10–20 second sweep of your wardrobe. Rail scans it in the background while you carry on.";

  return (
    <Portal>
      <div className="cam live">
        <div className="camTop">
          <button className="ib glass" onClick={() => { if (rec) { if (timer.current) window.clearInterval(timer.current); setRec(false); } onClose(); }} aria-label="Close"><Icon name="x" /></button>
          <span>Wardrobe video</span>
          <span style={{ width: 40 }} />
        </div>
        <div className="camView">
          {err ? <div className="camErr"><Icon name="camera" size={34} /><div>{err}</div></div>
            : <>
                <video ref={video} playsInline muted autoPlay style={{ opacity: ready ? 1 : 0 }} />
                {rec && <div className="recBadge"><i />{fmt(secs)} / {fmt(MAX_SECONDS)}<span>{count} frame{count === 1 ? "" : "s"}</span></div>}
              </>}
        </div>
        <div className="camHint" aria-live="polite">{hint}</div>
        <div className="camBar">
          <label className="btn g s" style={{ background: "rgba(255,255,255,.1)", color: "#fff", borderColor: "transparent", visibility: rec ? "hidden" : undefined }}>
            Upload<input type="file" accept="video/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onPickFile(f); }} />
          </label>
          <button className={"recBtn" + (rec ? " on" : "")} disabled={!!err || !ready} onClick={() => (rec ? stop() : start())} aria-label={rec ? "Stop recording" : "Start recording"}><i /></button>
          <span style={{ minWidth: 64 }} />
        </div>
      </div>
    </Portal>
  );
}
