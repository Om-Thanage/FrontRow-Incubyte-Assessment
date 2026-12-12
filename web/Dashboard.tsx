import { useState } from "react";
import { Modal } from "./controls";
import { api, money, capacity, heldCount, type Show } from "./model";
import { useAction, useFeed } from "./live";

type Report = {
  revenue: number;
  orders: number;
  refunds: number;
  waiting: number;
  queued: number;
};
export function Dashboard({
  show,
  close,
  refresh,
}: {
  show: Show;
  close: () => void;
  refresh: () => void;
}) {
  const path = "/events/" + show.id;
  const report = useFeed<Report>(path + "/analytics");
  const r = report.data;
  const [cancel, setCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const a = useAction(report.reload);
  const total = capacity(show),
    held = heldCount(show),
    sold = total - held - show.available;
  return (
    <Modal title="Sales & access" close={close}>
      <h3>{show.name}</h3>
      <div className="splitBox">
        <b>
          {sold} sold · {total ? Math.round((100 * sold) / total) : 0}%
          occupancy
        </b>
        <progress value={sold} max={total || 1} />
        <small>
          {held} held · {show.available} available
        </small>
        {show.zones.map((z) => (
          <div key={z.name}>
            <p>
              {z.name} · {z.capacity - z.available - z.held} of {z.capacity}{" "}
              sold
            </p>
            <progress
              value={z.capacity - z.available - z.held}
              max={z.capacity}
            />
          </div>
        ))}
        {r && (
          <>
            <div className="passLine">
              <span>Confirmed sales</span>
              <b>{money(r.revenue)}</b>
            </div>
            <div className="passLine">
              <span>Refunds scheduled</span>
              <b>{money(r.refunds)}</b>
            </div>
            <small>
              {r.orders} active {r.orders === 1 ? "order" : "orders"} ·{" "}
              {r.waiting} waitlisted · {r.queued} in waiting room
            </small>
          </>
        )}
      </div>
      {show.waitingRoom ? (
        <div className="splitBox">
          <b>Fan priority</b>
          <p>
            Give a registered fan priority in the next draws. They still need to
            join the room. No streaming history is used.
          </p>
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              a.run(
                path + "/priority",
                { email: new FormData(e.currentTarget).get("email") },
                "Fan priority granted.",
              );
            }}
          >
            <label>
              Fan email
              <input type="email" name="email" required />
            </label>
            <button disabled={a.busy} className="chip">
              Grant priority
            </button>
          </form>
          <button
            className="primary"
            disabled={a.busy || !r?.queued}
            onClick={() => a.run(path + "/draw", {}, "Draw complete.")}
          >
            Draw next batch
          </button>
          {a.message && <p role="status">{a.message}</p>}
        </div>
      ) : (
        <p>
          Edit the event to enable a randomized waiting room and fan priority.
        </p>
      )}
      {!cancel ? (
        <button className="chip mt-5" onClick={() => setCancel(true)}>
          Cancel show & refund
        </button>
      ) : (
        <div className="splitBox">
          <b>Cancel {show.name}?</b>
          <p>
            This releases every hold, cancels {sold} tickets and schedules
            simulated refunds to the original payers in 3–4 business days. This
            cannot be undone.
          </p>
          <button
            disabled={busy}
            className="primary"
            onClick={async () => {
              setBusy(true);
              try {
                await api(path + "/cancel", {});
                refresh();
                close();
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Confirm show cancellation
          </button>
          <button disabled={busy} onClick={() => setCancel(false)}>
            Keep show
          </button>
        </div>
      )}
      {(report.error || error || a.error) && (
        <p role="alert">{report.error || error || a.error}</p>
      )}
    </Modal>
  );
}
