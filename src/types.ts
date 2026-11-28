import type { Sizes } from "./sizes";

export type Profile = {
  id: string; name: string; skin: string; hair: string; friend_code: string; balance: number;
  autopilot: "all" | "money" | "full"; floor_pct: number; spend_limit: number;
  calendar_connected: boolean; calendar_google: boolean; gmail_connected: boolean; vinted_connected: boolean; bootstrapped: boolean; is_bot: boolean;
  sizes: Sizes; photo_url: string | null; avatar_url: string | null; avatar_mode: "avatar" | "photo";
  vinted_username: string | null; card_brand: string | null; card_last4: string | null; onboard_step: number;
};
export type Category = "top" | "bottom" | "jacket" | "shoes" | "dress" | "other";
export type Item = {
  id: string; owner: string; name: string; category: Category; color: string; color_name: string | null;
  size: string | null; brand: string | null; waterproof: boolean; wear_count: number; last_worn: string | null;
  keep: boolean; status: "owned" | "listed" | "sold" | "lent" | "arriving"; shareable: boolean; image_url: string | null; photo_source?: string | null; plan_ready?: boolean; photo_tried?: boolean;
  source: string; created_at: string;
};
export type RailEvent = {
  id: string; owner: string; title: string; starts_at: string; ends_at?: string | null; google_event_id?: string | null; kind: string; rain: boolean; temp: number; wx: string;
  outfit: { top?: string; bottom?: string; shoes?: string; jacket?: string }; status: "planned" | "ready" | "gap" | "sorted" | "errand"; look_url?: string | null; look_key?: string | null;
};
export type Approval = {
  id: string; owner: string; kind: "borrow" | "sell_batch" | "offer" | "buy" | "lend"; title: string; body: string;
  payload: Record<string, any>; status: "pending" | "approved" | "declined" | "expired"; created_at: string;
};
export type BorrowRequest = {
  id: string; item_id: string; lender_id: string; borrower_id: string; event_id: string | null;
  status: "pending" | "accepted" | "declined" | "returned"; pickup_at: string | null; return_by: string | null; created_at: string;
};
export type Listing = {
  id: string; item_id: string; owner: string; price: number; floor: number; platform: string;
  status: "live" | "sold" | "withdrawn"; watchers: number; dropped: boolean; sold_price: number | null; created_at: string;
};
export type Offer = { id: string; listing_id: string; buyer_name: string; amount: number; counter: number | null; status: string; created_at: string };
export type Purchase = { id: string; item_id: string | null; price: number; status: "arriving" | "delivered"; created_at: string };
export type Thread = { id: string; kind: "rail" | "friend" | "buyer"; title: string; peer_id: string | null; listing_id: string | null; unread: number; updated_at: string };
/** Chat buttons: approve/decline something, or open a screen in the app (e.g. the manual "Add to wardrobe" form). */
export type MessageAction = { label: string; approval_id: string; decision: string; open?: undefined } | { label: string; open: "add_manual"; approval_id?: undefined; decision?: undefined };
export type Message = { id: string; thread_id: string; sender: "rail" | "me" | "peer"; body: string; actions: MessageAction[] | null; created_at: string };
export type Notice = { id: string; title: string; body: string; kind: string; link: string | null; read: boolean; created_at: string };
export type Tab = "chat" | "wardrobe" | "sell" | "friends";
