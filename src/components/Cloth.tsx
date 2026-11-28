import { useId } from "react";
import type { Item } from "../types";

export type ClothType = "tee" | "knit" | "overshirt" | "rain" | "bomber" | "stripe" | "jeans" | "boot" | "shoe" | "dress";

export function clothType(it: Pick<Item, "category" | "name" | "waterproof">): ClothType {
  const n = it.name.toLowerCase();
  switch (it.category) {
    case "jacket": return it.waterproof || /rain|parka|trench|mac/.test(n) ? "rain" : /shirt/.test(n) ? "overshirt" : "bomber";
    case "bottom": return "jeans";
    case "shoes": return /boot/.test(n) ? "boot" : "shoe";
    case "dress": return "dress";
    default:
      if (/stripe/.test(n)) return "stripe";
      if (/jumper|knit|hoodie|sweat|cardigan|fleece/.test(n)) return "knit";
      if (/shirt|blouse|overshirt/.test(n) && !/t-shirt|tshirt/.test(n)) return "overshirt";
      return "tee";
  }
}

/** Lighten (+) or darken (-) a hex colour. */
function shade(hex: string, amt: number) {
  const h = /^#[0-9a-f]{6}$/i.test(hex) ? hex : "#888888";
  const n = parseInt(h.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(amt >= 0 ? c + (255 - c) * amt : c * (1 + amt))));
  const r = f(n >> 16), g = f((n >> 8) & 255), b = f(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}
