import { Download, Users } from "lucide-react";
import RestaurantReport from "@/components/RestaurantReport";

/** Reports: the monthly report and the guest list. */
export default function ReportsSection({ restaurant, contacts }) {
  const exportCsv = () => {
    const header = "email,name,visits,first_seen,last_seen\n";
    const rows = contacts
      .map((c) => {
        // Quote every field so commas in names can't shift columns.
        const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
        return [
          q(c.email),
          q(c.name),
          q(c.visits ?? 1),
          q(c.first_seen ? new Date(c.first_seen).toISOString() : ""),
          q(c.last_seen ? new Date(c.last_seen).toISOString() : ""),
        ].join(",");
      })
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${restaurant.slug}-guests-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (<>
        <RestaurantReport />
        {/* Guest list. BillTap 2.0: one card, the export beside the
            title, the columns the list already has (name and first seen
            were in the CSV but not on screen), dates in mono. */}
        <section className="mt-10 rounded-2xl overflow-hidden bg-card-fill border border-card-edge shadow-surface">
          <div className="flex items-center justify-between gap-3 px-5 py-4">
            <h2 className="font-display text-lg font-bold flex items-center gap-2">
              <Users className="w-4 h-4 text-ink-2" aria-hidden="true" /> Your guest list
            </h2>
            <button onClick={exportCsv} disabled={!contacts.length}
              className="h-11 text-sm font-semibold px-4 rounded-xl flex items-center gap-2 disabled:opacity-40 bg-card-fill border border-card-edge text-ink hover:bg-secondary">
              <Download className="w-3.5 h-3.5" aria-hidden="true" /> Export CSV
            </button>
          </div>
          {contacts.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-ink-2">
              Emails collect themselves as guests split checks.
            </p>
          ) : (
            <div className="border-t border-card-edge">
              <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Your guest list (scrolls sideways)">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-secondary text-xs font-bold uppercase tracking-[0.06em] text-ink-2">
                      <th className="text-left px-5 py-3">Email</th>
                      <th className="text-left px-4 py-3">Name</th>
                      <th className="text-right px-4 py-3">Visits</th>
                      <th className="text-left px-4 py-3">First seen</th>
                      <th className="text-left px-4 py-3">Last seen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {contacts.slice(0, 50).map((c) => (
                      <tr className="border-t border-card-edge" key={c.id}>
                        <td className="px-5 py-3 text-ink">{c.email}</td>
                        <td className="px-4 py-3 text-ink-2">{c.name || "—"}</td>
                        <td className="px-4 py-3 text-right mono tabular-nums">{c.visits ?? 1}</td>
                        <td className="px-4 py-3 mono text-xs text-ink-2 whitespace-nowrap">
                          {c.first_seen ? new Date(c.first_seen).toLocaleDateString() : "—"}
                        </td>
                        <td className="px-4 py-3 mono text-xs text-ink-2 whitespace-nowrap">
                          {c.last_seen ? new Date(c.last_seen).toLocaleDateString() : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {contacts.length > 50 && (
                <p className="px-5 py-3 text-sm text-ink-2 bg-secondary border-t border-card-edge">
                  Showing 50 of {contacts.length}. Export for the full list.
                </p>
              )}
            </div>
          )}
        </section>

  </>);
}
