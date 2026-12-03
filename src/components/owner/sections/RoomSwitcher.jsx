import { useEffect, useState } from "react";
import { invoke } from "@/api/functions";
import { setRoom } from "@/lib/room";

/**
 * For an owner with more than one room: pick which one this dashboard shows.
 * Hidden for everyone with a single restaurant, which is almost everyone.
 */
export default function RoomSwitcher({ currentId }) {
  const [rooms, setRooms] = useState([]);
  useEffect(() => {
    let live = true;
    invoke("listMyRooms", {})
      .then((res) => { if (live) setRooms(res?.data?.rooms || []); })
      .catch(() => { /* the switcher is a convenience; the dashboard still works */ });
    return () => { live = false; };
  }, []);
  if (rooms.length < 2) return null;
  const choose = (id) => {
    if (id === currentId) return;
    // Stored even for a main restaurant: an owner can have more than one.
    setRoom(id);
    window.location.reload();
  };
  return (
    <label className="mt-2 inline-flex items-center gap-2 text-sm" style={{ color: "var(--text-secondary)" }}>
      Room
      <select value={currentId} onChange={(e) => choose(e.target.value)}
        aria-label="Which room to show"
        className="rounded-lg px-3 py-1.5 text-sm font-semibold"
        style={{ background: "var(--card-fill)", color: "var(--text-primary)", border: "1px solid hsl(var(--input))" }}>
        {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}{r.main ? " (main)" : ""}</option>)}
      </select>
    </label>
  );
}
