import { useCallback, useState } from "react";
import { Cloth } from "../components/Cloth";
import { Icon } from "../components/Icons";
import { Header, PersonPic, Sheet } from "../components/ui";
import FriendQr from "../components/FriendQr";
import QrScanner from "../components/QrScanner";
import { addFriendByCode } from "../friendInvite";
import { normCode } from "../friendLink";
import { ThreadList } from "./Messages";
import { useRail } from "../store";
import { monthsSince, sb } from "../supabase";
import type { Item, Profile } from "../types";

function AddFriend({ onClose }: { onClose: () => void }) {
  const { profile, reload, toast } = useRail();
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const add = async (c: string) => {
    setErr(null); setBusy(true);
    const r = await addFriendByCode(c, profile?.friend_code);
    setBusy(false);
    if ("error" in r) { setErr(r.error); return; }
    toast(`${r.name} added ✓`, "You can borrow from each other now");
    await reload(); onClose();
  };
  const onScan = useCallback((c: string) => { setScanning(false); setCode(c); void add(c); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Sheet onClose={onClose}>
      <b style={{ font: "800 20px Inter" }}>Add a friend</b>
      <button className="btn big" onClick={() => { setErr(null); setScanning(true); }} disabled={busy}><Icon name="qr" size={18} />Scan a friend's QR</button>
      {profile?.friend_code && <div className="card" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, textAlign: "center" }}>
        <div className="t2">Your QR · code <b style={{ color: "var(--ink)", letterSpacing: ".08em" }}>{profile.friend_code}</b></div>
        <FriendQr code={profile.friend_code} size={184} />
        <div className="t2" style={{ fontSize: 12.5 }}>Friends scan this in Rail, or with their phone's camera.</div>
      </div>}
      <label className="field"><span>Or type their code</span><input className="inp" id="code" value={code} onChange={(e) => { setCode(normCode(e.target.value)); setErr(null); }} placeholder="e.g. 7F3K2A" maxLength={12} autoCapitalize="characters" autoCorrect="off" spellCheck={false} /></label>
      {err && <div className="err" role="alert">{err}</div>}
      <button className="btn g big" disabled={code.length < 4 || busy} onClick={() => void add(code)}>{busy ? <span className="spin" /> : "Add friend"}</button>
      {scanning && <QrScanner onCode={onScan} onClose={() => setScanning(false)} />}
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
        <div><div style={{ font: "700 21px/1.15 Inter", letterSpacing: "-.02em" }}>{item.name}</div><div className="t2 row" style={{ gap: 6, marginTop: 4 }}><PersonPic p={owner} size={20} />{owner?.name}'s · {[item.size, item.color_name].filter(Boolean).join(" · ")}</div>
          {item.last_worn && <span className="chip ok" style={{ marginTop: 8 }}>Not worn in {monthsSince(item.last_worn)} mo</span>}</div>
      </div>
      <button className="btn big" disabled={asked || item.status !== "owned"} onClick={() => void ask()}>{asked ? "Already asked" : item.status !== "owned" ? "Lent out right now" : `Ask ${owner?.name} to borrow it`}</button>
      <div className="t2" style={{ textAlign: "center" }}>Rail sends the message, books the pickup and reminds you to give it back.</div>
    </Sheet>
  );
}

