import { useEffect, useState } from "react";
import { TrendingUp, TrendingDown, Minus, Clock, Repeat } from "lucide-react";
import { invoke } from "@/api/functions";

/**
 * "Last 30 days": what changed, not just what happened (plan step 4.2).
 *
 * Its own request, getRestaurantReport, computed on the server from a 60-day
 * window (shared/restaurant-report.js), so it carries counts and never a
 * guest's row. Loads independently of the rest of the dashboard and renders
 * nothing if it fails: a missing report must not take the guest list with it.
 */

const pct = (r) => (r === null || r === undefined ? "—" : `${Math.round(r * 100)}%`);
const PERIOD_LABEL = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", "late night": "Late night" };

/** An arrow and a word for a change, coloured by whether it is good news. */
function Change({ value, unit = "", betterWhen = "up", digits = 0 }) {
  if (value === null || value === undefined) return null;
  if (Math.abs(value) < (digits ? 0.05 : 0.5)) {
    return <span className="inline-flex items-center gap-1 text-xs" style={{ color: "var(--text-tertiary)" }}><Minus className="w-3 h-3" aria-hidden="true" />no change</span>;
  }
  const up = value > 0;
  const good = betterWhen === "up" ? up : !up;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold" style={{ color: good ? "var(--money-owed)" : "var(--error-text)" }}>
      <Icon className="w-3 h-3" aria-hidden="true" />
      {up ? "+" : "−"}{Math.abs(value).toFixed(digits)}{unit} vs previous 30 days
    </span>
  );
}

function Card({ title, children }) {
  return (
    <div className="p-5 rounded-2xl" style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}>
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <div className="mt-3">{children}</div>
    </div>
  );
}

export default function RestaurantReport() {
  const [report, setReport] = useState(null);
  const [state, setState] = useState("loading"); // loading | ready | none

  useEffect(() => {
    let alive = true;
    let timeZone;
    try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { /* server default */ }
    invoke("getRestaurantReport", { time_zone: timeZone })
      .then((res) => {
        if (!alive) return;
        const r = res?.data?.report || null;
        setReport(r);
        setState(r ? "ready" : "none");
      })
      .catch(() => { if (alive) setState("none"); });
    return () => { alive = false; };
  }, []);

  if (state !== "ready" || !report) return null;
  const { volume, complaints, shifts, response, outcomes, worstSlot, hasPrevious } = report;
  if (!volume.ratings && !volume.previousRatings) return null;
  const maxShiftRate = Math.max(0.01, ...shifts.map((s) => s.lowRate || 0));

  return (
    <section className="mt-12" data-testid="restaurant-report">
      <h2 className="text-lg font-bold">Last 30 days</h2>
      <p className="mt-1 text-sm" style={{ color: "var(--text-tertiary)" }}>
        {hasPrevious ? "Compared with the 30 days before." : "Comparisons appear once there is a previous month to compare with."}
      </p>

      <div className="mt-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Card title="Ratings">
          <div className="text-3xl font-black text-foreground">{volume.ratings}</div>
          <div className="text-xs mt-1" style={{ color: "var(--text-secondary)" }}>
            Average {volume.average === null ? "—" : volume.average.toFixed(1)}★ · {pct(volume.lowRate)} low
          </div>
          <div className="mt-1"><Change value={volume.averageChange} unit="★" digits={1} /></div>
        </Card>

        <Card title="Time to pick up an alert">
          <div className="text-3xl font-black" style={{ color: "var(--notice-text)" }}>
            {response.pickupMinutes === null ? "—" : `${response.pickupMinutes} min`}
          </div>
          <div className="text-xs mt-1" style={{ color: "var(--text-secondary)" }}>
            Median · {pct(response.within10Rate)} within 10 minutes
          </div>
          <div className="mt-1"><Change value={response.pickupChange} unit=" min" betterWhen="down" /></div>
          {response.untouched > 0 && (
            <div className="mt-2 text-xs" style={{ color: "var(--error-text)" }}>
              {response.untouched} low {response.untouched === 1 ? "rating was" : "ratings were"} never picked up
            </div>
          )}
        </Card>

        <Card title="Recovery">
          <div className="text-3xl font-black" style={{ color: "var(--money-owed)" }}>{pct(outcomes.recoveryRate)}</div>
          <div className="text-xs mt-1" style={{ color: "var(--text-secondary)" }}>
            {outcomes.recovered} of {outcomes.resolved} with an outcome recovered
          </div>
          {outcomes.recoveryRate !== null && outcomes.previousRecoveryRate !== null && (
            <div className="mt-1">
              <Change value={Math.round((outcomes.recoveryRate - outcomes.previousRecoveryRate) * 100)} unit=" pts" />
            </div>
          )}
        </Card>

        <Card title="Low ratings by shift">
          {shifts.length === 0 ? (
            <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>No ratings yet.</p>
          ) : (
            <ul className="space-y-2">
              {shifts.map((s) => (
                <li key={s.period} className="text-xs">
                  <div className="flex justify-between" style={{ color: "var(--text-secondary)" }}>
                    <span>{PERIOD_LABEL[s.period]}</span>
                    <span>{s.low} of {s.ratings} · {pct(s.lowRate)}</span>
                  </div>
                  <div className="h-1.5 mt-1 rounded-full" style={{ background: "hsl(var(--secondary))" }}>
                    <div className="h-1.5 rounded-full" style={{ width: `${Math.round(((s.lowRate || 0) / maxShiftRate) * 100)}%`, background: "hsl(var(--destructive))" }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
          {worstSlot && (
            <p className="mt-2 text-xs" style={{ color: "var(--error-text)" }}>Worst: {worstSlot.label} ({worstSlot.count})</p>
          )}
        </Card>
      </div>

      {complaints.length > 0 && (
        <div className="mt-3 p-5 rounded-2xl" style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}>
          <h3 className="text-sm font-semibold text-foreground">What guests complained about</h3>
          <ul className="mt-3 divide-y" style={{ borderColor: "var(--card-edge)" }}>
            {complaints.map((c) => (
              <li key={c.id} className="py-2 flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-2 text-foreground">
                  {c.label}
                  {c.recurring && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold" style={{ background: "hsl(var(--destructive) / .15)", color: "var(--error-text)" }}>
                      <Repeat className="w-3 h-3" aria-hidden="true" /> Recurring
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-3 shrink-0">
                  <span className="font-bold text-foreground tabular-nums">{c.count}</span>
                  {hasPrevious && <Change value={c.change} betterWhen="down" />}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs flex items-center gap-1" style={{ color: "var(--text-tertiary)" }}>
            <Clock className="w-3 h-3" aria-hidden="true" /> Recurring: raised at least twice this month and also last month.
          </p>
        </div>
      )}
    </section>
  );
}
