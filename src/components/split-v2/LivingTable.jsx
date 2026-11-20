import { useMemo, useState } from "react";
import { computeShares } from "../../../shared/group-ledger.js";

/*
 * The Living Table: a playable demo of splitting one check by the dish.
 *
 * Sample data only. Nothing here talks to the API; it exists so a visitor can
 * feel the split before they scan a real receipt. The seats sit around a round
 * table, a gold ring fills as the check gets claimed, and "Evenly" divides the
 * whole check instead.
 *
 * The math mirrors the real ledger's rule (shared/group-ledger.js): tax and tip
 * follow what each person had, so the share is items × (1 + tax rate + tip rate).
 */

const TAX = 0.08375;
const TIP = 0.2;
const MULT = 1 + TAX + TIP;
const CIRC = 2 * Math.PI * 88;

const PEOPLE = {
  Y: { name: "You", bg: "#f0b429", fg: "#14181f", tint: "#FFF3D1", ring: "#B07F00", ang: 90 },
  K: { name: "Kim", bg: "#E4DBFF", fg: "#5B36C4", tint: "#F2EEFF", ring: "#5B36C4", ang: 18 },
  D: { name: "Dev", bg: "#C8F0DF", fg: "#0E7A52", tint: "#E6F8F0", ring: "#0E7A52", ang: 324 },
  M: { name: "Maya", bg: "#CFE2FF", fg: "#1D4FA8", tint: "#EAF2FF", ring: "#1D4FA8", ang: 216 },
  A: { name: "Ari", bg: "#FFD6CF", fg: "#9A2A1A", tint: "#FFEDEA", ring: "#9A2A1A", ang: 162 },
};
const ORDER = ["Y", "A", "M", "D", "K"];

const MENU = [
  { id: "tacos", name: "Carne asada tacos", price: 16 },
  { id: "elote", name: "Elote", price: 7.5 },
  { id: "marg", name: "Mezcal margarita", price: 14 },
  { id: "guac", name: "Guacamole & chips", price: 12 },
  { id: "tost", name: "Shrimp tostada", price: 15.5 },
  { id: "horch", name: "Horchata", price: 5 },
  { id: "birria", name: "Birria quesadilla", price: 13 },
  { id: "flan", name: "Flan", price: 8 },
  { id: "churros", name: "Churros", price: 9 },
  { id: "mich", name: "Michelada", price: 11 },
];

const START = {
  tacos: ["M"], elote: ["M", "D"], marg: ["Y"], guac: ["Y", "A", "M", "D", "K"],
  tost: ["A"], horch: ["D"], birria: ["K"], flan: [], churros: [], mich: ["Y"],
};

const OUTFIT = { fontFamily: "Outfit, 'Inter Tight', system-ui, sans-serif" };
const money = (n) => `$${n.toFixed(2)}`;

/** @param {{ p: string, size: number, fs: number }} props */
function Avatar({ p, size, fs }) {
  const c = PEOPLE[p];
  return (
    <span
      aria-hidden="true"
      className="inline-flex items-center justify-center rounded-full font-bold shrink-0"
      style={{ ...OUTFIT, width: size, height: size, fontSize: fs, background: c.bg, color: c.fg }}
    >
      {p}
    </span>
  );
}

