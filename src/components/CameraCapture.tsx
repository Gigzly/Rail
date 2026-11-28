import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icons";
import { Portal } from "./ui";

/** Resize any image source to a JPEG (base64, no prefix). */
export function toJpeg(src: CanvasImageSource, w: number, h: number, max = 1280, mirror = false) {
  const s = Math.min(1, max / Math.max(w, h));
  const c = document.createElement("canvas"); c.width = Math.round(w * s); c.height = Math.round(h * s);
  const ctx = c.getContext("2d")!;
  if (mirror) { ctx.translate(c.width, 0); ctx.scale(-1, 1); }
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.85).split(",")[1];
}
export async function fileToJpeg(file: Blob, max = 1280): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    return toJpeg(img, img.naturalWidth, img.naturalHeight, max);
  } finally { URL.revokeObjectURL(url); }
}

/** Full-screen live camera with a body guide and self-timer. Falls back to the photo picker. */
export default function CameraCapture({ title, hint, onCapture, onClose }: { title: string; hint: string; onCapture: (jpegBase64: string) => Promise<void> | void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [err, setErr] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [timer, setTimer] = useState(3);
  const [count, setCount] = useState<number | null>(null);
  const [shot, setShot] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);

  useEffect(() => {
    let dead = false;
    setReady(false);
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("unsupported");
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 } }, audio: false });
        if (dead) { s.getTracks().forEach((t) => t.stop()); return; }
        stream.current = s;
        if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => undefined); }
        setReady(true); setErr(null);
      } catch (e) {
        const name = (e as Error).name;
        setErr(name === "NotAllowedError" ? "Camera access is off. Allow the camera for this site in your browser settings, or choose a photo instead." : "Your camera isn't available here. Choose a photo instead.");
      }
    })();
    return () => { dead = true; stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  }, [facing]);

  const take = () => {
    const v = video.current; if (!v || !v.videoWidth) return;
    setShot(toJpeg(v, v.videoWidth, v.videoHeight, 1080, facing === "user"));
    v.pause();
  };
  const retake = () => { setShot(null); setSaveErr(null); void video.current?.play().catch(() => undefined); };
  const use = async () => {
    if (!shot || saving) return;
    setSaving(true); setSaveErr(null);
    try {
      await Promise.race([Promise.resolve(onCapture(shot)), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 25000))]);
    } catch {
      setSaveErr("Couldn't save your photo. Check your connection and try again.");
      setSaving(false);
    }
  };
  const shoot = () => {
    if (!timer) { take(); return; }
    let n = timer; setCount(n);
    const t = window.setInterval(() => { n -= 1; if (n <= 0) { window.clearInterval(t); setCount(null); take(); } else setCount(n); }, 1000);
  };
  const pick = async (f?: File) => { if (f) setShot(await fileToJpeg(f, 1080)); };

  return (
    <Portal>
    <div className="cam live">
      <div className="camTop">
        <button className="ib glass" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        <span>{title}</span>
        {!shot && !err ? <button className="ib glass" onClick={() => setFacing((f) => (f === "user" ? "environment" : "user"))} aria-label="Switch camera"><Icon name="flip" /></button> : <span style={{ width: 40 }} />}
      </div>
      <div className="camView">
        {err && !shot ? <div className="camErr"><Icon name="camera" size={34} /><div>{err}</div></div>
          : <>
              <video ref={video} playsInline muted autoPlay style={{ transform: facing === "user" ? "scaleX(-1)" : undefined, opacity: ready && !shot ? 1 : 0 }} />
              {shot && <img className="camShot" src={"data:image/jpeg;base64," + shot} alt="Your photo" />}
              {!shot && <svg className="guide" viewBox="0 0 200 400" preserveAspectRatio="xMidYMid meet" aria-hidden>
                <path d="M100 28 a22 26 0 1 1 -0.1 0 Z M70 108 Q100 96 130 108 L148 150 L152 232 M70 108 L52 150 L48 232 M72 108 L70 238 L72 372 M128 108 L130 238 L128 372 M70 238 L130 238 M100 270 L100 372" fill="none" stroke="#fff" strokeWidth="2" strokeDasharray="5 6" opacity=".55" />
              </svg>}
              {count !== null && !shot && <div className="countdown">{count}</div>}
            </>}
      </div>
      <div className="camHint">{saveErr ? <span style={{ color: "#FCA5A5" }}>{saveErr}</span> : shot ? (saving ? "Saving your photo…" : "Happy with it?") : hint}</div>
      <div className={"camBar" + (shot ? " review" : "")}>
        {shot ? <>
          <button className="btn l big" disabled={saving} onClick={() => void use()}>{saving ? <span className="spin" /> : "Use this photo"}</button>
          <button className="btn big camGhost" disabled={saving} onClick={retake}>Retake</button>
        </> : <>
          <label className="btn g s" style={{ background: "rgba(255,255,255,.1)", color: "#fff", borderColor: "transparent" }}>
            Upload<input type="file" accept="image/*" hidden onChange={(e) => void pick(e.target.files?.[0])} />
          </label>
          <button className="shutter" disabled={!!err || !ready || count !== null} onClick={shoot} aria-label="Take photo"><i /></button>
          <button className="btn g s" style={{ background: "rgba(255,255,255,.1)", color: "#fff", borderColor: "transparent", minWidth: 64 }} onClick={() => setTimer((t) => (t === 0 ? 3 : t === 3 ? 10 : 0))} aria-label="Timer">{timer ? `${timer}s` : "Timer off"}</button>
        </>}
      </div>
    </div>
    </Portal>
  );
}
