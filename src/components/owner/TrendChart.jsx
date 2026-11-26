import React from "react";

/**
 * One measure over time, as a line, in the theme's colours.
 *
 * Built for the Overview's "How are guests feeling?" — the weekly average
 * rating — and kept general (label, value, count per point) so the next trend
 * does not need a second chart.
 *
 * Three rules from the spec's accessibility list:
 * - the chart says its finding in words (`summary`), above the picture;
 * - its numbers are one tap away as a table (<details>), so a screen reader or
 *   a person who wants the figure is never left reading a line;
 * - fewer than two points draws no line at all, only the sentence, because one
 *   dot is not a trend and a flat line through it would claim one.
 *
 * The line is the dark gold (--notice-text, 3:1+ on white as a graphic must
 * be); the dots are brand gold, with the dark gold edge.
 *
 * @param {{ points: { label: string, value: number|null, count: number }[],
 *   min?: number, max?: number, format?: (v: number) => string,
 *   summary: string, title: string, unit?: string }} props
 */
export default function TrendChart({ points, min = 0, max = 5, format = (v) => v.toFixed(1), summary, title, unit = "" }) {
  const shown = points.filter((p) => p.value !== null && p.value !== undefined);
  const W = 640, H = 200, padL = 36, padR = 16, padT = 16, padB = 32;
  const x = (i) => padL + (points.length === 1 ? (W - padL - padR) / 2 : (i * (W - padL - padR)) / (points.length - 1));
  const y = (v) => padT + (1 - (v - min) / (max - min || 1)) * (H - padT - padB);
  const ticks = [min, (min + max) / 2, max];

  let path = "";
  points.forEach((p, i) => {
    if (p.value === null || p.value === undefined) return;
    path += `${path ? "L" : "M"}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`;
  });

  return (
    <figure className="m-0">
      <figcaption className="text-sm" style={{ color: "var(--text-secondary)" }}>{summary}</figcaption>
      {shown.length >= 2 && (
        <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 w-full h-auto" role="img" aria-label={`${title}. ${summary}`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke="var(--card-edge)" strokeWidth="1" />
              <text x={padL - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--text-tertiary)">{format(t)}</text>
            </g>
          ))}
          {points.map((p, i) => (
            <text key={p.label} x={x(i)} y={H - 10} textAnchor="middle" fontSize="11" fill="var(--text-tertiary)">{p.label}</text>
          ))}
          <path d={path} fill="none" stroke="var(--notice-text)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
          {points.map((p, i) => (p.value === null || p.value === undefined ? null : (
            <circle key={p.label} cx={x(i)} cy={y(p.value)} r="5" fill="#f0b429" stroke="var(--notice-text)" strokeWidth="1.5" />
          )))}
        </svg>
      )}
      {shown.length > 0 && (
        <details className="mt-2">
          <summary className="text-xs font-semibold cursor-pointer" style={{ color: "var(--link-color)" }}>Show as a table</summary>
          <table className="mt-2 w-full text-sm">
            <thead>
              <tr style={{ color: "var(--text-tertiary)" }}>
                <th className="text-left font-semibold py-1">Week of</th>
                <th className="text-right font-semibold py-1">{title}{unit ? ` (${unit})` : ""}</th>
                <th className="text-right font-semibold py-1">Ratings</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.label} style={{ borderTop: "1px solid var(--card-edge)" }}>
                  <td className="py-1">{p.label}</td>
                  <td className="py-1 text-right tabular-nums">{p.value === null || p.value === undefined ? "—" : format(p.value)}</td>
                  <td className="py-1 text-right tabular-nums">{p.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </figure>
  );
}
