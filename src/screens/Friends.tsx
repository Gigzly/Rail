import { useState } from "react";
import { Cloth } from "../components/Cloth";
import { Icon } from "../components/Icons";
import { Header, Sheet } from "../components/ui";
import { ThreadList } from "./Messages";
import { useRail } from "../store";
import { monthsSince, sb } from "../supabase";
import type { Item } from "../types";

function AddFriend({ onClose }: { onClose: () => void }) {
  const { profile, reload, toast } = useRail();
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const add = async () => {
    setErr(null);
    const { data, error } = await sb.rpc("rail_add_friend", { p_code: code });
    if (error) { setErr(error.message); return; }
    toast(`${data} added ✓`, "You can borrow from each other now");
    await reload(); onClose();
  };
  return (
    <Sheet onClose={onClose}>
      <b style={{ font: "800 20px Inter" }}>Add a friend</b>
      <div className="card"><div className="t2">Your code</div><div style={{ font: "800 26px Inter", letterSpacing: ".1em" }}>{profile?.friend_code}</div><div className="t2">Share it so friends can add you.</div></div>
      <label className="field"><span>Friend's code</span><input className="inp" id="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="e.g. 7F3K2A" maxLength={8} /></label>
      {err && <div className="err">{err}</div>}
      <button className="btn l big" disabled={code.length < 4} onClick={() => void add()}>Add friend</button>
    </Sheet>
  );
}

function BorrowSheet({ item, onClose }: { item: Item; onClose: () => void }) {
  const { personById, reload, toast, borrows } = useRail();
  const owner = personById(item.owner);
  const asked = borrows.some((b) => b.item_id === item.id && b.status === "pending");
  const ask = async () => {
    const { error } = await sb.rpc("rail_request_borrow", { p_item: item.id });
    if (error) { toast("Couldn't ask", error.message); return; }
    toast(`Asked ${owner?.name} ✓`, "Rail will tell you when they reply");
    await reload(); onClose();
  };
  return (
    <Sheet onClose={onClose}>
      <div className="row" style={{ gap: 14 }}>
        <div className="th" style={{ width: 96, height: 110 }}><Cloth item={item} /></div>
        <div><div style={{ font: "800 22px/1.15 Inter" }}>{item.name}</div><div className="t2">{owner?.name}'s · {[item.size, item.color_name].filter(Boolean).join(" · ")}</div>
          {item.last_worn && <span className="chip ok" style={{ marginTop: 8 }}>Not worn in {monthsSince(item.last_worn)} mo</span>}</div>
      </div>
      <button className="btn l big" disabled={asked || item.status !== "owned"} onClick={() => void ask()}>{asked ? "Already asked" : item.status !== "owned" ? "Lent out right now" : `Ask ${owner?.name} to borrow it`}</button>
      <div className="t2" style={{ textAlign: "center" }}>Rail sends the message, books the pickup and reminds you to give it back.</div>
    </Sheet>
  );
}

export default function Friends() {
  const { friends, friendItems, personById } = useRail();
  const [q, setQ] = useState("");
  const [who, setWho] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<Item | null>(null);
  const shown = friendItems.filter((i) => i.shareable && i.status !== "sold" && (!who || i.owner === who) &&
    (!q || `${i.name} ${i.category} ${i.color_name ?? ""} ${i.size ?? ""}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <>
      <Header title="Friends" right={<button className="ib" aria-label="Add friend" onClick={() => setAdding(true)}><Icon name="addu" /></button>} />
      <div className="scroll">
        <div className="chips" style={{ gap: 10 }}>
          {friends.map((f) => (
            <button key={f.id} onClick={() => setWho(who === f.id ? null : f.id)} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 5, font: "600 12px Inter", width: 58, opacity: who && who !== f.id ? 0.4 : 1 }}>
              <div className="pp" style={{ background: f.skin, outline: who === f.id ? "3px solid var(--ink)" : undefined }}>{f.name.slice(0, 2).toUpperCase()}</div>{f.name}
            </button>
          ))}
        </div>
        <div className="sec"><b>Chats</b><span>{friends.length} friends</span></div>
        <ThreadList kinds={["friend"]} empty="No chats yet. Borrow something and Rail starts one." />
        <div className="search"><Icon name="search" /><input placeholder="Need something? e.g. black dress" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="sec"><b>Free to borrow</b><span>{shown.length} items</span></div>
        {shown.length === 0 && <div className="empty">Nothing matches. Try another search, or ask Rail in Messages.</div>}
        <div className="g3">
          {shown.map((i) => { const o = personById(i.owner); return (
            <button key={i.id} className="it" onClick={() => setOpen(i)}>
              {i.status !== "owned" ? <span className="b warn">Lent</span> : i.last_worn && monthsSince(i.last_worn) >= 3 ? <span className="b ok">{monthsSince(i.last_worn)} mo</span> : null}
              <Cloth item={i} /><div className="n">{i.name}</div>
              <div className="w" style={{ display: "flex", alignItems: "center", gap: 4 }}><i style={{ width: 12, height: 12, borderRadius: 6, background: o?.skin, display: "inline-block" }} />{o?.name}</div>
            </button>); })}
        </div>
        <div className="card row" style={{ justifyContent: "space-between", padding: "12px 16px" }}><span className="t2">Your wardrobe is shared with {friends.length} friends</span><button className="t1" style={{ fontSize: 14 }} onClick={() => setAdding(true)}>Add</button></div>
      </div>
      {adding && <AddFriend onClose={() => setAdding(false)} />}
      {open && <BorrowSheet item={open} onClose={() => setOpen(null)} />}
    </>
  );
}
