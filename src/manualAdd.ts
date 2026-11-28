import { useEffect, useState } from "react";

/**
 * Open the "Add manually" form from anywhere: a failed scan in the job bar, or the button on Rail's chat message.
 * `ManualAddHost` (in App.tsx) listens and shows AddClothes in manual mode.
 */
type Request = { photo?: string | null };
let current: Request | null = null;
const subs = new Set<(r: Request | null) => void>();

export function openManualAdd(req: Request = {}) { current = req; subs.forEach((f) => f(current)); }
export function closeManualAdd() { current = null; subs.forEach((f) => f(null)); }

export function useManualAdd() {
  const [req, setReq] = useState<Request | null>(current);
  useEffect(() => { subs.add(setReq); return () => { subs.delete(setReq); }; }, []);
  return req;
}

/** Chat button that opens the manual form (attached to Rail's scan-failure messages via rail_message_action). */
export const MANUAL_ACTION = { label: "Add manually", open: "add_manual" } as const;
