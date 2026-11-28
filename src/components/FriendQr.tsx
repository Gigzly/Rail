import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { friendLink } from "../friendLink";

/** Your friend QR: a link that adds you as a friend when scanned (in Rail, or with the phone's camera). */
export default function FriendQr({ code, size = 200 }: { code: string; size?: number }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(friendLink(window.location.origin, code), { width: size * 2, margin: 1, errorCorrectionLevel: "M", color: { dark: "#0A0A0B", light: "#FFFFFF" } })
      .then((u) => { if (live) setSrc(u); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [code, size]);
  return (
    <div style={{ width: size, height: size, borderRadius: 16, background: "#fff", border: "1px solid var(--line)", display: "flex", alignItems: "center", justifyContent: "center", padding: 8, flex: "none" }}>
      {src ? <img src={src} alt={`QR code for friend code ${code}`} width={size - 16} height={size - 16} style={{ display: "block" }} />
        : failed ? <span className="t2" style={{ textAlign: "center" }}>Couldn't make the QR. Share your code instead.</span>
        : <span className="spin" />}
    </div>
  );
}