export default function LivingTable() {
  const [sel, setSel] = useState("Y");
  const [even, setEven] = useState(false);
  const [assign, setAssign] = useState(START);
  const [sheet, setSheet] = useState(false);
  const [shared, setShared] = useState(false);

  const m = useMemo(() => {
    // Cents throughout, through the same split the real ledger uses, so the
    // shares always add up to the check to the penny.
    const cents = (d) => Math.round(d * 100);
    const subC = MENU.reduce((s, it) => s + cents(it.price), 0);
    const grandC = Math.round(subC * MULT);
    const claimed = MENU.filter((it) => (assign[it.id] || []).length > 0);
    const leftC = subC - claimed.reduce((s, it) => s + cents(it.price), 0);
    const leftCount = MENU.length - claimed.length;
    /** @type {Record<string, number>} */
    let owed = {};
    const owedOf = (r) => ("owed" in r ? r.owed : {});
    if (even) {
      owed = owedOf(computeShares(grandC, { mode: "equal", members: ORDER }, ORDER));
    } else if (claimed.length) {
      const claimedC = subC - leftC;
      const items = claimed.map((it) => ({ name: it.name, cents: cents(it.price), members: assign[it.id] }));
      owed = owedOf(computeShares(Math.round(claimedC * MULT), { mode: "itemized", items }, ORDER));
    }
    const total = (p) => (owed[p] || 0) / 100;
    return { sub: subC / 100, left: leftC / 100, leftCount, grand: grandC / 100, each: grandC / ORDER.length / 100, total };
  }, [assign, even]);

  const toggle = (id) => {
    if (even) return;
    setAssign((a) => {
      const list = [...(a[id] || [])];
      const i = list.indexOf(sel);
      if (i === -1) list.push(sel); else list.splice(i, 1);
      return { ...a, [id]: list };
    });
    setShared(false);
  };

  const sc = PEOPLE[sel];
  const frac = even ? 1 : (m.sub - m.left) / m.sub;
  const seg = (on) =>
    `min-h-[40px] px-3 rounded-[11px] text-sm font-semibold transition-colors ${on ? "bg-[#14181f] text-[#FFFBF2]" : "bg-transparent text-[#4A5060]"}`;

  return (
    <div
      className="relative flex flex-col overflow-hidden text-[#14181f]"
      style={{ width: 390, maxWidth: "100%", height: 844, boxSizing: "border-box", background: "#F6F3EC", borderRadius: 44, border: "10px solid #14181f", fontFamily: "'Work Sans', Inter, system-ui, sans-serif" }}
    >
      <div className="flex items-center justify-between gap-3 px-[18px] pt-6 pb-0.5 shrink-0">
        <div className="flex flex-col gap-0.5 min-w-0">
          <span className="font-bold text-2xl tracking-[-0.02em] leading-tight" style={OUTFIT}>Friday tacos</span>
          <span className="text-[13px] font-medium text-[#5B6170]">Sample check · 5 people</span>
        </div>
        <div role="group" aria-label="Split mode" className="flex gap-1 bg-[#EAE4D6] rounded-[14px] p-1 shrink-0">
          <button type="button" aria-pressed={!even} onClick={() => setEven(false)} className={seg(!even)}>By item</button>
          <button type="button" aria-pressed={even} onClick={() => setEven(true)} className={seg(even)}>Evenly</button>
        </div>
      </div>

      <div className="relative shrink-0" style={{ height: 362 }}>
        <svg width="192" height="192" viewBox="0 0 192 192" aria-hidden="true" className="absolute" style={{ left: 89, top: 72 }}>
          <circle cx="96" cy="96" r="88" fill="none" stroke="#E6DFCF" strokeWidth="8" />
          <circle
            cx="96" cy="96" r="88" fill="none" stroke="#f0b429" strokeWidth="8" strokeLinecap="round"
            strokeDasharray={`${(frac * CIRC).toFixed(1)} ${CIRC.toFixed(1)}`}
            transform="rotate(-90 96 96)"
            className="motion-safe:transition-[stroke-dasharray] motion-safe:duration-[420ms]"
          />
        </svg>
        <div
          className="absolute flex flex-col items-center justify-center gap-0.5 text-center rounded-full bg-white"
          style={{ left: 103, top: 86, width: 164, height: 164, boxShadow: "inset 0 -6px 14px rgba(20,24,31,0.05), 0 1px 0 rgba(20,24,31,0.05), 0 18px 34px -16px rgba(20,24,31,0.30)" }}
          aria-live="polite"
        >
          {even ? (
            <>
              <span className="text-xs font-semibold text-[#5B6170]">Each pays</span>
              <span className="font-bold text-[32px] tracking-[-0.03em] leading-tight tabular-nums" style={OUTFIT}>{money(m.each)}</span>
              <span className="text-[13px] text-[#5B6170]">tax and 20% tip in</span>
            </>
          ) : m.leftCount > 0 ? (
            <>
              <span className="text-xs font-semibold text-[#5B6170]">Still unclaimed</span>
              <span className="font-bold text-[32px] tracking-[-0.03em] leading-tight tabular-nums" style={OUTFIT}>{money(m.left)}</span>
              <span className="text-[13px] text-[#5B6170]">{m.leftCount} {m.leftCount === 1 ? "dish" : "dishes"} of {money(m.sub)}</span>
            </>
          ) : (
            <>
              <svg width="40" height="40" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="#16A06A" /><path d="m6 10.2 2.6 2.6L14 7.4" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
              <span className="font-bold text-[22px] tracking-[-0.02em]" style={OUTFIT}>All claimed</span>
              <span className="text-[13px] text-[#5B6170]">Ready to send</span>
            </>
          )}
        </div>
        {ORDER.map((p) => {
          const c = PEOPLE[p];
          const a = (c.ang * Math.PI) / 180;
          const on = p === sel;
          return (
            <button
              key={p}
              type="button"
              onClick={() => setSel(p)}
              aria-pressed={on}
              aria-label={`${c.name}, ${money(m.total(p))}`}
              className="absolute flex flex-col items-center gap-[3px] bg-transparent border-0 p-0 rounded-2xl cursor-pointer"
              style={{ left: 185 + 139 * Math.cos(a) - 38, top: 168 + 124 * Math.sin(a) - 26, width: 76 }}
            >
              <span
                className="motion-safe:transition-transform motion-safe:duration-150 rounded-full"
                style={{ transform: on ? "scale(1.06)" : "none", boxShadow: on ? "0 0 0 3px #F6F3EC, 0 0 0 6px #14181f" : "0 1px 0 rgba(20,24,31,0.06), 0 8px 16px -8px rgba(20,24,31,0.35)" }}
              >
                <Avatar p={p} size={52} fs={20} />
              </span>
              <span className="text-xs font-semibold text-[#4A5060] leading-tight">{c.name}</span>
              <span className="text-[13px] font-bold leading-tight tabular-nums">{money(m.total(p))}</span>
            </button>
          );
        })}
      </div>

      <div className="mx-4 flex items-center gap-2.5 bg-white rounded-2xl px-3 py-2.5 shrink-0" style={{ boxShadow: "0 1px 0 rgba(20,24,31,0.05), 0 8px 18px -12px rgba(20,24,31,0.25)" }}>
        <Avatar p={sel} size={26} fs={11} />
        <span className="text-sm font-medium leading-snug">
          {even ? "Evenly: everyone pays the same share of the whole check." : sel === "Y" ? "Giving to you. Tap everything you had." : `Giving to ${sc.name}. Tap what they had.`}
        </span>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-3 pb-3.5 flex flex-wrap gap-2 content-start">
        {MENU.map((it) => {
          const who = assign[it.id] || [];
          const mine = who.includes(sel);
          let look = "bg-white border-2 border-[#ECE5D5] cursor-pointer";
          let style = {};
          if (even) look = "bg-white border-2 border-[#ECE5D5] opacity-60 cursor-default";
          else if (mine) { look = "border-2 cursor-pointer"; style = { background: sc.tint, borderColor: sc.ring, boxShadow: "0 8px 16px -10px rgba(20,24,31,0.30)" }; }
          else if (who.length === 0) look = "bg-white border-2 border-dashed border-[#C98E84] cursor-pointer";
          const names = who.map((p) => PEOPLE[p].name).join(", ");
          return (
            <button
              key={it.id}
              type="button"
              disabled={even}
              aria-pressed={mine}
              aria-label={`${it.name}, ${money(it.price)}${who.length ? `, with ${names}` : ", unclaimed"}`}
              onClick={() => toggle(it.id)}
              className={`text-left flex flex-col gap-1.5 px-3 py-2.5 rounded-2xl min-h-[56px] motion-safe:transition-colors active:scale-[0.97] ${look}`}
              style={style}
            >
              <span className="text-sm font-semibold leading-tight">{it.name}</span>
              <span className="flex items-center gap-1.5">
                <span className="text-[13px] font-semibold text-[#4A5060] tabular-nums">{money(it.price)}</span>
                <span className="flex gap-0.5">{who.map((p) => <Avatar key={p} p={p} size={18} fs={9} />)}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="bg-[#14181f] text-[#FFFBF2] px-[18px] pt-4 pb-5 flex items-center justify-between gap-3 rounded-t-[28px] shrink-0">
        <div className="flex flex-col gap-0.5 min-w-0">
          <span className="text-xs text-[#B9BFCC]">{sel === "Y" ? "Your share" : `${sc.name}'s share`}, tax and tip in</span>
          <span className="font-bold text-[30px] tracking-[-0.02em] leading-tight tabular-nums" style={OUTFIT}>{money(m.total(sel))}</span>
        </div>
        <button type="button" onClick={() => setSheet(true)} className="bg-[#f0b429] text-[#14181f] font-bold text-base rounded-2xl px-5 min-h-[52px] shrink-0 active:scale-[0.97]">
          Send requests
        </button>
      </div>

      {sheet && (
        <div className="absolute inset-0 flex flex-col justify-end" style={{ background: "rgba(20,24,31,0.45)" }}>
          <div role="dialog" aria-modal="true" aria-label="Everyone's share" className="bg-[#F6F3EC] rounded-t-[28px] px-[18px] pt-3 pb-[22px] flex flex-col gap-3">
            <span aria-hidden="true" className="self-center w-10 h-[5px] rounded-full bg-[#D6CFBF]" />
            <div className="flex flex-col gap-0.5">
              <span className="font-bold text-[22px] tracking-[-0.02em]" style={OUTFIT}>Everyone&apos;s share</span>
              <span className="text-[13px] text-[#5B6170]">{money(m.sub)} + tax + 20% tip = {money(m.grand)}</span>
            </div>
            {!even && m.leftCount > 0 && (
              <div className="bg-[#FFF1CC] text-[#6B4E00] rounded-[14px] px-3 py-2.5 text-[13px] font-semibold">
                {m.leftCount} {m.leftCount === 1 ? "dish" : "dishes"} ({money(m.left)}) still unclaimed. Assign them before you send.
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              {ORDER.map((p) => (
                <div key={p} className="flex items-center justify-between bg-white rounded-[14px] px-3 py-[9px]">
                  <span className="flex items-center gap-2.5 text-[15px] font-semibold"><Avatar p={p} size={30} fs={12} />{PEOPLE[p].name}</span>
                  <span className="flex items-center gap-2.5">
                    <span className="text-[15px] font-bold tabular-nums">{money(m.total(p))}</span>
                    <span className={`text-xs font-bold px-[9px] py-[5px] rounded-full ${p === "Y" ? "bg-[#F1ECE0] text-[#4A5060]" : shared ? "bg-[#DDF6EC] text-[#0B5E3F]" : "bg-[#FFF1CC] text-[#6B4E00]"}`}>
                      {p === "Y" ? "You" : shared ? "Link sent" : "Waiting"}
                    </span>
                  </span>
                </div>
              ))}
            </div>
            <span className="text-[13px] leading-snug text-[#4A5060]">Each person opens the table link and pays you through Venmo, Cash App, PayPal or Zelle.</span>
            <div className="flex gap-2">
              <button type="button" onClick={() => setSheet(false)} className="bg-white text-[#14181f] border-[1.5px] border-[#E2DACA] rounded-[14px] px-4 min-h-[50px] font-semibold">Back</button>
              <button type="button" onClick={() => setShared(true)} className="flex-1 bg-[#f0b429] text-[#14181f] rounded-[14px] min-h-[50px] font-bold">
                {shared ? "Link ready to share" : "Share table link"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
