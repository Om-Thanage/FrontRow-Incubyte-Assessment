import { useState } from "react";
import { api, ticketLabel, type Show } from "./model";
import { useFeed, useClock, left, useAction } from "./live";
import { Checkout, type Hold } from "./Checkout";
type Offer = Hold & { eventId: string };
type Feed = {
  groups: { id: string; name: string; expires: string }[];
  offers: Offer[];
  waiting: { eventId: string; zone: string | null }[];
};
export function Activity({
  shows,
  refresh,
}: {
  shows: Show[];
  refresh: () => void;
}) {
  const { data, reload, error } = useFeed<Feed>("/activity");
  const now = useClock();
  const [offer, select] = useState<Offer>();
  const active = shows.find((s) => s.id === offer?.eventId);
  const action = useAction(reload);
  const [message, setMessage] = useState("");
  async function release(o: Offer) {
    await api("/events/" + o.eventId + "/holds/" + o.id, undefined, "DELETE");
    reload();
    refresh();
  }
  return (
    <>
      {data?.groups.map((g) => (
        <a className="entry" key={g.id} href={"#group/" + g.id}>
          <b>{g.name} · Split with friends</b>
          <span className="link">Open group · {left(g.expires, now)}</span>
        </a>
      ))}
      {data?.waiting.map((w) => (
        <div className="entry" key={w.eventId}>
          <b>
            Waitlisted · {shows.find((s) => s.id === w.eventId)?.name} ·{" "}
            {w.zone || "Numbered seat"}
          </b>
          <button
            className="chip"
            onClick={() =>
              action.run(
                "/events/" + w.eventId + "/waitlist",
                undefined,
                "",
                "DELETE",
              )
            }
          >
            Leave waitlist
          </button>
        </div>
      ))}
      {data?.offers.map((o) => (
        <div className="entry" key={o.id}>
          <b>
            {shows.find((s) => s.id === o.eventId)?.name} · {ticketLabel(o)}
          </b>
          <button
            className="primary"
            disabled={Date.parse(o.expires) <= now}
            onClick={() => select(o)}
          >
            Claim offer · {left(o.expires, now)}
          </button>
          <button
            className="chip"
            onClick={() => release(o).catch((e) => setMessage(e.message))}
          >
            Release
          </button>
        </div>
      ))}
      {active && offer && (
        <Checkout
          show={active}
          hold={offer}
          done={() => {
            select(undefined);
            reload();
            refresh();
          }}
          back={(m) => {
            select(undefined);
            setMessage(m ?? "");
            reload();
          }}
        />
      )}
      {(message || error || action.error) && (
        <p role="alert">{message || error || action.error}</p>
      )}
    </>
  );
}
