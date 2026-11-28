import { useState } from "react";
import { Cloth } from "../components/Cloth";
import { Icon } from "../components/Icons";
import { ApprovalCard, Header } from "../components/ui";
import { queueAsk, ThreadList } from "./Messages";
import { useRail } from "../store";
import { dayName, eur, sb, timeStr } from "../supabase";

export default function BuySell() {
  const { profile, listings, offers, purchases, borrows, needsYou, itemById, personById, threads, setTab, setOpenThread, toast, reload } = useRail();
  const [seg, setSeg] = useState<"sell" | "buy" | "borrow">("sell");
  const [need, setNeed] = useState("");
  const [sending, setSending] = useState(false);
  const offerApprovals = needsYou.filter((a) => a.kind === "offer");
  const sold = listings.filter((l) => l.status === "sold");
  const earned = sold.reduce((s, l) => s + Number(l.sold_price ?? 0), 0);

  // Hand the request to Rail's chat, which sends it through the same AI search as typing it there.
  const ask = async () => {
    if (!need.trim()) return;
    queueAsk(need.trim());
    setNeed(""); setTab("chat");
  };

  return (
    <>
      <Header title="Buy & Sell" />
      <div className="scroll">
        <div className="seg">
          <button className={seg === "sell" ? "on" : ""} onClick={() => setSeg("sell")}>Selling</button>
          <button className={seg === "buy" ? "on" : ""} onClick={() => setSeg("buy")}>Buying</button>
          <button className={seg === "borrow" ? "on" : ""} onClick={() => setSeg("borrow")}>Borrowed</button>
        </div>
        <div className="bal">
          <div style={{ font: "600 13px Inter", color: "#aaa" }}>Rail balance</div>
          <div className="row" style={{ justifyContent: "space-between", marginTop: 4 }}>
            <span style={{ font: "800 34px Inter", letterSpacing: "-.02em" }}>{eur(profile?.balance)}</span>
            <span className="chip l">+{eur(earned)} sold</span>
          </div>
          <div style={{ font: "500 13px Inter", color: "#aaa", marginTop: 6 }}>Money from sales pays for what Rail buys you.</div>
        </div>

        {seg === "sell" && <>
          <div className="t2" style={{ fontSize: 12.5, lineHeight: 1.45, padding: "0 4px" }}><b style={{ color: "var(--ink)" }}>How Rail sells for you:</b> it lists at a fair price, answers buyers, turns down offers under your lowest price and counters them, drops the price a little if nothing happens, and asks you before accepting (unless you're on Full autopilot).</div>
          {offerApprovals.map((a) => <ApprovalCard key={a.id} a={a} />)}
          {listings.length === 0 && <div className="empty">Nothing listed yet.<br />Rail will suggest things you never wear, or tap any item in your wardrobe and choose "Sell it for me".</div>}
          {listings.length > 0 && (
            <div className="wcard" style={{ padding: "4px 14px" }}>
              {listings.map((l) => {
                const it = itemById(l.item_id);
                const lo = offers.filter((o) => o.listing_id === l.id);
                const pending = lo.find((o) => o.status === "pending_approval");
                const countered = lo.find((o) => o.status === "countered");
                let status = <span className="chip vin">{l.platform}</span>;
                let sub = `Live at ${eur(l.price)}${l.watchers ? ` · ${l.watchers} watching` : ""} · won't go below ${eur(l.floor)}`;
                // Plain-English account of what Rail is doing in the negotiation.
                let why = "";
                if (l.status === "sold") { status = <span className="chip ok">✓ Sold</span>; sub = `Sold ${eur(l.sold_price)} · label sent`; why = "Rail accepted, sent the buyer the postage label and moved the money to your balance."; }
                else if (pending) { sub = `${pending.buyer_name} offered ${eur(pending.amount)} · needs you`; status = <span className="chip warn">Offer</span>; why = `That's at or above your lowest (${eur(l.floor)}), so it's your call: accept it in the card above or decline.`; }
                else if (countered) { sub = `${countered.buyer_name} offered ${eur(countered.amount)} · Rail countered ${eur(countered.counter)}`; status = <span className="chip">Haggling</span>; why = `${eur(countered.amount)} was under your lowest (${eur(l.floor)}), so Rail turned it down and offered ${eur(countered.counter)} instead. Waiting on ${countered.buyer_name}.`; }
                else if (l.dropped) { sub += " · price dropped"; why = `No offers for a while, so Rail dropped the price 10%. It never goes below ${eur(l.floor)}.`; }
                return (
                  <div className="li" key={l.id}>
                    <div className="th">{it && <Cloth item={it} />}</div>
                    <div style={{ flex: 1, minWidth: 0 }}><div className="t1">{it?.name ?? "Item"}</div><div className="t2" style={pending ? { color: "var(--warn)", fontWeight: 600 } : {}}>{sub}</div>{why && <div className="t2" style={{ fontSize: 12, marginTop: 3, color: "var(--ink2)" }}>{why}</div>}</div>
                    {status}
                  </div>
                );
              })}
            </div>
          )}
          <div className="sec"><b>Buyer chats</b><span>Rail replies for you</span></div>
          <ThreadList kinds={["buyer"]} empty="No buyers yet." />
          <div className="t2" style={{ textAlign: "center", fontSize: 12 }}>Rail never sells below your lowest price or without asking. Vinted is simulated in this prototype.</div>
        </>}

        {seg === "buy" && <>
          <div className="wcard" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="t1">Need something?</div>
            <div className="t2">Rail checks your wardrobe, then your friends, then second-hand. You approve before it buys.</div>
            <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); void ask(); }}>
              <input className="inp" style={{ height: 44 }} id="need" placeholder="e.g. black shoes, size 43" value={need} onChange={(e) => setNeed(e.target.value)} />
              <button className="btn" type="submit" disabled={sending || !need.trim()} aria-label="Ask Rail"><Icon name="send" size={18} /></button>
            </form>
          </div>
          {needsYou.filter((a) => a.kind === "buy").map((a) => <ApprovalCard key={a.id} a={a} />)}
          {purchases.length === 0 && <div className="empty">Nothing bought yet.</div>}
          {purchases.length > 0 && <div className="wcard" style={{ padding: "4px 14px" }}>
            {purchases.map((p) => { const it = itemById(p.item_id); return (
              <div className="li" key={p.id}><div className="th">{it && <Cloth item={it} />}</div>
                <div style={{ flex: 1 }}><div className="t1">{it?.name ?? "Item"}</div><div className="t2">{eur(p.price)} · second-hand</div></div>
                <span className={"chip " + (p.status === "delivered" ? "ok" : "warn")}>{p.status === "delivered" ? "✓ Delivered" : "Arriving"}</span></div>); })}
          </div>}
        </>}

        {seg === "borrow" && <>
          {needsYou.filter((a) => a.kind === "lend").map((a) => <ApprovalCard key={a.id} a={a} />)}
          {borrows.length === 0 && <div className="empty">No borrowing yet.<br />Rail borrows from friends before it buys anything.</div>}
          {borrows.length > 0 && <div className="wcard" style={{ padding: "4px 14px" }}>
            {borrows.map((b) => {
              const it = itemById(b.item_id); const mineToFriend = b.lender_id === profile?.id;
              const other = personById(mineToFriend ? b.borrower_id : b.lender_id);
              return (
                <div className="li" key={b.id}><div className="th">{it && <Cloth item={it} />}</div>
                  <div style={{ flex: 1, minWidth: 0 }}><div className="t1">{it?.name ?? "Item"}</div>
                    <div className="t2">{mineToFriend ? `Lent to ${other?.name}` : `From ${other?.name}`}{b.pickup_at ? ` · pickup ${dayName(b.pickup_at)} ${timeStr(b.pickup_at)}` : ""}{b.return_by ? ` · back ${dayName(b.return_by)}` : ""}</div></div>
                  <span className={"chip " + (b.status === "accepted" ? "ok" : b.status === "declined" ? "" : "warn")}>{b.status === "accepted" ? "✓ Yes" : b.status === "pending" ? "Asked" : b.status}</span></div>);
            })}
          </div>}
        </>}
      </div>
    </>
  );
}
