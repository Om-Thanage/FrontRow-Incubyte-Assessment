import { createRoot } from "react-dom/client";
import { useEffect, useState, useCallback, lazy, Suspense } from "react";
import {
  Ticket,
  Search,
  LogOut,
  UserRound,
  Check,
  Compass,
  Settings2,
  X,
} from "lucide-react";
import {
  api,
  ticketLabel,
  type Show,
  type Session,
  type Booking,
  money,
} from "./model";
import { Discover } from "./Discover";
import { Auth, Modal } from "./controls";
import { SeatPicker } from "./SeatPicker";
import { Manage } from "./Manage";
import { Details } from "./Details";
import { Bookings } from "./Bookings";
import { useLive } from "./live";
import { GroupPage } from "./Group";
import "./style.css";
import "./experience.css";
import "./tickets.css";
const Account = lazy(() => import("./Account"));

function App() {
  const [session, setSession] = useState<Session | null>(() =>
    JSON.parse(sessionStorage.getItem("session") ?? "null"),
  );
  const [page, setPage] = useState(location.hash.slice(1) || "discover");
  const [auth, setAuth] = useState(
    () => !session && location.hash === "#account",
  );
  const [shows, setShows] = useState<Show[]>([]);
  const [items, setItems] = useState<Booking[]>([]);
  const [selected, setSelected] = useState("");
  const [receipt, setReceipt] = useState<Booking>();
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((n) => n + 1), []);
  useLive(refresh);
  const admin = session?.user.role === "admin";
  const event = shows.find((s) => s.id === selected);
  function navigate(next: string) {
    setSearch("");
    setSelected("");
    setReceipt(undefined);
    location.hash = next;
    setPage(next);
    window.scrollTo(0, 0);
  }
  function clear() {
    sessionStorage.removeItem("session");
    setSession(null);
    setItems([]);
    setShows([]);
    setLoading(true);
    navigate("discover");
  }
  useEffect(() => {
    function expired() {
      clear();
      setAuth(true);
    }
    function back() {
      setPage(location.hash.slice(1) || "discover");
      setSelected("");
    }
    window.addEventListener("expired", expired);
    window.addEventListener("hashchange", back);
    const tick = setInterval(
      () => setShows((existing) => [...existing]),
      15000,
    );
    return () => {
      window.removeEventListener("expired", expired);
      window.removeEventListener("hashchange", back);
      clearInterval(tick);
    };
  }, []);
  useEffect(() => {
    let active = true;
    Promise.all([
      api<Show[]>(
        (session ? "/events" : "/preview") +
          (selected || revision || page === "manage" ? "?fresh=1" : ""),
      ),
      session && page === "bookings" ? api<Booking[]>("/bookings/me") : null,
    ])
      .then(([data, tickets]) => {
        if (active) {
          setShows(data);
          if (tickets) setItems(tickets);
          if (selected && !data.some((e) => e.id === selected)) {
            setError("This event is no longer available.");
            setSelected("");
          } else setError("");
        }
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
  }, [revision, session, page, selected]);
  const bookings = page === "bookings" && session;
  const manage = page === "manage" && admin;
  const detail = page.startsWith("event/")
    ? shows.find((s) => s.id === page.split("/")[1])
    : null;
  return (
    <>
      <header>
        <div className="wrap bar">
          <button className="brand" onClick={() => navigate("discover")}>
            <i />
            <span>Frontrow</span>
          </button>
          <nav>
            <button
              className={
                !bookings && !manage && page !== "account" ? "current" : ""
              }
              onClick={() => navigate("discover")}
            >
              <Compass />
              Discover
            </button>
            <button
              className={bookings ? "current" : ""}
              onClick={() => (session ? navigate("bookings") : setAuth(true))}
            >
              <Ticket />
              My bookings
            </button>
            {admin && (
              <button
                className={manage ? "current" : ""}
                onClick={() => navigate("manage")}
              >
                <Settings2 />
                Manage
              </button>
            )}
          </nav>
          <div className="search">
            <Search />
            <input
              aria-label="Search events"
              placeholder="Search events, venues..."
              value={search}
              onChange={(e) => {
                if (page !== "discover") navigate("discover");
                setSearch(e.target.value);
              }}
            />
            {search && (
              <button aria-label="Clear search" onClick={() => setSearch("")}>
                <X />
              </button>
            )}
          </div>
          {session ? (
            <div className="user">
              <button
                className="profileButton"
                aria-label="Account settings"
                title="Account settings"
                onClick={() => navigate("account")}
              >
                <span>{session.user.email[0].toUpperCase()}</span>
                Account
              </button>
              <button
                aria-label="Sign out"
                title="Sign out"
                onClick={async () => {
                  try {
                    await api("/auth/logout", {});
                    clear();
                  } catch (err) {
                    setError((err as Error).message);
                  }
                }}
              >
                <LogOut />
              </button>
            </div>
          ) : (
            <button className="sign" onClick={() => setAuth(true)}>
              <UserRound />
              Sign in
            </button>
          )}
        </div>
      </header>
      <main className="wrap">
        {error && (
          <div className="entry">
            <p role="alert">{error}</p>
            <button className="link" onClick={refresh}>
              Retry
            </button>
          </div>
        )}
        {page === "account" ? (
          session ? (
            <Suspense fallback={<div className="empty">Loading account…</div>}>
              <Account
                updateEmail={(email) => {
                  const changed = {
                    ...session,
                    user: { ...session.user, email },
                  };
                  sessionStorage.setItem("session", JSON.stringify(changed));
                  setSession(changed);
                }}
              />
            </Suspense>
          ) : (
            <div className="empty">
              <h2>Account settings</h2>
              <button className="primary" onClick={() => setAuth(true)}>
                Sign in to continue
              </button>
            </div>
          )
        ) : loading ? (
          <div className="empty">Loading events…</div>
        ) : page.startsWith("group/") ? (
          <GroupPage
            key={page}
            id={page.slice(6)}
            loggedIn={!!session}
            login={() => setAuth(true)}
          />
        ) : detail ? (
          <Details
            key={detail.id}
            show={detail}
            loggedIn={!!session}
            login={() => setAuth(true)}
            back={() => navigate("discover")}
            choose={() => setSelected(detail.id)}
          />
        ) : manage ? (
          <Manage shows={shows} refresh={refresh} />
        ) : bookings ? (
          <Bookings
            shows={shows}
            items={items}
            refresh={refresh}
            browse={() => navigate("discover")}
          />
        ) : (
          <Discover
            shows={shows}
            search={search}
            clear={() => setSearch("")}
            choose={(s) =>
              s.waitingRoom || !s.available
                ? navigate("event/" + s.id)
                : setSelected(s.id)
            }
            details={(s) => navigate("event/" + s.id)}
          />
        )}
      </main>
      {event && (
        <SeatPicker
          key={event.id}
          show={event}
          loggedIn={!!session}
          login={() => setAuth(true)}
          close={() => setSelected("")}
          refresh={refresh}
          done={(b) => {
            setSelected("");
            setReceipt(b);
            refresh();
          }}
        />
      )}
      {auth && (
        <Auth
          close={() => setAuth(false)}
          done={(s) => {
            sessionStorage.setItem("session", JSON.stringify(s));
            setSession(s);
            setAuth(false);
          }}
        />
      )}
      {receipt && (
        <Modal title="Booking confirmed" close={() => setReceipt(undefined)}>
          <div className="empty">
            <Check />
            <h3>{receipt.name}</h3>
            <p>
              {ticketLabel(receipt)} · {money(receipt.total)}
            </p>
            <button className="primary" onClick={() => navigate("bookings")}>
              View my bookings
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