/** A friend's whole wardrobe: everything they share, tap anything to ask to borrow it. */
function FriendWardrobe({ f, onClose, onPick }: { f: Profile; onClose: () => void; onPick: (i: Item) => void }) {
  const { friendItems, threads, setOpenThread } = useRail();
  const [cat, setCat] = useState("all");
  const mine = friendItems.filter((i) => i.owner === f.id && i.shareable && i.status !== "sold");
  const cats = ["all", ...Array.from(new Set(mine.map((i) => i.category)))];
  const shown = mine.filter((i) => cat === "all" || i.category === cat);
  const thread = threads.find((t) => t.kind === "friend" && t.peer_id === f.id);
  const LABEL: Record<string, string> = { all: "All", top: "Tops", bottom: "Bottoms", jacket: "Jackets", shoes: "Shoes", dress: "Dresses", other: "Other" };
  return (
    <div className="full">
      <div className="hdr" style={{ borderBottom: "1px solid var(--line)" }}>
        <div className="row" style={{ gap: 10, minWidth: 0 }}>
          <button className="ib" onClick={onClose} aria-label="Back"><Icon name="back" /></button>
          <PersonPic p={f} size={40} />
          <div style={{ minWidth: 0 }}><div className="t1">{f.name}'s wardrobe</div><div className="t2" style={{ fontSize: 12 }}>{mine.filter((i) => i.status === "owned").length} free to borrow</div></div>
        </div>
        {thread && <button className="btn g s" onClick={() => setOpenThread(thread.id)}>Message</button>}
      </div>
      <div className="scroll" style={{ paddingTop: 12 }}>
        <div className="chips">{cats.map((c) => <button key={c} className={"chip" + (cat === c ? " on" : "")} onClick={() => setCat(c)}>{LABEL[c] ?? c}</button>)}</div>
        {shown.length === 0 && <div className="empty">{f.name} hasn't shared anything here yet.</div>}
        <div className="g3">
          {shown.map((i) => (
            <button key={i.id} className="it" onClick={() => onPick(i)} aria-label={`${i.name}, ask to borrow`}>
              {i.status !== "owned" ? <span className="b warn">Lent</span> : i.last_worn && monthsSince(i.last_worn) >= 3 ? <span className="b ok">{monthsSince(i.last_worn)} mo</span> : null}
              <Cloth item={i} /><div className="n">{i.name}</div><div className="w">{i.status === "owned" ? "Ask to borrow" : "Lent out"}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function Friends() {
  const { friends, friendItems, personById } = useRail();
  const [q, setQ] = useState("");
  const [who, setWho] = useState<Profile | null>(null);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<Item | null>(null);
  const shown = friendItems.filter((i) => i.shareable && i.status !== "sold" &&
    (!q || `${i.name} ${i.category} ${i.color_name ?? ""} ${i.size ?? ""} ${personById(i.owner)?.name ?? ""}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <>
      <Header title="Friends" right={<button className="ib" aria-label="Add friend" onClick={() => setAdding(true)}><Icon name="addu" /></button>} />
      <div className="scroll">
        <div className="chips" style={{ gap: 12 }}>
          {friends.map((f) => (
            <button key={f.id} onClick={() => setWho(f)} aria-label={`${f.name}'s wardrobe`} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, font: "500 12px Inter", width: 60 }}>
              <PersonPic p={f} size={56} />{f.name}
            </button>
          ))}
          <button onClick={() => setAdding(true)} aria-label="Add a friend" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, font: "500 12px Inter", width: 60, color: "var(--muted)" }}>
            <div className="pp" style={{ width: 56, height: 56, border: "1.5px dashed var(--line)", background: "#fff" }}><Icon name="plus" size={20} /></div>Add
          </button>
        </div>
        <div className="t2" style={{ marginTop: -6 }}>Tap a friend to see their wardrobe.</div>
        <div className="sec"><b>Chats</b><span>{friends.length} friends</span></div>
        <ThreadList kinds={["friend"]} empty="No chats yet. Borrow something and Rail starts one." />
        <div className="search"><Icon name="search" /><input placeholder="Search, e.g. black dress" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="sec"><b>Free to borrow</b><span>{shown.length} items</span></div>
        {shown.length === 0 && <div className="empty">Nothing matches. Try another search, or ask Rail in the chat.</div>}
        <div className="g3">
          {shown.map((i) => { const o = personById(i.owner); return (
            <button key={i.id} className="it" onClick={() => setOpen(i)}>
              {i.status !== "owned" ? <span className="b warn">Lent</span> : i.last_worn && monthsSince(i.last_worn) >= 3 ? <span className="b ok">{monthsSince(i.last_worn)} mo</span> : null}
              <Cloth item={i} /><div className="n">{i.name}</div>
              <div className="w" style={{ display: "flex", alignItems: "center", gap: 4 }}><PersonPic p={o} size={14} />{o?.name}</div>
            </button>); })}
        </div>
        <div className="card row" style={{ justifyContent: "space-between", padding: "12px 16px" }}><span className="t2">Your wardrobe is shared with {friends.length} friends</span><button className="t1" style={{ fontSize: 14 }} onClick={() => setAdding(true)}>Add</button></div>
      </div>
      {who && <FriendWardrobe f={who} onClose={() => setWho(null)} onPick={setOpen} />}
      {adding && <AddFriend onClose={() => setAdding(false)} />}
      {open && <BorrowSheet item={open} onClose={() => setOpen(null)} />}
    </>
  );
}
