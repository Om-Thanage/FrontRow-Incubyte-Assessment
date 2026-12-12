import { useState, useEffect } from "react";
import { Eye, Minus, Plus, ArrowRight, Check } from "lucide-react";
import {
  api,
  artwork,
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

function position(n: number) {
  const row = Math.floor((n - 1) / columns);
  const col = (n - 1) % columns;
  return {
    x: (col - 5.5) * 0.76 + (col < 3 ? -0.9 : col > 8 ? 0.9 : 0),
    z: 8 + row * 1.1,
    y: 1.2 + row * 0.24,
  };
}

// One metre is 40 scene pixels. The camera turns towards the centre of the stage.
export function Sightline({ show, seat }: { show: Show; seat: number }) {
  const { x, y, z } = position(seat);
  const field = show.category === "Sports";
  const depth = field ? z + 23 : z;
  const yaw = Math.atan2(x, depth);
  const pitch = Math.atan2(y - (field ? 0 : 2), Math.hypot(depth, x));
  const distance = Math.hypot(depth, x, y - (field ? 0 : 2));
  const camera =
    "rotateX(" +
    -pitch +
    "rad) rotateY(" +
    -yaw +
    "rad) translate3d(" +
    -40 * x +
    "px," +
    40 * y +
    "px," +
    -40 * depth +
    "px)";
  const row = Math.floor((seat - 1) / columns);
  return (
    <div data-testid="sightline">
      <div className="flex items-center justify-between mb-3">
        <b className="flex items-center gap-2">
          <Eye size={19} />
          View from {seatLabel(seat)}
        </b>
        <small>Simulation</small>
      </div>
      <div className={"scene " + (field ? "stadium" : "")}>
        <div className="world" style={{ transform: camera }}>
          {field ? (
            <div className="field">
              <i />
            </div>
          ) : (
            <>
              <div className="stageFloor" />
              <div className="screen" style={artwork(show.art)} />
              <div className="lamps">
                {Array.from({ length: 9 }, (_, i) => (
                  <i key={i} />
                ))}
              </div>
              {[-1, 1].map((side) => (
                <div
                  key={side}
                  className="stack"
                  style={{ left: side * 195 - 11 }}
                />
              ))}
            </>
          )}
          {Array.from({ length: Math.min(8, row) * columns }, (_, i) => {
            const n =
              (row - 1 - Math.floor(i / columns)) * columns + (i % columns) + 1;
            const p = position(n);
            return (
              <i
                key={n}
                className="chair"
                style={{
                  transform:
                    "translate3d(" +
                    (p.x * 40 - 12) +
                    "px," +
                    (-p.y * 40 + 8) +
                    "px," +
                    (p.z + (field ? 23 : 0)) * 40 +
                    "px)",
                }}
              />
            );
          })}
        </div>
      </div>
      <div className="angles">
        <span>
          <b>{distance.toFixed(1)} m</b> to {field ? "pitch" : "stage"}
        </span>
        <span>
          <b>{Math.round((Math.abs(yaw) * 180) / Math.PI)}°</b>{" "}
          {x < 0 ? "left" : "right"} of centre
        </span>
      </div>
      <small>Estimated from a sample layout. Actual sightlines may vary.</small>
    </div>
  );
}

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
  const [view, setView] = useState(
    show.taken.includes(6) ? 1 : Math.min(6, show.seats),
  );
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const taken = new Set(show.taken);
  const rows = Math.ceil(show.seats / columns);
  const [block, setBlock] = useState(0);
  const firstRow = block * 8;
  const stale = seats.some((n) => taken.has(n));
  useEffect(() => {
    const timer = setInterval(refresh, 10000);
    return () => clearInterval(timer);
  }, [refresh]);
  function select(next: number[]) {
    setSeats(next);
    setKey(crypto.randomUUID());
    setError("");
    if (next.length) setView(next.at(-1)!);
  }
  function add() {
    const options = Array.from({ length: show.seats }, (_, i) => i + 1).filter(
      (n) => !taken.has(n) && !seats.includes(n),
    );
    const anchor = seats.at(-1) ?? view;
    const nearest = options.sort(
      (a, b) => Math.abs(a - anchor) - Math.abs(b - anchor),
    )[0];
    if (nearest) {
      select([...seats, nearest]);
      setBlock(Math.floor((nearest - 1) / (8 * columns)));
    }
  }
  async function confirm() {
    if (!loggedIn) return login();
    setBusy(true);
    try {
      done(
        await api<Booking>(
          "/events/" + show.id + "/book",
          { tickets: seats.length, seats, expectedPrice: show.price },
          "POST",
          key,
        ),
      );
    } catch (err) {
      setError((err as Error).message);
      refresh();
    } finally {
      setBusy(false);
    }
  }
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
      <div className="picker">
        <section className="map">
          <div className="flex items-center justify-between">
            <b>Choose seats</b>
            <small>{show.available} available</small>
          </div>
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
                    return n > show.seats ? (
                      <span key={n} />
                    ) : (
                      <button
                        key={n}
                        aria-label={"Seat " + seatLabel(n)}
                        aria-pressed={seats.includes(n)}
                        disabled={busy || (taken.has(n) && !seats.includes(n))}
                        onMouseEnter={() => setView(n)}
                        onFocus={() => setView(n)}
                        onClick={() =>
                          select(
                            seats.includes(n)
                              ? seats.filter((v) => v !== n)
                              : [...seats, n],
                          )
                        }
                      >
                        {c + 1}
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
                disabled={busy || seats.length >= show.available}
                onClick={add}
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
                ? "A selected seat was just taken. Remove it and choose another."
                : error}
            </p>
          )}
          <button
            className="primary w-full"
            disabled={busy || !seats.length || stale || closed(show)}
            onClick={confirm}
          >
            {busy
              ? "Booking…"
              : loggedIn
                ? "Confirm booking"
                : "Sign in to book"}
            {loggedIn ? <Check /> : <ArrowRight />}
          </button>
        </section>
      </div>
    </Modal>
  );
}
