import { useState } from "react";
import { Plus, Pencil, Trash2, Armchair } from "lucide-react";
import { Modal } from "./controls";
import { api, artwork, day, localDate, money, type Show } from "./model";

type Action = "New event" | "Edit event" | "Add seats" | "Delete event";
export function Manage({
  shows,
  refresh,
}: {
  shows: Show[];
  refresh: () => void;
}) {
  const [editing, setEditing] = useState<{ action: Action; show?: Show }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function open(action: Action, show?: Show) {
    setEditing({ action, show });
    setError("");
  }
  const { action, show } = editing ?? {};
  async function save(form: FormData) {
    setBusy(true);
    try {
      const path = "/events" + (show ? "/" + show.id : "");
      if (action === "Delete event") await api(path, undefined, "DELETE");
      else if (action === "Add seats")
        await api(path + "/add-seats", { seats: Number(form.get("seats")) });
      else
        await api(
          path,
          {
            ...Object.fromEntries(form),
            price: Number(form.get("price")),
            art: Number(form.get("art")),
            date: form.get("date") + ":00+05:30",
            ...(!show ? { seats: Number(form.get("seats")) } : {}),
          },
          show ? "PUT" : "POST",
        );
      setEditing(undefined);
      refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="heading">
        <h2>Manage events</h2>
        <button className="primary" onClick={() => open("New event")}>
          <Plus />
          New event
        </button>
      </div>
      <section className="metrics">
        {[
          ["Upcoming shows", shows.length],
          [
            "Tickets booked",
            shows.reduce((n, e) => n + e.taken.length - e.held.length, 0),
          ],
          ["In checkout", shows.reduce((n, e) => n + e.held.length, 0)],
          ["Available", shows.reduce((n, e) => n + e.available, 0)],
        ].map(([label, count]) => (
          <div key={label}>
            <small>{label}</small>
            <strong>{count}</strong>
          </div>
        ))}
      </section>
      {shows.map((e) => (
        <article key={e.id} className="entry">
          <div className="thumbnail" style={artwork(e.art)} />
          <div className="flex-1 min-w-0">
            <h3>{e.name}</h3>
            <p>
              {e.code} · {day(e.date)} · {money(e.price)} · {e.available}/
              {e.seats} left
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="chip" onClick={() => open("Add seats", e)}>
              <Armchair />
              Add seats
            </button>
            <button
              className="round"
              aria-label="Edit event"
              onClick={() => open("Edit event", e)}
            >
              <Pencil />
            </button>
            <button
              className="round"
              aria-label="Delete event"
              onClick={() => open("Delete event", e)}
            >
              <Trash2 />
            </button>
          </div>
        </article>
      ))}
      {action && (
        <Modal title={action} close={() => setEditing(undefined)}>
          <form
            className="grid grid-cols-2 gap-4 mt-5"
            onSubmit={(e) => {
              e.preventDefault();
              save(new FormData(e.currentTarget));
            }}
          >
            {action === "Delete event" ? (
              <p className="col-span-2">
                Remove {show?.name} from the calendar?
              </p>
            ) : (
              <>
                {action !== "Add seats" && (
                  <>
                    <label className="col-span-2">
                      Event name
                      <input required name="name" defaultValue={show?.name} />
                    </label>
                    <label>
                      Event code
                      <input required name="code" defaultValue={show?.code} />
                    </label>
                    <label>
                      Category
                      <input
                        required
                        name="category"
                        defaultValue={show?.category}
                      />
                    </label>
                    <label className="col-span-2">
                      Venue
                      <input required name="venue" defaultValue={show?.venue} />
                    </label>
                    <label className="col-span-2">
                      Performers or teams
                      <input
                        name="performers"
                        maxLength={350}
                        placeholder="Names separated by commas"
                        defaultValue={show?.performers}
                      />
                    </label>
                    <label className="col-span-2">
                      About the show
                      <textarea
                        name="description"
                        maxLength={1800}
                        defaultValue={show?.description}
                      />
                    </label>
                    <label className="col-span-2">
                      Date and time (IST)
                      <input
                        required
                        type="datetime-local"
                        min={localDate(new Date().toISOString())}
                        name="date"
                        defaultValue={show && localDate(show.date)}
                      />
                    </label>
                    <label>
                      Price (₹)
                      <input
                        name="price"
                        type="number"
                        required
                        min="0"
                        step=".01"
                        defaultValue={show?.price}
                      />
                    </label>
                    <label>
                      Artwork
                      <select name="art" defaultValue={show?.art ?? 4}>
                        {[
                          "Rock",
                          "Pop",
                          "Comedy",
                          "Cricket",
                          "Dance",
                          "Art",
                          "Jazz",
                        ].map((name, i) => (
                          <option key={name} value={i - 1}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
                {action !== "Edit event" && (
                  <label className="col-span-2">
                    {show ? "Additional seats" : "Capacity"}
                    <input
                      required
                      type="number"
                      name="seats"
                      min={show ? 1 : 0}
                      max={10000 - (show?.seats ?? 0)}
                    />
                  </label>
                )}
              </>
            )}
            {error && (
              <p className="col-span-2" role="alert">
                {error}
              </p>
            )}
            <button disabled={busy} className="primary col-span-2">
              {action === "Delete event" ? "Confirm delete" : "Save"}
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