const light = (hex: string) => { const n = parseInt((/^#[0-9a-f]{6}$/i.test(hex) ? hex : "#888888").slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150; };

// Flat-lay garment shapes (viewBox 0 0 100 100)
const TEE = "M36 14 Q50 21 64 14 L80 20 Q86 22 89 30 L92 40 L78 45 L74 37 L74 86 Q74 89 71 89 L29 89 Q26 89 26 86 L26 37 L22 45 L8 40 L11 30 Q14 22 20 20 Z";
const LONG = "M37 13 Q50 20 63 13 L77 18 Q84 21 86 30 L92 79 Q92 82 89 82 L82 83 Q79 83 79 80 L73 42 L73 86 Q73 89 70 89 L30 89 Q27 89 27 86 L27 42 L21 80 Q21 83 18 83 L11 82 Q8 82 8 79 L14 30 Q16 21 23 18 Z";
const JEANS = "M28 10 L72 10 Q74 10 74 12 L80 88 Q80 91 77 91 L58 91 Q55 91 55 88 L50 40 L45 88 Q45 91 42 91 L23 91 Q20 91 20 88 L26 12 Q26 10 28 10 Z";
const DRESS = "M40 8 L42 8 L44 22 Q50 25 56 22 L58 8 L60 8 L61 24 Q67 30 65 40 L82 86 Q83 90 79 90 Q50 95 21 90 Q17 90 18 86 L35 40 Q33 30 39 24 Z";
const BOOT = "M28 10 L52 10 Q55 10 55 13 L55 52 Q58 60 74 64 Q90 67 91 79 L91 84 Q91 87 88 87 L27 87 Q24 87 24 84 L24 50 Q25 30 28 10 Z";
const SHOE = "M7 66 Q7 50 22 47 L42 44 Q52 43 59 50 Q71 55 85 57 Q95 59 95 68 L95 70 L7 70 Z";

export function ClothSvg({ type, color }: { type: ClothType; color: string }) {
  const id = useId().replace(/:/g, "");
  const c = /^#[0-9a-f]{6}$/i.test(color) ? color : "#888888";
  const dk = shade(c, -0.28), lt = shade(c, 0.22), seam = light(c) ? shade(c, -0.16) : shade(c, 0.18);
  const fill = `url(#g${id})`;
  const defs = (
    <defs>
      <linearGradient id={"g" + id} x1="0" y1="0" x2="0.6" y2="1">
        <stop offset="0" stopColor={lt} /><stop offset="0.55" stopColor={c} /><stop offset="1" stopColor={dk} />
      </linearGradient>
      <filter id={"s" + id} x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="1.6" stdDeviation="1.6" floodColor="#000" floodOpacity="0.16" /></filter>
    </defs>
  );
  let s: JSX.Element;
  switch (type) {
    case "knit":
      s = <><path d={LONG} fill={fill} /><path d="M27 84 L73 84 M8.6 77 L21.6 78 M78.4 78 L91.4 77" stroke={seam} strokeWidth={4} opacity={0.7} /><path d="M37 13 Q50 23 63 13" stroke={seam} strokeWidth={3.4} fill="none" /><path d="M33 48 Q50 52 67 48" stroke={dk} strokeWidth={0.8} opacity={0.35} fill="none" /></>; break;
    case "overshirt":
      s = <><path d={LONG} fill={fill} /><path d="M37 13 L44 25 L50 19 L56 25 L63 13" fill={lt} stroke={seam} strokeWidth={1} /><path d="M50 21 L50 89" stroke={seam} strokeWidth={1.3} />{[34, 46, 58, 70, 82].map((y) => <circle key={y} cx={53} cy={y} r={1.3} fill={seam} />)}<path d="M33 36 h11 v10 h-11 z" fill="none" stroke={seam} strokeWidth={1} /></>; break;
    case "rain":
      s = <><path d="M37 13 Q38 3 50 3 Q62 3 63 13 L77 18 Q84 21 86 30 L92 79 Q92 82 89 82 L82 83 Q79 83 79 80 L73 42 L73 90 L27 90 L27 42 L21 80 Q21 83 18 83 L11 82 Q8 82 8 79 L14 30 Q16 21 23 18 Z" fill={fill} /><path d="M41 14 Q42 7 50 7 Q58 7 59 14" fill="none" stroke={dk} strokeWidth={1.4} /><path d="M50 14 L50 90" stroke={seam} strokeWidth={1.6} /><path d="M30 56 l10 0 M60 56 l10 0" stroke={seam} strokeWidth={1.4} /><circle cx={46} cy={17} r={1} fill={seam} /><circle cx={54} cy={17} r={1} fill={seam} /></>; break;
    case "bomber":
      s = <><path d={LONG} fill={fill} /><path d="M27 82 L73 82 L73 88 Q73 89 72 89 L28 89 Q27 89 27 88 Z M8.5 76 L21.5 77 L21 80 Q21 83 18 83 L11 82 Q8 82 8 79 Z M78.5 77 L91.5 76 L92 79 Q92 82 89 82 L82 83 Q79 83 79 80 Z" fill={dk} opacity={0.9} /><path d="M37 13 Q50 22 63 13" stroke={dk} strokeWidth={4} fill="none" /><path d="M50 18 L50 82" stroke="#C9B27A" strokeWidth={1.4} /><path d="M66 30 l4 0" stroke={seam} strokeWidth={1.4} /></>; break;
    case "stripe":
      s = <><clipPath id={"c" + id}><path d={TEE} /></clipPath><path d={TEE} fill="#F4F2EC" /><g clipPath={`url(#c${id})`}>{Array.from({ length: 10 }, (_, i) => <rect key={i} x={0} y={18 + i * 7.5} width={100} height={3.6} fill={c} />)}<rect width="100" height="100" fill={`url(#g${id})`} opacity={0.25} /></g><path d="M36 14 Q50 21 64 14" stroke={c} strokeWidth={2.4} fill="none" /></>; break;
    case "jeans":
      s = <><path d={JEANS} fill={fill} /><path d="M26.4 17 L73.6 17" stroke={dk} strokeWidth={1.2} /><path d="M50 17 L50 38" stroke={seam} strokeWidth={1.2} /><path d="M30 20 Q34 28 42 26 M70 20 Q66 28 58 26" stroke={seam} strokeWidth={1} fill="none" /><circle cx={50} cy={13.5} r={1.4} fill="#C9B27A" /><path d="M23 86 L43 86 M57 86 L77 86" stroke={seam} strokeWidth={0.9} opacity={0.8} /></>; break;
    case "boot":
      s = <><path d={BOOT} fill={fill} /><path d="M24 80 L91 80 L91 84 Q91 87 88 87 L27 87 Q24 87 24 84 Z" fill={shade(c, -0.45)} /><path d="M40 14 Q38 32 41 50 L52 50 Q55 32 53 14 Z" fill={dk} opacity={0.55} /><path d="M28 10 L52 10" stroke={dk} strokeWidth={1.4} /></>; break;
    case "shoe":
      s = <><path d={SHOE} fill={fill} /><path d="M5 68 L96 68 Q97 74 93 76 L9 76 Q4 74 5 68 Z" fill={light(c) ? "#E7E5E2" : "#F2F1EE"} /><path d="M5 72 L96 72" stroke="#00000014" strokeWidth={1} />{[46, 51, 56].map((x, i) => <circle key={x} cx={x} cy={50 + i * 1.6} r={1.2} fill={seam} />)}<path d="M28 58 Q48 52 70 60" stroke={seam} strokeWidth={1.4} fill="none" opacity={0.7} /></>; break;
    case "dress":
      s = <><path d={DRESS} fill={fill} /><path d="M35 40 Q50 44 65 40" stroke={seam} strokeWidth={1} fill="none" /><path d="M40 52 Q38 70 30 88 M60 52 Q62 70 70 88" stroke={dk} strokeWidth={0.8} opacity={0.35} fill="none" /></>; break;
    default:
      s = <><path d={TEE} fill={fill} /><path d="M36 14 Q50 23 64 14" stroke={seam} strokeWidth={2.6} fill="none" /><path d="M26 37 L26 86 M74 37 L74 86" stroke={dk} strokeWidth={0.6} opacity={0.3} /></>;
  }
  return <svg viewBox="0 0 100 100" aria-hidden>{defs}<g filter={`url(#s${id})`}>{s}</g></svg>;
}

export function Cloth({ item }: { item: Pick<Item, "category" | "name" | "waterproof" | "color" | "image_url"> }) {
  if (item.image_url) return <img src={item.image_url} alt={item.name} loading="lazy" />;
  return <ClothSvg type={clothType(item)} color={item.color} />;
}
