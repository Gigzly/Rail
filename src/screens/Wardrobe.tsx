import { useState } from "react";
import { Cloth } from "../components/Cloth";
import { Icon } from "../components/Icons";
import { Header, Sheet } from "../components/ui";
import { useRail } from "../store";
import { eur, monthsSince, sb } from "../supabase";
import type { Item } from "../types";
import AddClothes from "./AddClothes";

const CATS: [string, string][] = [["all", "All"], ["top", "Tops"], ["bottom", "Bottoms"], ["jacket", "Jackets"], ["shoes", "Shoes"], ["dress", "Dresses"]];

function ItemSheet({ item, onClose }: { item: Item; onClose: () => void }) {
  const { reload, toast, listings } = useRail();
  const listing = listings.find((l) => l.item_id === item.id && l.status === "live");
  const act = async (fn: () => PromiseLike<{ error: { message: string } | null }>, msg: string) => { const { error } = await fn(); if (error) toast("Couldn't do that", error.message); else toast(msg); await reload(); onClose(); };
  return (
    <Sheet onClose={onClose}>
      <div className="row" style={{ gap: 14 }}>
        <div className="th" style={{ width: 96, height: 110 }}><Cloth item={item} /></div>
        <div style={{ flex: 1 }}>
          <div style={{ font: "800 22px/1.15 Inter" }}>{item.name}</div>
          <div className="t2" style={{ marginTop: 4 }}>{[item.color_name, item.size, item.brand].filter(Boolean).join(" · ") || item.category}</div>
          <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: "wrap" }}>
            <span className="chip">Worn {item.wear_count}×</span>
            {item.last_worn && <span className="chip">Last: {monthsSince(item.last_worn) > 1 ? monthsSince(item.last_worn) + " mo ago" : "recently"}</span>}
            {item.status !== "owned" && <span className="chip warn">{item.status === "listed" ? "On Vinted" : item.status}</span>}
          </div>
        </div>
      </div>
      {listing && <div className="card t2">Listed on {listing.platform} for <b style={{ color: "var(--ink)" }}>{eur(listing.price)}</b>. Rail won't go below {eur(listing.floor)}.</div>}
      {item.status === "owned" && <>
        <button className="btn l big" onClick={() => void act(() => sb.rpc("rail_mark_worn", { p_items: [item.id] }), "Logged ✓")}>Wore it today</button>
        <button className="btn big" onClick={() => void act(() => sb.rpc("rail_list_items", { p_items: [item.id] }), "Listed on Vinted ✓")}>Sell it for me</button>
        <button className="btn g big" onClick={() => void act(() => sb.from("items").update({ shareable: !item.shareable }).eq("id", item.id), item.shareable ? "Hidden from friends" : "Friends can borrow it")}>{item.shareable ? "Hide from friends" : "Let friends borrow it"}</button>
      </>}
      <button className="btn g big" style={{ color: "var(--bad)" }} onClick={() => void act(() => sb.from("items").delete().eq("id", item.id), "Removed")}>Remove from wardrobe</button>
    </Sheet>
  );
}

export default function Wardrobe() {
  const { items, needsYou, respond } = useRail();
  const [cat, setCat] = useState("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Item | null>(null);
  const [adding, setAdding] = useState(false);
  const [searching, setSearching] = useState(false);
  const mine = items.filter((i) => i.status !== "sold");
  const shown = mine.filter((i) => (cat === "all" || i.category === cat) && (!q || i.name.toLowerCase().includes(q.toLowerCase())));
  const sell = needsYou.find((a) => a.kind === "sell_batch");
  const badge = (i: Item) => {
    if (i.status === "listed") return <span className="b vin">Vinted</span>;
    if (i.status === "arriving") return <span className="b ok">Arriving</span>;
    if (i.status === "lent") return <span className="b warn">Lent</span>;
    if (i.wear_count <= 1 && i.last_worn && monthsSince(i.last_worn) >= 3) return <span className="b">{monthsSince(i.last_worn)} mo</span>;
    return null;
  };
  return (
    <>
      <Header title="Wardrobe" right={<><button className="ib" aria-label="Search" onClick={() => setSearching((s) => !s)}><Icon name="search" /></button><button className="ib dk" aria-label="Add clothes" onClick={() => setAdding(true)}><Icon name="camera" /></button></>} />
      <div className="scroll">
        {searching && <div className="search"><Icon name="search" /><input autoFocus placeholder="Search your wardrobe" value={q} onChange={(e) => setQ(e.target.value)} /></div>}
        <div className="chips">{CATS.map(([k, l]) => <button key={k} className={"chip" + (cat === k ? " on" : "")} onClick={() => setCat(k)}>{l}{k === "all" ? " " + mine.length : ""}</button>)}</div>
        {sell && (
          <div className="card row" style={{ background: "#F6FBE6", gap: 12 }}>
            <div style={{ flex: 1 }}><div className="t1">{sell.title}</div><div className="t2">{sell.body}</div></div>
            <button className="btn s" onClick={() => void respond(sell.id, "approve")}>Sell for me</button>
          </div>
        )}
        {shown.length === 0 && <div className="empty">No clothes here yet.<br />Tap the camera to add some.</div>}
        <div className="g3">
          {shown.map((i) => (
            <button key={i.id} className="it" onClick={() => setOpen(i)}>
              {badge(i)}<Cloth item={i} /><div className="n">{i.name}</div><div className="w">Worn {i.wear_count}×</div>
            </button>
          ))}
        </div>
      </div>
      <button className="fab" aria-label="Add clothes with camera" onClick={() => setAdding(true)}><Icon name="camera" /></button>
      {open && <ItemSheet item={open} onClose={() => setOpen(null)} />}
      {adding && <AddClothes onClose={() => setAdding(false)} />}
    </>
  );
}
