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
    return <span className="inline-flex items-center gap-1 text-xs" style={{ color: "rgba(255,255,255,.45)" }}><Minus className="w-3 h-3" aria-hidden="true" />no change</span>;
  }
  const up = value > 0;
  const good = betterWhen === "up" ? up : !up;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold" style={{ color: good ? "#00c896" : "#ff8080" }}>
      <Icon className="w-3 h-3" aria-hidden="true" />
      {up ? "+" : "−"}{Math.abs(value).toFixed(digits)}{unit} vs previous 30 days
    </span>
  );
}

function Card({ title, children }) {
  return (
    <div className="p-5 rounded-2xl" style={{ background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.08)" }}>
      <h3 className="text-sm font-semibold text-white">{title}</h3>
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
      <p className="mt-1 text-sm" style={{ color: "rgba(255,255,255,.45)" }}>
        {hasPrevious ? "Compared with the 30 days before." : "Comparisons appear once there is a previous month to compare with."}
      </p>

      <div className="mt-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Card title="Ratings">
          <div className="text-3xl font-black text-white">{volume.ratings}</div>
          <div className="text-xs mt-1" style={{ color: "rgba(255,255,255,.55)" }}>
            Average {volume.average === null ? "—" : volume.average.toFixed(1)}★ · {pct(volume.lowRate)} low
          </div>
          <div className="mt-1"><Change value={volume.averageChange} unit="★" digits={1} /></div>
        </Card>

        <Card title="Time to pick up an alert">
          <div className="text-3xl font-black" style={{ color: "#f5c542" }}>
            {response.pickupMinutes === null ? "—" : `${response.pickupMinutes} min`}
          </div>
          <div className="text-xs mt-1" style={{ color: "rgba(255,255,255,.55)" }}>
            Median · {pct(response.within10Rate)} within 10 minutes
          </div>
          <div className="mt-1"><Change value={response.pickupChange} unit=" min" betterWhen="down" /></div>
          {response.untouched > 0 && (
            <div className="mt-2 text-xs" style={{ color: "#ff8080" }}>
              {response.untouched} low {response.untouched === 1 ? "rating was" : "ratings were"} never picked up
            </div>
          )}
        </Card>

        <Card title="Recovery">
          <div className="text-3xl font-black" style={{ color: "#00c896" }}>{pct(outcomes.recoveryRate)}</div>
          <div className="text-xs mt-1" style={{ color: "rgba(255,255,255,.55)" }}>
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
            <p className="text-xs" style={{ color: "rgba(255,255,255,.45)" }}>No ratings yet.</p>
          ) : (
            <ul className="space-y-2">
              {shifts.map((s) => (
                <li key={s.period} className="text-xs">
                  <div className="flex justify-between" style={{ color: "rgba(255,255,255,.75)" }}>
                    <span>{PERIOD_LABEL[s.period]}</span>
                    <span>{s.low} of {s.ratings} · {pct(s.lowRate)}</span>
                  </div>
                  <div className="h-1.5 mt-1 rounded-full" style={{ background: "rgba(255,255,255,.08)" }}>
                    <div className="h-1.5 rounded-full" style={{ width: `${Math.round(((s.lowRate || 0) / maxShiftRate) * 100)}%`, background: "#ff8080" }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
          {worstSlot && (
            <p className="mt-2 text-xs" style={{ color: "#ff8080" }}>Worst: {worstSlot.label} ({worstSlot.count})</p>
          )}
        </Card>
      </div>

      {complaints.length > 0 && (
        <div className="mt-3 p-5 rounded-2xl" style={{ background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.08)" }}>
          <h3 className="text-sm font-semibold text-white">What guests complained about</h3>
          <ul className="mt-3 divide-y" style={{ borderColor: "rgba(255,255,255,.06)" }}>
            {complaints.map((c) => (
              <li key={c.id} className="py-2 flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-2 text-white">
                  {c.label}
                  {c.recurring && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold" style={{ background: "rgba(255,128,128,.15)", color: "#ff8080" }}>
                      <Repeat className="w-3 h-3" aria-hidden="true" /> Recurring
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-3 shrink-0">
                  <span className="font-bold text-white tabular-nums">{c.count}</span>
                  {hasPrevious && <Change value={c.change} betterWhen="down" />}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs flex items-center gap-1" style={{ color: "rgba(255,255,255,.4)" }}>
            <Clock className="w-3 h-3" aria-hidden="true" /> Recurring: raised at least twice this month and also last month.
          </p>
        </div>
      )}
    </section>
  );
}
