import { useEffect, useState } from "react";
import { Access } from "./Access";
import { ArrowLeft, Star, CalendarDays, MapPin, Users } from "lucide-react";
import { api, artwork, day, time, money, priceLabel, type Show } from "./model";

type Review = {
  sample: boolean;
  mine: boolean;
  comment: string;
  rating: number;
  updatedAt: string;
};
type Props = {
  show: Show;
  loggedIn: boolean;
  login: () => void;
  back: () => void;
  choose: () => void;
};
export function Details({ show, loggedIn, login, back, choose }: Props) {
  const [entries, setEntries] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [writing, setWriting] = useState(false);
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const path = "/events/" + show.id + "/reviews";
  const own = entries.find((e) => e.mine);
  const average = entries.length
    ? (entries.reduce((sum, e) => sum + e.rating, 0) / entries.length).toFixed(
        1,
      )
    : null;
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    api<Review[]>((loggedIn ? "" : "/preview") + path)
      .then((reviews) => {
        if (active) setEntries(reviews);
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [path, loggedIn, revision]);
  function write() {
    if (!loggedIn) return login();
    setComment(own?.comment ?? "");
    setRating(own?.rating ?? 0);
    setWriting(true);
  }
  return (
    <div className="showDetail">
      <button className="back" onClick={back}>
        <ArrowLeft /> All events
      </button>
      <section className="hero" style={artwork(show.art)}>
        <div className="cover" />
        <div className="heroContent">
          <div className="kicker">{show.category}</div>
          <h1 className={show.name.length > 15 ? "long" : ""}>{show.name}</h1>
          <div className="meta">
            <span>
              <CalendarDays />
              {day(show.date)} · {time(show.date)} IST
            </span>
            <span>
              <MapPin />
              {show.venue}
            </span>
          </div>
        </div>
      </section>
      <div className="detailGrid">
        <div>
          <h2>About the show</h2>
          <p>
            {show.description ||
              "The organizer hasn't added a description yet."}
          </p>
          <h3>{show.category === "Sports" ? "Teams" : "Lineup"}</h3>
          {show.spotify && (
            <a
              className="link"
              href={show.spotify}
              target="_blank"
              rel="noopener noreferrer"
            >
              Listen on Spotify ↗
            </a>
          )}
          <div className="artists">
            {show.performers ? (
              show.performers
                .split(",")
                .filter((p) => p.trim())
                .map((p, i) => (
                  <span key={i}>
                    <i aria-hidden="true">{p.trim()[0]}</i>
                    <b>{p.trim()}</b>
                  </span>
                ))
            ) : (
              <p>To be announced</p>
            )}
          </div>
          <section className="reviews">
            <div className="heading">
              <h2>
                Reviews{" "}
                {average && (
                  <small>
                    ★ {average} ({entries.length})
                  </small>
                )}
              </h2>
              {!writing && (
                <button className="chip" onClick={write}>
                  <Star />
                  {own
                    ? "Edit review"
                    : loggedIn
                      ? "Write a review"
                      : "Sign in to review"}
                </button>
              )}
            </div>
            {error && <p role="alert">{error}</p>}
            {writing && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setSaving(true);
                  try {
                    await api(path, { rating, comment }, "PUT");
                    setWriting(false);
                    setRevision((n) => n + 1);
                  } catch (err) {
                    setError((err as Error).message);
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                <div className="stars">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      type="button"
                      key={n}
                      aria-label={n + " stars"}
                      aria-pressed={rating === n}
                      onClick={() => setRating(n)}
                    >
                      <Star fill={n <= rating ? "currentColor" : "none"} />
                    </button>
                  ))}
                </div>
                <textarea
                  aria-label="Review"
                  placeholder="What would you tell another fan?"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  minLength={1}
                  maxLength={800}
                  required
                />
                <div className="flex gap-3 my-4">
                  <button
                    className="primary"
                    disabled={!rating || !comment.trim() || saving}
                  >
                    Save review
                  </button>
                  <button
                    type="button"
                    className="chip"
                    onClick={() => setWriting(false)}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
            {loading ? (
              <p>Loading reviews…</p>
            ) : (
              !error &&
              !entries.length &&
              !writing && (
                <p>No reviews yet. Share your thoughts on the lineup.</p>
              )
            )}
            {entries.map((entry, i) => (
              <article key={i}>
                <b>
                  {entry.sample
                    ? "Sample review"
                    : entry.mine
                      ? "You"
                      : "Frontrow fan"}
                </b>{" "}
                <small> · {day(entry.updatedAt)}</small>
                <strong>★ {entry.rating}/5</strong>
                <p>{entry.comment}</p>
              </article>
            ))}
          </section>
        </div>
        <aside>
          <div className="flex justify-between items-center">
            <h3>
              {priceLabel(show)} <small>/ ticket</small>
            </h3>
            <p className="flex items-center gap-2">
              <Users size={16} />
              {show.available} left
            </p>
          </div>
          <Access
            show={show}
            loggedIn={loggedIn}
            login={login}
            choose={choose}
          />
          {show.zones.length > 0 && (
            <div className="grid gap-2 mb-4">
              {!!show.seats && <p>Numbered seats · {money(show.price)}</p>}
              {show.zones.map((z) => (
                <p key={z.name}>
                  {z.name} · Standing ·{" "}
                  {z.available ? money(z.price) : "Sold out"}
                </p>
              ))}
            </div>
          )}
          <p>
            {!!show.seats && "Pick seats together and preview the view in 3D. "}
            {!!show.zones.length &&
              "Standing passes give access to a zone. Choose your spot on arrival. "}
            Your group is held for two minutes at checkout.
          </p>
        </aside>
      </div>
    </div>
  );
}
