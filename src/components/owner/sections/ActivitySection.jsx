import EmptyState from "@/components/owner/EmptyState";
import ActivityList from "./ActivityList";

/** Live Activity: every rating, newest first. */
export default function ActivitySection({ latest, tickets, threshold }) {
  return (
        <section className="mt-8">
          <h2 className="text-lg font-bold">Live Activity</h2>
          <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>Every rating, newest first. Refresh to see new ones.</p>
          {latest.length === 0 ? (
            <EmptyState className="mt-3">No ratings yet. They appear here as guests rate you.</EmptyState>
          ) : (
            <ActivityList ratings={latest.slice(0, 100)} tickets={tickets} threshold={threshold} />
          )}
        </section>
  );
}
