import { useState } from "react";
import {
  CalendarDays,
  MapPin,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  SlidersHorizontal,
  Music2,
  Drama,
  MicVocal,
  Trophy,
  Palette,
  LayoutGrid,
  Ticket,
  Flame,
  Star,
} from "lucide-react";
import {
  artwork,
  closed,
  day,
  time,
  localDate,
  priceLabel,
  prices,
  type Show,
} from "./model";
import { Modal } from "./controls";

const icons = {
  Music: Music2,
  Comedy: MicVocal,
  Sports: Trophy,
  Theatre: Drama,
  Art: Palette,
};
const defaults = { from: "", to: "", min: "", max: "" };
type Filters = typeof defaults;
function filterDatePrice(e: Show, f: Filters) {
  const date = localDate(e.date).slice(0, 10);
  return (
    (!f.from || date >= f.from) &&
    (!f.to || date <= f.to) &&
    prices(e).some(
      (value) =>
        (!f.min || value >= Number(f.min)) &&
        (!f.max || value <= Number(f.max)),
    )
  );
}
type Props = {
  shows: Show[];
  search: string;
  clear: () => void;
  choose: (show: Show) => void;
  details: (show: Show) => void;
};
export function Discover({ shows, search, clear, choose, details }: Props) {
  const [slide, setSlide] = useState(0);
  const [category, setCategory] = useState("");
  const [filters, setFilters] = useState(defaults);
  const [draft, setDraft] = useState<Filters | null>(null);
  const categories = [...new Set(shows.map((e) => e.category))];
  const highlighted = shows.find((e) => e.art === -1);
  const featured = [
    ...new Set([...(highlighted ? [highlighted] : []), ...shows]),
  ].slice(0, 4);
  const hero = featured[slide % featured.length];
  const filtered = Object.values(filters).filter(Boolean).length;
  const browsing = !search && !category && !filtered;
  const matches = shows.filter(
    (e) =>
      (!category || category === e.category) &&
      filterDatePrice(e, filters) &&
      [e.name, e.venue, e.category, e.performers]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const cards =
    browsing && hero && matches.length > 1
      ? [...matches.filter((e) => e.id !== hero.id), hero]
      : matches;
  function reset() {
    setFilters(defaults);
    setCategory("");
    clear();
  }
  return (
    <>
      {browsing && hero && (
        <section className="hero" style={artwork(hero.art)}>
          <div className="cover" />
          <div className="heroContent">
            <div className="kicker">
              <Flame fill="currentColor" size={16} /> Featured event
            </div>
            <h1 className={hero.name.length > 15 ? "long" : ""}>{hero.name}</h1>
            <div className="meta">
              <span>
                <CalendarDays />
                {day(hero.date)} · {time(hero.date)}
              </span>
              <span>
                <MapPin />
                {hero.venue}
              </span>
            </div>
            <div className="flex gap-6 items-center mt-7">
              <button
                className="primary"
                disabled={closed(hero)}
                onClick={() => choose(hero)}
              >
                <Ticket />
                {closed(hero) ? "Unavailable" : "Book tickets"}
              </button>
              <b className="heroPrice">
                {priceLabel(hero)} <small>/ ticket</small>
              </b>
              <button className="infoLink" onClick={() => details(hero)}>
                Show details <ArrowUpRight />
              </button>
            </div>
          </div>
          {featured.length > 1 && (
            <div className="slides">
              {featured.map((e, i) => (
                <button
                  key={e.id}
                  onClick={() => setSlide(i)}
                  className={hero === e ? "active" : ""}
                  aria-label={"Show " + e.name}
                />
              ))}
              <button
                className="round ml-3"
                aria-label="Previous event"
                onClick={() =>
                  setSlide((slide + featured.length - 1) % featured.length)
                }
              >
                <ChevronLeft />
              </button>
              <button
                className="round"
                aria-label="Next event"
                onClick={() => setSlide((slide + 1) % featured.length)}
              >
                <ChevronRight />
              </button>
            </div>
          )}
        </section>
      )}
      <div className="heading">
        <h2>{browsing ? "Explore events" : "Search results"}</h2>
        {!browsing && (
          <button className="link" onClick={reset}>
            Clear filters
          </button>
        )}
      </div>
      <div className="filterBar">
        <div className="chips">
          {["", ...categories].map((c) => {
            const Icon = c
              ? (icons[c as keyof typeof icons] ?? Star)
              : LayoutGrid;
            return (
              <button
                key={c}
                aria-pressed={category === c}
                className="chip"
                onClick={() => setCategory(c)}
              >
                <Icon />
                {c || "All events"}
              </button>
            );
          })}
        </div>
        <button className="chip" onClick={() => setDraft(filters)}>
          <SlidersHorizontal />
          Filters {filtered || ""}
        </button>
      </div>
      <div className="cards">
        {cards.map((e) => (
          <article className="event" key={e.id}>
            <button
              aria-label={"View " + e.name}
              className="photo"
              onClick={() => details(e)}
              style={artwork(e.art)}
            >
              <span className="badge">
                {e.category}
                {e.zones.length ? " · Standing" : ""}
              </span>
              {e.available < 15 && (
                <span className="badge remaining">
                  {e.available ? e.available + " left" : "Sold out"}
                </span>
              )}
            </button>
            <div className="details">
              <div className="date">
                {day(e.date)} · {time(e.date)}
              </div>
              <h3>
                <button onClick={() => details(e)}>
                  {e.name}
                  <ArrowUpRight size={16} />
                </button>
              </h3>
              <p className="flex gap-1 items-center">
                <MapPin size={15} />
                {e.venue}
              </p>
              <div className="flex justify-between items-center border-t border-white/10 pt-4 mt-4">
                <b>
                  {priceLabel(e)} <small>/ ticket</small>
                </b>
                <button
                  className="book"
                  onClick={() => choose(e)}
                  disabled={closed(e)}
                >
                  {closed(e) ? (e.available ? "Started" : "Sold out") : "Book"}
                  <ArrowUpRight size={17} />
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
      {!matches.length && (
        <div className="empty">
          <Ticket />
          <h3>No events found</h3>
          <p>
            {browsing
              ? "Check back for upcoming shows."
              : "Try another name, city or date."}
          </p>
        </div>
      )}
      {draft && (
        <Modal title="Filters" close={() => setDraft(null)}>
          <form
            className="grid grid-cols-2 gap-4 mt-5"
            onSubmit={(e) => {
              e.preventDefault();
              setFilters(draft);
              setDraft(null);
            }}
          >
            <label>
              From
              <input
                type="date"
                name="from"
                value={draft.from}
                onChange={(e) => setDraft({ ...draft, from: e.target.value })}
              />
            </label>
            <label>
              Until
              <input
                type="date"
                name="to"
                min={draft.from}
                value={draft.to}
                onChange={(e) => setDraft({ ...draft, to: e.target.value })}
              />
            </label>
            <label>
              Min price (₹)
              <input
                type="number"
                name="min"
                min="0"
                step="0.01"
                value={draft.min}
                onChange={(e) => setDraft({ ...draft, min: e.target.value })}
              />
            </label>
            <label>
              Max price (₹)
              <input
                type="number"
                name="max"
                min={draft.min || 0}
                step="0.01"
                value={draft.max}
                onChange={(e) => setDraft({ ...draft, max: e.target.value })}
              />
            </label>
            <button
              type="button"
              className="link"
              onClick={() => {
                setFilters(defaults);
                setDraft(null);
              }}
            >
              Reset
            </button>
            <button className="primary">Apply filters</button>
          </form>
        </Modal>
      )}
    </>
  );
}
