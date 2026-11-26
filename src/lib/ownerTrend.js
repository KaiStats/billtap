/**
 * The Overview's "How guests feel": the weekly average rating, and the
 * sentence that says what it shows. Plain functions so they are tested without
 * a browser (src/ownerTrend.test.mjs); the chart is src/components/owner/TrendChart.jsx.
 */

/** A rating's time in ms, whichever field the row carries. */
export function whenMs(r) {
  const t = new Date(r?.created_at || r?.created_date || 0).getTime();
  return Number.isFinite(t) ? t : 0;
}

/**
 * The average rating for each of the last `weeks` weeks (Monday to Sunday, the
 * owner's own clock), oldest first. A week with no ratings is null, not zero:
 * a quiet week is not a bad one.
 */
export function weeklyAverage(ratings, weeks, now = new Date()) {
  const monday = new Date(now);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const points = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const from = new Date(monday);
    from.setDate(from.getDate() - 7 * i);
    const to = new Date(from);
    to.setDate(to.getDate() + 7);
    const rows = (ratings || []).filter((r) => { const t = whenMs(r); return t >= from.getTime() && t < to.getTime(); });
    points.push({
      label: from.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
      value: rows.length ? rows.reduce((sum, r) => sum + (r.stars || 0), 0) / rows.length : null,
      count: rows.length,
    });
  }
  return points;
}

/** The chart's finding, in words: this week against the last week with ratings. */
export function trendSummary(points) {
  const withData = points.filter((p) => p.value !== null);
  if (withData.length === 0) return "No ratings in the last eight weeks yet.";
  const last = withData[withData.length - 1];
  const thisWeek = points[points.length - 1];
  const lead = thisWeek.value === null
    ? `No ratings yet this week. The last week with ratings averaged ${last.value.toFixed(1)} stars.`
    : `This week averages ${thisWeek.value.toFixed(1)} stars from ${thisWeek.count} rating${thisWeek.count === 1 ? "" : "s"}.`;
  if (withData.length < 2) return `${lead} A trend shows once there are two weeks of ratings.`;
  const prev = withData[withData.length - 2];
  const diff = Math.round((last.value - prev.value) * 10) / 10;
  const move = diff === 0 ? "level with" : diff > 0 ? `up ${diff.toFixed(1)} on` : `down ${Math.abs(diff).toFixed(1)} on`;
  return `${lead} That is ${move} the week of ${prev.label}.`;
}
