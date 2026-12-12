import { useState } from "react";
import { Plus, Pencil, Trash2, Armchair } from "lucide-react";
import { Modal } from "./controls";
import { Dashboard } from "./Dashboard";
import {
  api,
  artwork,
  day,
  localDate,
  money,
  priceLabel,
  heldCount,
  capacity,
  type Show,
  type Zone,
} from "./model";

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
  const [numbered, setNumbered] = useState(true);
  const [report, setReport] = useState("");
  const active = shows.find((s) => s.id === report);
  const [zones, setZones] = useState<{ key: string; zone?: Zone }[]>([]);
  function open(action: Action, show?: Show) {
    setEditing({ action, show });
    setNumbered(!show || !!show.seats || !show.zones.length);
    setZones(
      show?.zones.map((zone) => ({ key: crypto.randomUUID(), zone })) ?? [],
    );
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
      else {
        const entries = zones.map(({ key }) => {
          const read = (field: string) => {
            const name = key + field;
            const value = form.get(name);
            form.delete(name);
            return value;
          };
          return {
            name: read("name"),
            capacity: Number(read("capacity")),
            price: Number(read("price")),
          };
        });
        await api(
          path,
          {
            ...Object.fromEntries(form),
            zones: entries,
            accessRows: Number(form.get("accessRows")),
            waitingRoom: form.has("waitingRoom"),
            batchSize: Number(form.get("batchSize")),
            price: numbered ? Number(form.get("price")) : (show?.price ?? 0),
            art: Number(form.get("art")),
            date: form.get("date") + ":00+05:30",
            ...(!show ? { seats: Number(form.get("seats")) } : {}),
          },
          show ? "PUT" : "POST",
        );
      }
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
            shows.reduce(
              (n, e) => n + capacity(e) - e.available - heldCount(e),
              0,
            ),
          ],
          ["In checkout", shows.reduce((n, e) => n + heldCount(e), 0)],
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
              {e.code} · {day(e.date)} · {priceLabel(e)} · {e.available}/
              {capacity(e)} left
            </p>
            {e.zones.map((z) => (
              <p key={z.name}>
                {z.name} · {money(z.price)} · {z.available}/{z.capacity}{" "}
                standing left
              </p>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="chip" onClick={() => setReport(e.id)}>
              Sales & access
            </button>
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
      {active && (
        <Dashboard
          show={active}
          close={() => setReport("")}
          refresh={refresh}
        />
      )}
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
                    {!show && (
                      <label className="col-span-2">
                        Admission
                        <select
                          value={numbered ? "numbered" : "standing"}
                          onChange={(e) => {
                            const next = e.target.value === "numbered";
                            setNumbered(next);
                            if (!next && !zones.length)
                              setZones([{ key: crypto.randomUUID() }]);
                          }}
                        >
                          <option value="numbered">
                            Numbered seats with optional standing
                          </option>
                          <option value="standing">Standing only</option>
                        </select>
                      </label>
                    )}
                    {numbered && (
                      <label>
                        Seat price (₹)
                        <input
                          name="price"
                          type="number"
                          required
                          min="0"
                          step=".01"
                          defaultValue={show?.price}
                        />
                      </label>
                    )}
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
                {action !== "Edit event" &&
                  (numbered || action === "Add seats") && (
                    <label className="col-span-2">
                      {show ? "Additional seats" : "Capacity (numbered seats)"}
                      <input
                        required
                        type="number"
                        name="seats"
                        min={show ? 1 : 0}
                        max={10000 - (show?.seats ?? 0)}
                      />
                    </label>
                  )}
                {action !== "Add seats" && (
                  <section className="col-span-2 grid gap-3">
                    {numbered && (
                      <label>
                        Accessible rows
                        <input
                          name="accessRows"
                          type="number"
                          min="0"
                          max="834"
                          required
                          defaultValue={show?.accessRows ?? 0}
                        />
                        <small>
                          In each of the first rows, space 1 is wheelchair
                          accessible and seat 2 is for a companion.
                        </small>
                      </label>
                    )}
                    <label>
                      Spotify artist link (optional)
                      <input
                        type="url"
                        name="spotify"
                        defaultValue={show?.spotify}
                        placeholder="https://open.spotify.com/artist/…"
                      />
                    </label>
                    <label className="issueToggle">
                      <input
                        type="checkbox"
                        name="waitingRoom"
                        defaultChecked={show?.waitingRoom}
                      />
                      Randomized waiting room
                    </label>
                    <label>
                      Admissions per 30-second draw
                      <input
                        required
                        type="number"
                        min="1"
                        max="500"
                        name="batchSize"
                        defaultValue={show?.batchSize ?? 10}
                      />
                    </label>
                    <small>
                      Manage fan priority in Sales &amp; access after saving.
                      Disabling the room clears its queue and invites.
                    </small>
                    <b>Standing zones</b>
                    <small>
                      List areas from the stage outwards. Each pass gives access
                      anywhere in its zone.
                    </small>
                    {zones.map(({ key, zone }, i) => {
                      const locked = !!zone && zone.available < zone.capacity;
                      const removable =
                        !zones
                          .slice(i)
                          .some(
                            ({ zone: z }) => z && z.available < z.capacity,
                          ) &&
                        (numbered || zones.length > 1);
                      return (
                        <fieldset key={key} className="zoneEdit">
                          <div className="flex items-center justify-between col-span-2">
                            <b>Zone {i + 1}</b>
                            {removable && (
                              <button
                                className="link"
                                type="button"
                                onClick={() =>
                                  setZones(zones.filter((z) => z.key !== key))
                                }
                              >
                                Remove
                              </button>
                            )}
                          </div>
                          <label className="col-span-2">
                            Zone name
                            <input
                              required
                              maxLength={48}
                              name={key + "name"}
                              readOnly={locked}
                              defaultValue={zone?.name}
                              placeholder={
                                i === 0 ? "Fan pit" : "General floor"
                              }
                            />
                          </label>
                          <label>
                            Passes
                            <input
                              required
                              name={key + "capacity"}
                              type="number"
                              min={locked ? zone.capacity : 1}
                              max={10000}
                              defaultValue={zone?.capacity}
                            />
                          </label>
                          <label>
                            Pass price (₹)
                            <input
                              required
                              name={key + "price"}
                              type="number"
                              min="0"
                              max="99999999"
                              step=".01"
                              readOnly={locked}
                              defaultValue={zone?.price}
                            />
                          </label>
                          {locked && (
                            <small className="col-span-2">
                              Tickets are booked or held. You can increase
                              capacity.
                            </small>
                          )}
                        </fieldset>
                      );
                    })}
                    {zones.length < 8 && (
                      <button
                        className="chip"
                        type="button"
                        onClick={() =>
                          setZones([...zones, { key: crypto.randomUUID() }])
                        }
                      >
                        <Plus />
                        Add standing zone
                      </button>
                    )}
                  </section>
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
