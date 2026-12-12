import { useFeed, useAction, useClock, left } from "./live";
import { type Show, type Booking, money, ticketLabel, closed } from "./model";
import { Ticket } from "lucide-react";

type Queue = {
  waiting: number;
  priority: boolean;
  joined: string | null;
  until: string | null;
  nextDraw: string | null;
};
export function Access({
  show,
  loggedIn,
  login,
  choose,
}: {
  show: Show;
  loggedIn: boolean;
  login: () => void;
  choose: () => void;
}) {
  const path = "/events/" + show.id;
  const room = useFeed<Queue>(
    loggedIn && show.waitingRoom ? path + "/queue" : "",
  );
  const offers = useFeed<(Booking & { mine: boolean })[]>(
    loggedIn ? path + "/resale" : "",
  );
  const action = useAction(() => {
    room.reload();
    offers.reload();
  });
  const now = useClock();
  const q = room.data;
  const admitted = !!q?.until && Date.parse(q.until) > now;
  const blocked = show.waitingRoom && !admitted;
  const sections = [
    ...(show.seats > show.accessRows * 2 &&
    show.seats - show.accessRows * 2 ===
      show.taken.filter((n) => n > show.accessRows * 12 || (n - 1) % 12 >= 2)
        .length
      ? [""]
      : []),
    ...show.zones.filter((z) => !z.available).map((z) => z.name),
  ];
  return (
    <>
      {show.waitingRoom && (
        <div className="splitBox">
          <b>Randomized waiting room</b>
          <small>
            Every 30 seconds up to {show.batchSize} people get five minutes to
            book. A quarter of places, rounded up, go to invited fans first.
            Unused places return to the open draw.
          </small>
          {q?.priority && <b className="link">Fan priority active</b>}
          {admitted ? (
            <p>Your turn · {left(q.until!, now)} left to start checkout</p>
          ) : q?.joined ? (
            <p role="status">
              {q.waiting} waiting · Next draw{" "}
              {q.nextDraw ? left(q.nextDraw, now) : "soon"}
            </p>
          ) : (
            <button
              className="primary"
              disabled={action.busy}
              onClick={() =>
                loggedIn ? action.run(path + "/queue", {}, "") : login()
              }
            >
              Join waiting room
            </button>
          )}
        </div>
      )}
      {!blocked && (
        <button
          className="primary w-full my-4"
          disabled={closed(show)}
          onClick={choose}
        >
          <Ticket />
          {closed(show) ? "Unavailable" : "Book tickets"}
        </button>
      )}
      {!blocked &&
        sections.map((z) => (
          <button
            className="chip mb-2"
            key={z}
            disabled={action.busy}
            onClick={() =>
              loggedIn
                ? action.run(
                    path + "/waitlist",
                    z ? { zone: z } : {},
                    "Check My bookings for your waitlist and two-minute offer.",
                  )
                : login()
            }
          >
            Join waitlist · {z || "Numbered seats"}
          </button>
        ))}
      {!!sections.length && (
        <small className="block mb-3">
          One waitlist place per show. The next available single ticket is held
          for two minutes in My bookings.
        </small>
      )}
      {!loggedIn && (
        <button className="link mb-3" onClick={login}>
          Sign in for face-value resale
        </button>
      )}
      {!!offers.data?.length && (
        <div className="splitBox">
          <b>Face-value resale</b>
          <small>Whole bookings · Simulated payment</small>
          {offers.data.map((b) => (
            <div key={b.id}>
              <p>{ticketLabel(b)}</p>
              <button
                className="chip"
                disabled={action.busy || b.mine || blocked}
                onClick={() =>
                  action.run(
                    "/bookings/" + b.id + "/buy",
                    { total: b.total },
                    "Confirmed in My bookings.",
                  )
                }
              >
                {b.mine ? "Your listing" : "Buy for " + money(b.total)}
              </button>
            </div>
          ))}
        </div>
      )}
      {action.message && <p role="status">{action.message}</p>}
      {(action.error || room.error || offers.error) && (
        <p role="alert">{action.error || room.error || offers.error}</p>
      )}
    </>
  );
}
