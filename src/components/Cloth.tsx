import type { Item } from "../types";

const L = "M33 13 L43 9 Q50 15 57 9 L67 13 L83 27 L90 80 L79 82 L70 42 L70 90 Q50 93 30 90 L30 42 L21 82 L10 80 L17 27 Z";
const TEE = "M33 14 L43 10 Q50 17 57 10 L67 14 L86 29 L78 41 L69 36 L69 90 Q50 93 31 90 L31 36 L22 41 L14 29 Z";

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

export function ClothSvg({ type, color }: { type: ClothType; color: string }) {
  const dk = "#00000026";
  let s: JSX.Element;
  switch (type) {
    case "knit": s = <><path d={L} fill={color} stroke={dk} strokeWidth={2} /><path d="M31 85 Q50 88 69 85 M43 9 Q50 18 57 9" stroke="#00000030" strokeWidth={3} fill="none" /></>; break;
    case "overshirt": s = <><path d={L} fill={color} stroke={dk} strokeWidth={2} /><path d="M43 9 L50 20 L57 9 M50 20 L50 91" stroke="#00000040" strokeWidth={2} fill="none" /></>; break;
    case "rain": s = <><path d="M38 12 Q50 2 62 12 L67 14 L84 28 L91 82 L79 84 L71 44 L71 92 L29 92 L29 44 L21 84 L9 82 L16 28 L33 14 Z" fill={color} stroke={dk} strokeWidth={1.5} /><path d="M50 12 L50 92" stroke="#c7d0de" strokeWidth={2} /></>; break;
    case "bomber": s = <><path d={L} fill={color} stroke={dk} strokeWidth={2} /><rect x="30" y="83" width="40" height="8" fill="#00000035" /><path d="M50 12 L50 84" stroke="#c9b16a" strokeWidth={2.5} /></>; break;
    case "stripe": s = <><defs><pattern id={"sp" + color.slice(1)} width="10" height="10" patternUnits="userSpaceOnUse"><rect width="10" height="10" fill="#f3f1ea" /><rect width="10" height="4.5" fill={color} /></pattern></defs><path d={TEE} fill={`url(#sp${color.slice(1)})`} stroke={dk} strokeWidth={2} /></>; break;
    case "jeans": s = <path d="M29 8 L71 8 L75 92 L56 92 L50 38 L44 92 L25 92 Z" fill={color} stroke={dk} strokeWidth={2} />; break;
    case "boot": s = <path d="M30 12 L52 12 L53 56 Q57 64 78 68 Q90 70 90 81 L90 86 L28 86 Q26 50 30 12 Z" fill={color} stroke={dk} strokeWidth={1.5} />; break;
    case "shoe": s = <><path d="M8 62 Q9 46 24 44 L46 42 Q56 42 62 50 Q76 56 88 58 Q95 61 94 70 L8 70 Z" fill={color} stroke="#00000035" strokeWidth={2} /><rect x="6" y="69" width="90" height="7" rx="2" fill="#d4d4d4" /></>; break;
    case "dress": s = <path d="M41 8 L59 8 L60 24 Q67 32 64 42 L83 90 Q50 96 17 90 L36 42 Q33 32 40 24 Z" fill={color} stroke={dk} strokeWidth={1.5} />; break;
    default: s = <path d={TEE} fill={color} stroke={dk} strokeWidth={2} />;
  }
  return <svg viewBox="0 0 100 100">{s}</svg>;
}

export function Cloth({ item }: { item: Pick<Item, "category" | "name" | "waterproof" | "color" | "image_url"> }) {
  if (item.image_url) return <img src={item.image_url} alt={item.name} />;
  return <ClothSvg type={clothType(item)} color={item.color} />;
}
