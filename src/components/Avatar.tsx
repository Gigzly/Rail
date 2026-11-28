import type { Item } from "../types";
import { clothType } from "./Cloth";

type Props = { skin: string; hair: string; top?: Item | null; bottom?: Item | null; jacket?: Item | null; shoes?: Item | null; dress?: Item | null };

export function AvatarSvg({ skin, hair, top, bottom, jacket, shoes, dress }: Props) {
  const SK = skin, HR = hair;
  const longSleeve = top ? ["knit", "overshirt"].includes(clothType(top)) : false;
  const topCol = top?.color ?? "#f7f7f7";
  const botCol = bottom?.color ?? "#2b2b2e";
  const shoeCol = shoes?.color ?? "#f6f6f6";
  return (
    <svg viewBox="0 0 200 400" aria-hidden>
      <path d="M60 64 Q56 18 100 16 Q144 18 140 64 Q132 40 100 40 Q68 40 60 64Z" fill={HR} />
      <path d="M66 124 L47 238" stroke={SK} strokeWidth={18} strokeLinecap="round" />
      <path d="M134 124 L153 238" stroke={SK} strokeWidth={18} strokeLinecap="round" />
      {dress ? (
        <path d="M70 108 L130 108 L134 150 Q132 180 128 190 L160 330 Q100 345 40 330 L72 190 Q68 180 66 150 Z" fill={dress.color} stroke="#00000022" strokeWidth={1.5} />
      ) : (
        <>
          {longSleeve ? (
            <path d="M64 112 L86 106 Q100 116 114 106 L136 112 Q152 120 156 150 L163 234 L145 238 L136 152 L136 242 L64 242 L64 152 L55 238 L37 234 L44 150 Q48 120 64 112Z" fill={topCol} stroke="#00000022" strokeWidth={1.5} />
          ) : (
            <path d="M64 112 L86 106 Q100 116 114 106 L136 112 L156 150 L140 158 L134 140 L134 240 L66 240 L66 140 L60 158 L44 150 Z" fill={topCol} stroke="#00000022" strokeWidth={1.5} />
          )}
          <path d="M66 236 L134 236 L137 372 L106 372 L100 272 L94 372 L63 372 Z" fill={botCol} />
        </>
      )}
      {dress && <><rect x="74" y="330" width="14" height="40" fill={SK} /><rect x="112" y="330" width="14" height="40" fill={SK} /></>}
      <path d="M58 368 L96 368 L98 382 Q98 390 90 390 L50 390 Q46 382 58 368Z" fill={shoeCol} stroke="#00000025" />
      <path d="M104 368 L142 368 Q154 382 150 390 L110 390 Q102 390 102 382Z" fill={shoeCol} stroke="#00000025" />
      {jacket && (
        <g fill={jacket.color}>
          <path d="M62 112 Q46 118 42 150 L35 236 L55 240 L64 152Z" /><path d="M138 112 Q154 118 158 150 L165 236 L145 240 L136 152Z" />
          <path d="M62 110 L90 106 L94 256 L58 256 Q55 180 62 110Z" /><path d="M138 110 L110 106 L106 256 L142 256 Q145 180 138 110Z" />
          <path d="M70 108 Q100 88 130 108 L122 118 Q100 104 78 118Z" opacity={0.85} />
        </g>
      )}
      <rect x="90" y="96" width="20" height="16" fill={SK} opacity={0.9} />
      <ellipse cx="100" cy="66" rx="33" ry="39" fill={SK} />
      <path d="M66 56 Q70 26 100 26 Q130 26 135 58 Q118 42 96 46 Q80 48 66 56Z" fill={HR} />
      <circle cx="88" cy="70" r="3.4" fill="#2a1a10" /><circle cx="112" cy="70" r="3.4" fill="#2a1a10" />
      <path d="M89 85 Q100 93 111 85" stroke="#7a4a30" strokeWidth={3} fill="none" strokeLinecap="round" />
      <circle cx="46" cy="244" r="9" fill={SK} /><circle cx="154" cy="244" r="9" fill={SK} />
    </svg>
  );
}

export function Avatar(p: Props & { w: number; h: number; rain?: boolean }) {
  return (
    <div className={"av" + (p.rain ? " wet" : "")} style={{ width: p.w, height: p.h }}>
      {p.rain && <div className="rain" />}
      <AvatarSvg {...p} />
    </div>
  );
}
