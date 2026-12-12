import { useState } from "react";
import {
  type Booking,
  type Show,
  artwork,
  day,
  time,
  money,
  ticketLabel,
  api,
} from "./model";
import { Modal } from "./controls";
import { Ticket } from "lucide-react";
import { Activity } from "./Activity";

export function Bookings({
  items,
  shows,
  refresh,
  browse,
}: {
  items: Booking[];
  shows: Show[];
  refresh: () => void;
  browse: () => void;
}) {
  const [selected, setSelected] = useState<Booking>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [move, setMove] = useState<{ booking: Booking; transfer: boolean }>();
  async function change(email: FormDataEntryValue | null) {
    if (!move) return;
    setBusy(true);
    try {
      const b = move.booking;
      await api(
        "/bookings/" + b.id + (move.transfer ? "/transfer" : "/listing"),
        move.transfer ? { email } : { listed: !b.listed },
      );
      setMove(undefined);
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function cancel() {
    setBusy(true);
    try {
      await api("/bookings/" + selected!.id + "/cancel", {});
      setSelected(undefined);
      refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="heading">
        <h2>My bookings</h2>
      </div>
      <Activity shows={shows} refresh={refresh} />
      {!items.length && (
        <div className="empty">
          <Ticket />
          <h3>No bookings yet</h3>
          <button className="primary" onClick={browse}>
            Explore events
          </button>
        </div>
      )}
      {items.map((b) => (
        <article className="entry pass" key={b.id}>
          <div className="thumbnail" style={artwork(b.art)} />
          <div className="flex-1 min-w-0">
            <div className="date">
              {day(b.date)} · {time(b.date)} IST
            </div>
            <h3>{b.name}</h3>
            <p>{b.venue}</p>
            <b className="block mt-3">
              {ticketLabel(b)} · {money(b.total)}
            </b>
            <small>
              Booking #{b.id.slice(0, 8).toUpperCase()} · {day(b.bookedAt)}
            </small>
            {b.payment && <p>{b.payment} · Simulated payment</p>}
            {b.gifted && !b.transferred && (
              <p>Transferred to you · Refunds go to the original payer.</p>
            )}
            {b.reason && (
              <p>
                {b.reason === "resold"
                  ? "Resold at face value"
                  : "Event cancelled"}
              </p>
            )}
            {b.status === "confirmed" &&
              !b.transferred &&
              Date.parse(b.date) > Date.now() && (
                <div className="ticketActions">
                  {!b.listed && (
                    <button
                      className="chip"
                      onClick={() => {
                        setError("");
                        setMove({ booking: b, transfer: true });
                      }}
                    >
                      Transfer
                    </button>
                  )}
                  {!b.gifted && b.total > 0 && (
                    <button
                      className="chip"
                      onClick={() => {
                        setError("");
                        setMove({ booking: b, transfer: false });
                      }}
                    >
                      {b.listed ? "Remove listing" : "Resell at face value"}
                    </button>
                  )}
                </div>
              )}
            {b.refundFrom && b.refundBy && (
              <p className="refund">
                Simulated refund of {money(b.total)} · {day(b.refundFrom)} –{" "}
                {day(b.refundBy)} (3–4 business days)
              </p>
            )}
          </div>
          <div className="grid gap-4 justify-items-center">
            <span className={b.status === "confirmed" ? "link" : "opacity-60"}>
              {b.status !== "confirmed"
                ? "Cancelled"
                : b.transferred
                  ? "Transferred"
                  : b.listed
                    ? "Listed"
                    : "Confirmed"}
            </span>
            {!b.transferred &&
              b.status === "confirmed" &&
              Date.parse(b.date) > Date.now() && (
                <button
                  className="chip"
                  onClick={() => {
                    setSelected(b);
                    setError("");
                  }}
                >
                  Cancel booking
                </button>
              )}
          </div>
        </article>
      ))}
      {move && (
        <Modal
          title={
            move.transfer
              ? "Transfer booking"
              : move.booking.listed
                ? "Remove listing"
                : "Face-value resale"
          }
          close={() => setMove(undefined)}
        >
          <form
            className="grid gap-4 mt-4"
            onSubmit={(e) => {
              e.preventDefault();
              change(new FormData(e.currentTarget).get("email"));
            }}
          >
            <b>
              {move.booking.name} · {ticketLabel(move.booking)}
            </b>
            {move.transfer ? (
              <>
                <p>
                  All tickets move immediately to this registered account. Check
                  the address carefully. The original payer keeps refund rights.
                </p>
                <label>
                  Recipient email
                  <input required type="email" name="email" />
                </label>
              </>
            ) : (
              <p>
                {move.booking.listed
                  ? "Keep these tickets and end the listing."
                  : "List the whole booking for " +
                    money(move.booking.total) +
                    ". When it sells, the buyer receives the tickets and a simulated refund is scheduled for you."}
              </p>
            )}
            {error && <p role="alert">{error}</p>}
            <button className="primary" disabled={busy}>
              {move.transfer
                ? "Confirm transfer"
                : move.booking.listed
                  ? "Confirm removal"
                  : "List tickets"}
            </button>
          </form>
        </Modal>
      )}
      {selected && (
        <Modal title="Cancel booking?" close={() => setSelected(undefined)}>
          <p className="my-5">
            This will release {ticketLabel(selected)} for {selected.name}.
            {selected.total > 0 &&
              " The simulated refund will be credited in 3–4 business days."}
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="flex gap-3">
            <button className="chip" onClick={() => setSelected(undefined)}>
              Keep tickets
            </button>
            <button disabled={busy} className="primary" onClick={cancel}>
              Yes, cancel
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
