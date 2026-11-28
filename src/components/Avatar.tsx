import { useId } from "react";
import type { Item } from "../types";
import { Cloth, clothType } from "./Cloth";

type Props = { skin: string; hair: string; top?: Item | null; bottom?: Item | null; jacket?: Item | null; shoes?: Item | null; dress?: Item | null };

const sh = (hex: string, amt: number) => {
  const h = /^#[0-9a-f]{6}$/i.test(hex) ? hex : "#888888";
  const n = parseInt(h.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(amt >= 0 ? c + (255 - c) * amt : c * (1 + amt))));
  return `#${((f(n >> 16) << 16) | (f((n >> 8) & 255) << 8) | f(n & 255)).toString(16).padStart(6, "0")}`;
};

/** Minimal, faceless fashion figure wearing the outfit. */
export function AvatarSvg({ skin, hair, top, bottom, jacket, shoes, dress }: Props) {
  const id = useId().replace(/:/g, "");
  const longSleeve = top ? ["knit", "overshirt"].includes(clothType(top)) : false;
  const topCol = top?.color ?? "#F3F2EF";
  const botCol = bottom?.color ?? "#2B2B2E";
  const shoeCol = shoes?.color ?? "#F4F4F2";
  const g = (k: string, c: string) => (
    <linearGradient id={k + id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={sh(c, 0.18)} /><stop offset="0.6" stopColor={c} /><stop offset="1" stopColor={sh(c, -0.22)} /></linearGradient>
  );
  return (
    <svg viewBox="0 0 200 400" aria-hidden>
      <defs>{g("sk", skin)}{g("tp", topCol)}{g("bt", botCol)}{g("jk", jacket?.color ?? "#333")}{g("dr", dress?.color ?? "#222")}</defs>
      <ellipse cx="100" cy="392" rx="58" ry="5" fill="#000" opacity="0.08" />
      {/* arms + legs */}
      <path d="M68 116 Q56 122 54 150 L50 236" stroke={`url(#sk${id})`} strokeWidth={13} strokeLinecap="round" fill="none" />
      <path d="M132 116 Q144 122 146 150 L150 236" stroke={`url(#sk${id})`} strokeWidth={13} strokeLinecap="round" fill="none" />
      {dress ? (
        <><path d="M78 104 L122 104 L126 150 Q124 176 121 186 L150 332 Q100 344 50 332 L79 186 Q76 176 74 150 Z" fill={`url(#dr${id})`} />
          <rect x="82" y="330" width="11" height="44" rx="5" fill={`url(#sk${id})`} /><rect x="107" y="330" width="11" height="44" rx="5" fill={`url(#sk${id})`} /></>
      ) : (
        <>
          <path d="M72 232 L128 232 L131 372 Q131 376 127 376 L108 376 Q105 376 105 372 L100 268 L95 372 Q95 376 92 376 L73 376 Q69 376 69 372 Z" fill={`url(#bt${id})`} />
          {longSleeve ? (
            <path d="M70 108 L88 102 Q100 110 112 102 L130 108 Q144 114 147 146 L153 228 L141 231 L134 152 L133 238 L67 238 L66 152 L59 231 L47 228 L53 146 Q56 114 70 108Z" fill={`url(#tp${id})`} />
          ) : (
            <path d="M70 108 L88 102 Q100 110 112 102 L130 108 L146 146 L135 151 L130 136 L131 238 L69 238 L70 136 L65 151 L54 146 Z" fill={`url(#tp${id})`} />
          )}
        </>
      )}
      {/* shoes */}
      <path d="M68 370 L96 370 L97 382 Q97 388 91 388 L60 388 Q56 382 68 370Z" fill={shoeCol} stroke="#00000018" />
      <path d="M104 370 L132 370 Q144 382 140 388 L109 388 Q103 388 103 382Z" fill={shoeCol} stroke="#00000018" />
      {jacket && (
        <g fill={`url(#jk${id})`}>
          <path d="M68 106 Q53 112 50 146 L44 230 L58 233 L66 152Z" /><path d="M132 106 Q147 112 150 146 L156 230 L142 233 L134 152Z" />
          <path d="M68 104 L92 100 L95 252 L64 252 Q62 180 68 104Z" /><path d="M132 104 L108 100 L105 252 L136 252 Q138 180 132 104Z" />
        </g>
      )}
      {/* neck, head, hair */}
      <rect x="93" y="86" width="14" height="20" rx="6" fill={`url(#sk${id})`} />
      <ellipse cx="100" cy="62" rx="22" ry="27" fill={`url(#sk${id})`} />
      <path d="M77 60 Q76 32 100 31 Q124 32 123 60 Q116 44 100 44 Q86 44 77 60Z" fill={hair} />
    </svg>
  );
}

/** The outfit preview: the person's photo (with the pieces beside it) or the figure. */
export function Avatar(p: Props & { w: number; h: number; rain?: boolean; photo?: string | null }) {
  if (p.photo) {
    const pieces = [p.jacket, p.top, p.bottom, p.shoes].filter(Boolean) as Item[];
    return (
      <div className={"av photo" + (p.rain ? " wet" : "")} style={{ width: p.w, height: p.h }}>
        <img src={p.photo} alt="You" />
        {p.rain && <div className="rain" />}
        {pieces.length > 0 && <div className="avPieces">{pieces.slice(0, 4).map((i) => <span key={i.id}><Cloth item={i} /></span>)}</div>}
      </div>
    );
  }
  return (
    <div className={"av" + (p.rain ? " wet" : "")} style={{ width: p.w, height: p.h }}>
      {p.rain && <div className="rain" />}
      <AvatarSvg {...p} />
    </div>
  );
}
