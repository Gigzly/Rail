import { useEffect, useRef, useState } from "react";
import { parseFriendCode } from "../friendLink";
import { Icon } from "./Icons";
import { Portal } from "./ui";

type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };
declare global { interface Window { BarcodeDetector?: new (o: { formats: string[] }) => Detector } }

/**
 * Camera view that reads a friend QR. Uses the browser's BarcodeDetector where there is one (Chrome, Android) and
 * jsQR otherwise (iOS Safari), loaded only when the scanner opens.
 */
export default function QrScanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState<string | null>(null);
  const [hint, setHint] = useState("Point the camera at your friend's Rail QR code.");
  const done = useRef(false);

  useEffect(() => {
    let stream: MediaStream | null = null, timer = 0, dead = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("unsupported");
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        if (dead) return;
        const v = video.current!;
        v.srcObject = stream; await v.play().catch(() => undefined);
        let native: Detector | null = null;
        try { if (window.BarcodeDetector) native = new window.BarcodeDetector({ formats: ["qr_code"] }); } catch { native = null; }
        const jsQR = native ? null : (await import("jsqr")).default;
        const tick = async () => {
          if (dead || done.current || !v.videoWidth) return;
          let text: string | null = null;
          try {
            if (native) text = (await native.detect(v))[0]?.rawValue ?? null;
            else if (jsQR && ctx) {
              const k = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
              canvas.width = Math.round(v.videoWidth * k); canvas.height = Math.round(v.videoHeight * k);
              ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
              const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
              text = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" })?.data ?? null;
            }
          } catch { /* a bad frame; try the next one */ }
          if (!text) return;
          const code = parseFriendCode(text);
          if (!code) { setHint("That QR isn't a Rail friend code."); return; }
          done.current = true;
          onCode(code);
        };
        timer = window.setInterval(() => void tick(), 250);
      } catch (e) {
        setErr((e as Error).name === "NotAllowedError"
          ? "Camera access is off. Allow the camera for this site in your browser settings, or type the code instead."
          : "Your camera isn't available here. Type the code instead.");
      }
    })();
    return () => { dead = true; window.clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, [onCode]);

  return (
    <Portal>
      <div className="cam live">
        <div className="camTop">
          <button className="ib glass" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
          <span>Scan a friend's QR</span>
          <span style={{ width: 40 }} />
        </div>
        <div className="camView" style={{ position: "relative" }}>
          {err ? <div className="camErr"><Icon name="camera" size={34} /><div>{err}</div></div>
            : <>
                <video ref={video} playsInline muted autoPlay />
                <div aria-hidden style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none" }}>
                  <div style={{ width: "62%", aspectRatio: "1", maxWidth: 280, border: "3px solid rgba(255,255,255,.9)", borderRadius: 24, boxShadow: "0 0 0 9999px rgba(0,0,0,.35)" }} />
                </div>
              </>}
        </div>
        <div className="camHint" aria-live="polite">{hint}</div>
      </div>
    </Portal>
  );
}
