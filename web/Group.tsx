import { useState } from "react";
import { Users, Link2, Check, CircleCheck } from "lucide-react";
import { money, seatLabel, day, time } from "./model";
import { useFeed, useAction, useClock, left } from "./live";

type Group = {
  name: string;
  date: string;
  venue: string;
  price: number;
  zone: string | null;
  expires: string;
  leader: boolean;
  shares: {
    share: number;
    seat: number;
    paid: boolean;
    mine: boolean;
    available: boolean;
  }[];
};
export function GroupPage({
  id,
  loggedIn,
  login,
}: {
  id: string;
  loggedIn: boolean;
  login: () => void;
}) {
  const path = "/groups/" + encodeURIComponent(id);
  const { data: g, reload, error } = useFeed<Group>(loggedIn ? path : "");
  const action = useAction(reload);
  const now = useClock();
  const [copied, setCopied] = useState(false);
  if (!loggedIn)
    return (
      <div className="empty">
        <Users />
        <h2>Your group invitation</h2>
        <p>Sign in to choose and pay for a ticket.</p>
        <button className="primary" onClick={login}>
          Join group
        </button>
      </div>
    );
  if (!g) return <div className="empty">{error || "Opening your group…"}</div>;
  const paid = g.shares.filter((x) => x.paid).length;
  const notice =
    action.message ||
    (g.shares.some((s) => s.mine)
      ? "Ticket confirmed. Find it in My bookings."
      : "");
  const open = Date.parse(g.expires) > now && g.shares.some((s) => s.available);
  return (
    <section className="party">
      <div className="partyTitle">
        <div className="kicker">
          <Users size={16} />
          Flexible booking
        </div>
        <h2>{g.name}</h2>
        <p>
          {day(g.date)} · {time(g.date)} · {g.venue}
        </p>
      </div>
      <div className="splitBox">
        <div className="flex justify-between gap-3">
          <b>
            {paid} of {g.shares.length} paid
          </b>
          <b className="link">
            {open
              ? left(g.expires, now) + " left"
              : paid === g.shares.length
                ? "All paid"
                : "Closed"}
          </b>
        </div>
        <progress value={paid} max={g.shares.length} />
        <p>
          Your organizer has paid for one ticket. Each simulated payment
          confirms one more. Unpaid tickets return to sale when time runs out.
        </p>
        {open && (
          <>
            <label>
              Anyone with this link can join
              <input
                readOnly
                value={location.href}
                onFocus={(e) => e.target.select()}
              />
            </label>
            <button
              className="chip"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(location.href);
                  setCopied(true);
                } catch {
                  setCopied(false);
                }
              }}
            >
              <Link2 />
              {copied ? "Copied" : "Copy invite link"}
            </button>
          </>
        )}
      </div>
      <div className="shareList">
        {g.shares.map((s) => (
          <div className="passLine" key={s.share}>
            <b>
              {g.zone
                ? g.zone + " · Pass " + s.share
                : "Seat " + seatLabel(s.seat)}
            </b>
            {s.paid ? (
              <span className="link">
                <Check size={15} />
                {s.mine ? "Paid by you" : "Paid"}
              </span>
            ) : open && s.available ? (
              <button
                disabled={action.busy}
                className="primary"
                onClick={() =>
                  action.run(
                    path + "/pay",
                    { share: s.share },
                    "Ticket confirmed. Find it in My bookings.",
                  )
                }
              >
                Pay {money(g.price)}
              </button>
            ) : (
              <small>Released</small>
            )}
          </div>
        ))}
      </div>
      {((open && g.leader) || notice || error || action.error) && (
        <div className="partyFooter">
          {open && g.leader && (
            <button
              disabled={action.busy}
              className="chip"
              onClick={() =>
                action.run(
                  path,
                  undefined,
                  "All unpaid tickets released.",
                  "DELETE",
                )
              }
            >
              Release unpaid tickets
            </button>
          )}
          {notice && !action.error && (
            <p role="status">
              <CircleCheck size={18} />
              <span>{notice}</span>
            </p>
          )}
          {(error || action.error) && (
            <p role="alert">{error || action.error}</p>
          )}
        </div>
      )}
    </section>
  );
}
