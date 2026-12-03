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
        {/* Guest list */}
        <section className="mt-12">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold flex items-center gap-2">
              <Users className="w-4 h-4" style={{ color: "hsl(var(--info-muted-foreground))" }} /> Your guest list
            </h2>
            <button onClick={exportCsv} disabled={!contacts.length}
              className="text-sm font-semibold px-4 py-2 rounded-full flex items-center gap-2 disabled:opacity-40"
              style={{ background: "hsl(var(--secondary))" }}>
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
          </div>
          {contacts.length === 0 ? (
            <p className="mt-3 text-sm" style={{ color: "var(--text-tertiary)" }}>
              Emails collect themselves as guests split checks.
            </p>
          ) : (
            <div className="mt-4 rounded-xl overflow-hidden" style={{ border: "1px solid var(--card-edge)" }}>
              <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Your guest list (scrolls sideways)">
                <table className="w-full text-sm">
                  <thead>
                    <tr style={{ background: "var(--card-fill)" }}>
                      <th className="text-left px-4 py-3 font-semibold">Email</th>
                      <th className="text-left px-4 py-3 font-semibold">Visits</th>
                      <th className="text-left px-4 py-3 font-semibold">Last seen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {contacts.slice(0, 50).map((c) => (
                      <tr key={c.id} style={{ borderTop: "1px solid var(--card-edge)" }}>
                        <td className="px-4 py-3">{c.email}</td>
                        <td className="px-4 py-3">{c.visits ?? 1}</td>
                        <td className="px-4 py-3" style={{ color: "var(--text-secondary)" }}>
                          {c.last_seen ? new Date(c.last_seen).toLocaleDateString() : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {contacts.length > 50 && (
                <p className="px-4 py-3 text-xs" style={{ color: "var(--text-tertiary)" }}>
                  Showing 50 of {contacts.length}. Export for the full list.
                </p>
              )}
            </div>
          )}
        </section>

  </>);
}
