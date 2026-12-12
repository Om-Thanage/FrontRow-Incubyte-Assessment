import { useState } from "react";
import {
  type Booking,
  artwork,
  day,
  time,
  money,
  seatLabel,
  api,
} from "./model";
import { Modal } from "./controls";
import { Ticket } from "lucide-react";

export function Bookings({
  items,
  refresh,
  browse,
}: {
  items: Booking[];
  refresh: () => void;
  browse: () => void;
}) {
  const [selected, setSelected] = useState<Booking>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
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
              {b.seats.map(seatLabel).join(", ")} · {money(b.total)}
            </b>
            <small>
              Booking #{b.id.slice(0, 8).toUpperCase()} · {day(b.bookedAt)}
            </small>
            {b.payment && <p>{b.payment} · Simulated payment</p>}
            {b.refundFrom && b.refundBy && (
              <p className="refund">
                Simulated refund of {money(b.total)} · {day(b.refundFrom)} –{" "}
                {day(b.refundBy)} (3–4 business days)
              </p>
            )}
          </div>
          <div className="grid gap-4 justify-items-center">
            <span className={b.status === "confirmed" ? "link" : "opacity-60"}>
              {b.status === "confirmed" ? "Confirmed" : "Cancelled"}
            </span>
            {b.status === "confirmed" && Date.parse(b.date) > Date.now() && (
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
      {selected && (
        <Modal title="Cancel booking?" close={() => setSelected(undefined)}>
          <p className="my-5">
            This will release {selected.seats.map(seatLabel).join(", ")} for{" "}
            {selected.name}.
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
