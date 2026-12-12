import { useState, useEffect } from "react";
import { Minus, Plus, ArrowRight, Users } from "lucide-react";
import {
  api,
  columns,
  day,
  seatLabel,
  rowName,
  time,
  money,
  closed,
  type Show,
  type Booking,
} from "./model";
import { Modal } from "./controls";

import { Sightline } from "./Sightline";
import { Checkout, type Hold } from "./Checkout";
import { together, accessType, recommend } from "./layout";

type Props = {
  show: Show;
  loggedIn: boolean;
  login: () => void;
  close: () => void;
  refresh: () => void;
  done: (b: Booking) => void;
};
export function SeatPicker({
  show,
  loggedIn,
  login,
  close,
  refresh,
  done,
}: Props) {
  const [seats, setSeats] = useState<number[]>([]);
  const seatCount = show.seats - show.taken.length;
  const [standing, setStanding] = useState(!seatCount && !!show.zones.length);
  const [area, setArea] = useState(
    show.zones.find((z) => z.available)?.name ?? show.zones[0]?.name,
  );
  const [tickets, setTickets] = useState(1);
  const zone = show.zones.find((z) => z.name === area);
  const floor = standing && show.zones.length > 0;
  const [view, setView] = useState(
    show.taken.includes(6) ? 1 : Math.min(6, show.seats),
  );
  const [hold, setHold] = useState<Hold>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const taken = new Set(show.taken);
  const [accessible, setAccessible] = useState(false);
  const [size, setSize] = useState(2);
  const [budget, setBudget] = useState(String(show.price * 2));
  const [angle, setAngle] = useState(20);
  const blocked = new Set(taken);
  for (let i = 0; i < show.accessRows; i++) {
    blocked.add(i * columns + 1);
    blocked.add(i * columns + 2);
  }
  const rows = Math.ceil(show.seats / columns);
  const [block, setBlock] = useState(0);
  const firstRow = block * 8;
  const stale = seats.some((n) => taken.has(n));
  useEffect(() => {
    if (hold) return;
    const timer = setInterval(refresh, 6500);
    return () => clearInterval(timer);
  }, [refresh, hold]);
  function select(next: number[]) {
    setSeats(next);

    setError("");
    if (next.length) setView(next.at(-1)!);
  }
  function group(size: number) {
    const result = together(show.seats, blocked, size, seats[0] ?? view);
    if (!result.length) {
      setError(
        "No uninterrupted block of " +
          size +
          " is free. Pick separate seats manually or try a smaller group.",
      );
      return;
    }
    select(result);
    setBlock(Math.floor((result[0] - 1) / (8 * columns)));
  }
  async function confirm() {
    if (!loggedIn) return login();
    setBusy(true);
    try {
      setHold(
        await api<Hold>("/events/" + show.id + "/holds", {
          ...(floor
            ? { tickets, zone: zone?.name, expectedPrice: zone?.price }
            : {
                tickets: seats.length,
                seats,
                expectedPrice: show.price,
                accessible,
              }),
        }),
      );
    } catch (err) {
      setError((err as Error).message);
      refresh();
    } finally {
      setBusy(false);
    }
  }
  async function release(message?: string) {
    if (!hold || busy) return;
    setBusy(true);
    try {
      await api(
        "/events/" + show.id + "/holds/" + hold.id,
        undefined,
        "DELETE",
      );
    } catch {
      message =
        "Release could not be verified. The hold expires automatically after two minutes.";
    } finally {
      setHold(undefined);
      setBusy(false);
      setError(message ?? "");
      refresh();
    }
  }
  if (hold)
    return <Checkout show={show} hold={hold} back={release} done={done} />;
  return (
    <Modal
      title={show.name}
      wide
      close={() => {
        if (!busy) close();
      }}
    >
      <p>
        {day(show.date)} · {time(show.date)} IST · {show.venue}
      </p>
      {!!show.zones.length && !!show.seats && (
        <div className="flex gap-2 mt-4">
          {[false, true].map((mode) => (
            <button
              key={String(mode)}
              className="chip admission"
              aria-pressed={floor === mode}
              disabled={busy}
              onClick={() => {
                setStanding(mode);
                setError("");
              }}
            >
              {mode ? "Standing zones" : "Numbered seats"}
            </button>
          ))}
        </div>
      )}
      {floor ? (
        <div className="picker floor">
          <section className="map">
            <div className="stage">Stage</div>
            {show.zones.map((z, i) => (
              <button
                className="zoneBand"
                key={z.name}
                aria-label={"Choose " + z.name}
                aria-pressed={area === z.name}
                disabled={busy || !z.available}
                onClick={() => {
                  setArea(z.name);
                  setError("");
                }}
              >
                <span>{String(i + 1).padStart(2, "0")}</span>
                <div>
                  <b>{z.name}</b>
                  <small>
                    {z.available ? z.available + " passes left" : "Sold out"}
                  </small>
                </div>
                <strong>{money(z.price)}</strong>
              </button>
            ))}
            <p className="text-center mt-4">
              Approximate layout · Standing room only
            </p>
          </section>
          <section className="summary">
            <div className="kicker">
              <Users size={16} /> Standing admission
            </div>
            <h3 className="my-3">{zone?.name ?? "Choose a zone"}</h3>
            <p>
              Your group enters the same zone. Pick your spot on arrival. The
              view depends on where you stand and the crowd around you.
            </p>
            <div className="quantity">
              <b>Passes</b>
              <div className="flex gap-4 items-center">
                <button
                  aria-label="Remove pass"
                  className="round"
                  disabled={tickets <= 1 || busy}
                  onClick={() => setTickets(tickets - 1)}
                >
                  <Minus />
                </button>
                {tickets}
                <button
                  aria-label="Add pass"
                  className="round"
                  disabled={
                    busy || !zone || tickets >= Math.min(6, zone.available)
                  }
                  onClick={() => setTickets(tickets + 1)}
                >
                  <Plus />
                </button>
              </div>
            </div>
            {zone && (
              <div className="flex justify-between mb-4">
                <p>
                  {tickets} × {money(zone.price)}
                </p>
                <b>{money(zone.price * tickets)}</b>
              </div>
            )}
            {zone && tickets > zone.available ? (
              <p role="alert">
                Too few passes left for this group. Reduce the quantity or
                choose another zone.
              </p>
            ) : (
              error && <p role="alert">{error}</p>
            )}
            <button
              className="primary w-full"
              disabled={
                busy || !zone || tickets > zone.available || closed(show)
              }
              onClick={confirm}
            >
              {busy
                ? "Holding passes…"
                : loggedIn
                  ? "Review & pay"
                  : "Sign in to book"}
              <ArrowRight />
            </button>
          </section>
        </div>
      ) : (
        <div className="picker">
          <section className="map">
            <div className="flex items-center justify-between">
              <b>Choose seats</b>
              <small>{seatCount} available</small>
            </div>
            <div className="groupRow">
              <span>
                <Users size={15} />
                Sit together
              </span>
              {[2, 3, 4, 5, 6].map((n) => (
                <button
                  key={n}
                  disabled={busy}
                  aria-label={"Find " + n + " together"}
                  onClick={() => group(n)}
                >
                  {n}
                </button>
              ))}
            </div>
            <details>
              <summary>Find seats by budget &amp; viewing angle</summary>
              <div className="tools">
                <label>
                  Group size
                  <select
                    value={size}
                    onChange={(e) => setSize(+e.target.value)}
                  >
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Total budget (₹)
                  <input
                    type="number"
                    min="0"
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                  />
                </label>
                <label>
                  Max offset · {angle}°
                  <input
                    type="range"
                    min="1"
                    max="35"
                    value={angle}
                    onChange={(e) => setAngle(+e.target.value)}
                  />
                </label>
                <button
                  className="chip"
                  disabled={busy}
                  onClick={() => {
                    const result = recommend(
                      show.seats,
                      blocked,
                      size,
                      show.price,
                      Number(budget),
                      angle,
                      show.category === "Sports",
                    );
                    if (!result.length) {
                      setError(
                        "No standard block fits. Try a wider angle, smaller group or larger budget.",
                      );
                      return;
                    }
                    select(result);
                    setBlock(Math.floor((result[0] - 1) / (8 * columns)));
                  }}
                >
                  Recommend
                </button>
              </div>
              <small>
                Ranks adjacent seats by distance and the widest viewing angle in
                your group.
              </small>
            </details>
            {!!show.accessRows && (
              <>
                <label className="issueToggle">
                  <input
                    type="checkbox"
                    checked={accessible}
                    onChange={(e) => {
                      setAccessible(e.target.checked);
                      select([]);
                    }}
                  />
                  Accessible seating
                </label>
                <small>
                  ♿ Wheelchair space · C Companion. Choose the space first.
                  Both tickets stay on one booking.
                </small>
              </>
            )}
            <div className="stage">
              {show.category === "Sports" ? "Pitch" : "Stage"}
            </div>
            {rows > 8 && (
              <select
                aria-label="Rows"
                value={block}
                onChange={(e) => setBlock(+e.target.value)}
              >
                {Array.from({ length: Math.ceil(rows / 8) }, (_, i) => (
                  <option key={i} value={i}>
                    Rows {rowName(i * 8)} –{" "}
                    {rowName(Math.min(rows - 1, i * 8 + 7))}
                  </option>
                ))}
              </select>
            )}
            <div className="seatRows">
              {Array.from({ length: Math.min(8, rows - firstRow) }, (_, i) => {
                const row = firstRow + i;
                return (
                  <div className="seatRow" key={row}>
                    <small>{rowName(row)}</small>
                    {Array.from({ length: columns }, (_, c) => {
                      const n = row * columns + c + 1;
                      const kind = accessType(n, show.accessRows);
                      return n > show.seats ? (
                        <span key={n} />
                      ) : (
                        <button
                          key={n}
                          aria-label={(kind || "Seat") + " " + seatLabel(n)}
                          aria-pressed={seats.includes(n)}
                          className={
                            seats.includes(n) && taken.has(n)
                              ? "lost"
                              : show.held.includes(n)
                                ? "onHold"
                                : kind
                                  ? "accessible"
                                  : ""
                          }
                          disabled={
                            busy ||
                            (seats.length >= 6 && !seats.includes(n)) ||
                            (!!kind &&
                              (!accessible ||
                                (c === 1 && !seats.includes(n - 1)))) ||
                            (taken.has(n) && !seats.includes(n))
                          }
                          onMouseEnter={() => setView(n)}
                          onFocus={() => setView(n)}
                          onClick={() =>
                            select(
                              seats.includes(n)
                                ? seats.filter(
                                    (v) =>
                                      v !== n &&
                                      !(kind && c === 0 && v === n + 1),
                                  )
                                : [...seats, n],
                            )
                          }
                        >
                          {kind ? (c === 0 ? "♿" : "C") : c + 1}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
            <div className="legend">
              <span>Available</span>
              <span>Selected</span>
              <span className="onHold">Held</span>
              <span>Booked</span>
            </div>
          </section>
          <section className="summary">
            <Sightline show={show} seat={view} />
            <div className="quantity">
              <div>
                <b>{money(show.price)}</b> <small>/ ticket</small>
              </div>
              <div className="flex gap-4 items-center">
                <button
                  aria-label="Remove ticket"
                  className="round"
                  disabled={!seats.length || busy}
                  onClick={() => select(seats.slice(0, -1))}
                >
                  <Minus />
                </button>
                {seats.length}
                <button
                  className="round"
                  aria-label="Add ticket"
                  disabled={
                    busy || seats.length >= seatCount || seats.length >= 6
                  }
                  onClick={() => group(seats.length + 1)}
                >
                  <Plus />
                </button>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 mb-4">
              <p className="selected">
                {seats.map(seatLabel).join(", ") || "No seats selected"}
              </p>
              <b>{money(seats.length * show.price)}</b>
            </div>
            {(stale || error) && (
              <p role="alert">
                {stale
                  ? "Part of your group was taken. Nothing was booked."
                  : error}
              </p>
            )}
            {stale && (
              <button className="link mb-3" onClick={() => group(seats.length)}>
                Find another group of {seats.length}
              </button>
            )}
            {stale && error && <p role="alert">{error}</p>}
            <button
              className="primary w-full"
              disabled={busy || !seats.length || stale || closed(show)}
              onClick={confirm}
            >
              {busy
                ? "Holding seats…"
                : loggedIn
                  ? "Review & pay"
                  : "Sign in to book"}
              <ArrowRight />
            </button>
          </section>
        </div>
      )}
    </Modal>
  );
}
