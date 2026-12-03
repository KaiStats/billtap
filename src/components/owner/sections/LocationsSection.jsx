import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { invoke } from "@/api/functions";
import { setRoom } from "@/lib/room";

/**
 * Every room's last 30 days side by side, and self-serve "Add a room".
 * Adding a room on a paid plan puts the $99/month room line on the
 * subscription (worker/lib/rooms.js); during the trial it is free until
 * checkout, which bills the rooms from the first invoice.
 */
function RoomsPanel() {
  const [summary, setSummary] = useState(null);
  const [summaryFailed, setSummaryFailed] = useState(false);
  const [name, setName] = useState("");
  const [status, setStatus] = useState(null); // null | "adding" | { error } | { added }
  const load = useCallback(() => {
    setSummaryFailed(false);
    invoke("getRoomsSummary", {})
      .then((res) => setSummary(res?.data || null))
      // Adding a room waits on this: it says whether a room is charged now,
      // and guessing "free" would skip the charge warning for a paying owner.
      .catch(() => setSummaryFailed(true));
  }, []);
  useEffect(() => { load(); }, [load]);

  const add = async (e) => {
    e.preventDefault();
    if (!name.trim() || !summary) return;
    if (paying && !window.confirm(`Add "${name.trim()}"? $99/month is added to your subscription, prorated for this month.`)) return;
    setStatus("adding");
    try {
      const res = await invoke("addRoom", { name: name.trim() });
      setStatus({ added: res?.data?.room?.name || name.trim(), id: res?.data?.room?.id });
      setName("");
      load();
    } catch (err) {
      setStatus({ error: err?.message || "Could not add the room." });
    }
  };

  const rooms = summary?.rooms || [];
  // From the server, so the warning matches what addRoom will charge.
  const paying = Boolean(summary?.paying);
  const line = (x) => `${x.ratings} rating${x.ratings === 1 ? "" : "s"}${x.average != null ? ` · ${x.average}★` : ""} · ${x.low} low · ${x.google} to Google`;
  return (
    <section className="mt-12">
      <h2 className="text-lg font-bold">Rooms and locations</h2>
      {rooms.length > 1 && (
        <div className="mt-4 rounded-xl overflow-hidden" style={{ border: "1px solid var(--card-edge)" }}>
          <table className="w-full text-sm">
            <caption className="sr-only">Last 30 days, every room</caption>
            <thead>
              <tr style={{ background: "var(--card-fill)" }}>
                <th className="text-left px-4 py-3 font-semibold">Room</th>
                <th className="text-left px-4 py-3 font-semibold">Last 30 days</th>
              </tr>
            </thead>
            <tbody>
              {rooms.map((x) => (
                <tr key={x.id} style={{ borderTop: "1px solid var(--card-edge)" }}>
                  <td className="px-4 py-3">{x.name}{x.main ? " (main)" : ""}</td>
                  <td className="px-4 py-3" style={{ color: "var(--text-secondary)" }}>{line(x)}</td>
                </tr>
              ))}
              {summary?.totals && (
                <tr style={{ borderTop: "1px solid hsl(var(--input))" }}>
                  <td className="px-4 py-3 font-semibold">All rooms</td>
                  <td className="px-4 py-3 font-semibold">{line(summary.totals)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      <form onSubmit={add} className="mt-4 flex flex-wrap gap-2 items-end">
        <label className="flex flex-col gap-1 text-sm" style={{ color: "var(--text-secondary)" }}>
          Add a room or location
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60}
            placeholder="Patio, Bar, Downtown…"
            className="rounded-lg px-3 py-2 text-sm"
            style={{ background: "var(--card-fill)", color: "var(--text-primary)", border: "1px solid hsl(var(--input))" }} />
        </label>
        <button type="submit" disabled={status === "adding" || !name.trim() || !summary}
          className="px-5 py-2 rounded-xl font-bold flex items-center gap-2 disabled:opacity-60"
          style={{ border: "1px solid hsl(var(--input))", color: "var(--text-primary)" }}>
          {status === "adding" && <Loader2 className="w-4 h-4 animate-spin" />}
          Add room
        </button>
      </form>
      {summaryFailed && (
        <p className="mt-2 text-sm" role="alert" style={{ color: "var(--error-text)" }}>
          Couldn&apos;t load your rooms.{" "}
          <button type="button" className="underline font-semibold" onClick={load}>Try again</button>
        </p>
      )}
      <p className="mt-2 text-xs" style={{ color: "var(--text-tertiary)" }}>
        Each room gets its own QR codes, alerts and ratings. $99/month per room{!summary ? "." : paying ? ", added to your subscription." : ", free during your trial and billed when you subscribe."}
      </p>
      {status?.added && (
        <p className="mt-2 text-sm" role="status" style={{ color: "var(--money-owed)" }}>
          Added {status.added}.{" "}
          {status.id && (
            <button type="button" className="underline font-semibold"
              onClick={() => { setRoom(status.id); window.location.reload(); }}>
              Open it to print its QR codes
            </button>
          )}
        </p>
      )}
      {status?.error && (
        <p className="mt-2 text-sm" role="alert" style={{ color: "var(--error-text)" }}>{status.error}</p>
      )}
    </section>
  );
}

/** Team & Locations. */
export default function LocationsSection() {
  return (<>
        <RoomsPanel />
        <p className="mt-6 text-sm" style={{ color: "var(--text-tertiary)" }}>
          Staff accounts — letting a manager in without your login — are coming later.
        </p>
  </>);
}
