import { useState, useEffect } from "react";
import {
  LockKeyhole,
  Smartphone,
  CreditCard,
  Landmark,
  ArrowLeft,
  Check,
  Ticket,
  LoaderCircle,
} from "lucide-react";
import {
  day,
  time,
  ticketLabel,
  money,
  seatLabel,
  api,
  ApiError,
  type Show,
  type Booking,
} from "./model";
import { Modal } from "./controls";
export type Hold = {
  id: string;
  expires: string;
  seats: number[];
  tickets: number;
  zone?: string;
  accessible?: boolean;
  price: number;
};
type Props = {
  show: Show;
  hold: Hold;
  back: (message?: string) => void;
  done: (b: Booking) => void;
};
const methods = [
  ["UPI", Smartphone],
  ["Card", CreditCard],
  ["Net banking", Landmark],
] as const;

export function Checkout({ show, hold, back, done }: Props) {
  const [method, setMethod] = useState<string>("UPI");
  const [stage, setStage] = useState<
    "review" | "processing" | "paid" | "issue"
  >("review");
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now);
  const [issue, setIssue] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const [payShare, setPayShare] = useState(1);
  const remaining = Math.max(
    0,
    Math.ceil((Date.parse(hold.expires) - now) / 1000),
  );
  const busy = splitting || stage === "processing" || stage === "paid";
  const total = hold.price * hold.tickets;
  const selection = hold.zone ? "passes" : "seats";
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  async function pay() {
    if (busy || !remaining) return;
    setStage("processing");
    setError("");
    try {
      const [booking] = await Promise.all([
        api<Booking>(
          "/events/" + show.id + "/book",
          {
            tickets: hold.tickets,
            ...(hold.zone ? { zone: hold.zone } : { seats: hold.seats }),
            holdId: hold.id,
            accessible: hold.accessible,
            expectedPrice: hold.price,
            payment: method,
            simulateIssue: issue,
          },
          "POST",
          hold.id,
        ),
        new Promise((resolve) => setTimeout(resolve, 1250)),
      ]);
      if (booking.status !== "confirmed") {
        back("This booking has already been cancelled.");
        return;
      }
      setStage("paid");
      setTimeout(() => done(booking), 700);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        back(err.message);
        return;
      }
      setError((err as Error).message);
      setStage(
        err instanceof ApiError && err.status === 402 ? "issue" : "review",
      );
    }
  }
  return (
    <Modal
      title={
        stage === "issue"
          ? "Refund scheduled"
          : busy
            ? stage === "paid"
              ? "Payment successful"
              : "Processing payment"
            : "Review & pay"
      }
      close={() => {
        if (!busy) back();
      }}
    >
      {splitting ? (
        <p className="mt-4">Preparing your group link…</p>
      ) : busy ? (
        <div className="paymentAnimation" role="status">
          <div className={"payOrb " + (stage === "paid" ? "approved" : "")}>
            {stage === "paid" ? <Check /> : <LoaderCircle />}
          </div>
          <h2>{money(total)}</h2>
          <p>
            {method} ·{" "}
            {stage === "paid"
              ? "Your tickets are ready"
              : "Confirming your tickets…"}
          </p>
        </div>
      ) : stage === "issue" ? (
        <div className="grid gap-5 mt-6">
          <p role="alert">{error}</p>
          <button className="primary" onClick={() => back()}>
            Return to {selection}
          </button>
        </div>
      ) : (
        <>
          <div className="checkoutTicket">
            <div className="flex justify-between items-center gap-2">
              <b>{show.name}</b>
              <span>
                <LockKeyhole size={14} />
                {Math.floor(remaining / 60)}:
                {String(remaining % 60).padStart(2, "0")}
              </span>
            </div>
            <p>
              {day(show.date)} · {time(show.date)} IST
            </p>
            <p>{show.venue}</p>
            <b className="flex gap-2 items-center mt-3">
              <Ticket size={18} />
              {ticketLabel(hold)}
            </b>
            <div className="flex justify-between pt-3 mt-3 border-t border-white/15">
              <p>
                {hold.tickets} × {money(hold.price)}
              </p>
              <b>{money(total)}</b>
            </div>
          </div>
          {remaining > 0 ? (
            <>
              <b>Payment method</b>
              <div className="payMethods">
                {methods.map(([name, Icon]) => (
                  <button
                    key={name}
                    onClick={() => setMethod(name)}
                    aria-pressed={method === name}
                  >
                    <Icon />
                    {name}
                  </button>
                ))}
              </div>
              <p>Simulated payment · No money will be charged.</p>
              <small>
                Refunds for cancellations or payment issues take 3–4 business
                days in this simulation.
              </small>
              {total > 0 && (
                <label className="issueToggle">
                  <input
                    type="checkbox"
                    checked={issue}
                    onChange={(e) => setIssue(e.target.checked)}
                  />
                  Simulate a payment issue
                </label>
              )}
              {error && <p role="alert">{error}</p>}
              <button className="primary w-full mt-4" onClick={pay}>
                <LockKeyhole />
                {total ? "Pay " + money(total) : "Confirm free booking"}
              </button>
              {hold.tickets > 1 &&
                hold.tickets <= 6 &&
                !hold.accessible &&
                total > 0 &&
                !issue && (
                  <div className="splitBox">
                    <b>Split with friends</b>
                    <small>
                      Confirm one ticket now. Friends get up to three minutes to
                      pay for the others. Unpaid tickets return to sale.
                      Simulated payment only.
                    </small>
                    {!hold.zone && (
                      <label>
                        Your seat
                        <select
                          value={payShare}
                          onChange={(e) => setPayShare(+e.target.value)}
                        >
                          {[...hold.seats]
                            .sort((a, b) => a - b)
                            .map((n, i) => (
                              <option key={n} value={i + 1}>
                                {seatLabel(n)}
                              </option>
                            ))}
                        </select>
                      </label>
                    )}
                    <button
                      className="chip w-full"
                      onClick={async () => {
                        setSplitting(true);
                        try {
                          const group = await api<{ id: string }>(
                            "/events/" + show.id + "/groups",
                            {
                              holdId: hold.id,
                              payShare,
                              expectedPrice: hold.price,
                            },
                          );
                          location.hash = "group/" + group.id;
                        } catch (e) {
                          setError((e as Error).message);
                          setSplitting(false);
                        }
                      }}
                    >
                      Pay {money(hold.price)} &amp; invite friends
                    </button>
                  </div>
                )}
            </>
          ) : (
            <p role="alert">Your hold expired. Return to check availability.</p>
          )}
          <button className="w-full mt-4 back" onClick={() => back()}>
            <ArrowLeft /> Change {selection}
          </button>
        </>
      )}
    </Modal>
  );
}
