/**
 * Prints the one-page grants handout from src/lib/grants.js, the same list
 * /grants shows, so the paper and the page cannot drift apart.
 *
 *   node scripts/grants-handout.mjs <out-basename> <qr.svg>
 *
 * Writes <out>.html and <out>.pdf (US Letter). The QR is passed in as an SVG
 * file and should point at https://billtap.app/grants?src=handout.
 */
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { GRANTS_UPDATED, WATCH_GRANTS, LAS_VEGAS_PROGRAMS, openGrants, formatClose } from '../src/lib/grants.js';

const [out, qrPath] = process.argv.slice(2);
if (!out || !qrPath) {
  console.error('usage: node scripts/grants-handout.mjs <out-basename> <qr.svg>');
  process.exit(1);
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const host = (u) => esc(u.replace(/^https?:\/\//, ''));
const daysUntil = (iso) => (Date.parse(iso) - Date.parse(GRANTS_UPDATED)) / 864e5;
const row = (cells) => `<tr>${cells.map((c, i) => `<td${i === 0 ? ' class="n"' : ''}>${c}</td>`).join('')}</tr>`;
const table = (heads, rows) => `<table><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr>${rows.join('')}</table>`;

const open = openGrants(GRANTS_UPDATED).map((g) => row([
  esc(g.name), esc(g.amount), esc(g.who),
  `<span class="dl">${g.closes ? formatClose(g.closes) : esc(g.when)}</span>`
    + (g.closes && daysUntil(g.closes) <= 14 ? '<br><span class="soon">Closing soon</span>' : ''),
  host(g.url),
]));
const local = LAS_VEGAS_PROGRAMS.map((g) => row([esc(g.name), esc(g.amount), esc(g.who), esc(g.contact)]));
const watch = WATCH_GRANTS.map((g) => row([esc(g.name), esc(g.amount), esc(g.who), esc(g.status)]));

const qr = readFileSync(qrPath, 'utf8').replace(/<\?xml[^>]*>/, '');
const html = `<!doctype html><meta charset="utf-8"><title>Restaurant Grants Open Now</title><style>
@page{size:letter;margin:.4in}body{font:9.5px/1.32 Helvetica,Arial,sans-serif;color:#1a1a1a;margin:0}
h1{color:#0d5c3f;font-size:23px;margin:0}h2{color:#0d5c3f;font-size:12.5px;margin:10px 0 4px}
.sub{color:#555;margin:3px 0 0}.top{display:flex;justify-content:space-between;gap:16px;align-items:center}
.qr{text-align:center;font-size:9px;font-weight:bold;color:#0d5c3f}.qr svg{width:80px;height:80px;display:block}
table{width:100%;border-collapse:collapse}th{background:#0d5c3f;color:#fff;text-align:left;padding:4px 6px}
td{padding:3.5px 6px;border-bottom:1px solid #ddd;vertical-align:top}.n{font-weight:bold}
.dl{color:#b42318;font-weight:bold;white-space:nowrap}.soon{background:#b42318;color:#fff;border-radius:3px;padding:0 4px;font-size:8.5px}
.tip{background:#eef6f1;border-left:4px solid #0d5c3f;padding:8px 12px;margin-top:10px}
.foot{margin-top:9px;font-size:11px}.fine{color:#777;font-size:8.5px;margin-top:6px}</style>
<div class="top"><div><h1>Restaurant Grants Open Now</h1>
<p class="sub">A free list for Las Vegas operators, compiled by BillTap.app. Every link checked against the funder's own site on ${formatClose(GRANTS_UPDATED)}.</p></div>
<div class="qr">${qr}Live list + free match</div></div>
<h2>Open now</h2>${table(['Grant', 'Amount', 'Who qualifies', 'Deadline', 'Apply'], open)}
<h2>Las Vegas programs: no posted deadline, so call or check before applying</h2>${table(['Program', 'Amount', 'What it pays for', 'Contact'], local)}
<h2>Restaurant grants: next round not open yet (sign up for alerts)</h2>${table(['Grant', 'Amount', 'Who qualifies', 'Status'], watch)}
<p style="margin:6px 0 0"><b>Free local help:</b> Nevada Small Business Development Center (nevadasbdc.org) gives no-cost advising to Nevada businesses.</p>
<div class="tip"><b>Writing your application?</b> Many grants ask how you'll modernize, cut costs or go green. Switching to digital receipts means no more thermal paper (which usually contains BPA or BPS and can't be recycled), and it gives you a sustainability story. Check each grant's allowed uses before you list anything.</div>
<p class="foot"><b>Kai Cogmon, BillTap.app</b> · (702) 844-0938 · Scan the code for the up-to-date list, or text to hear when new grants open.</p>
<p class="fine">Details checked on each funder's site ${formatClose(GRANTS_UPDATED)}. Terms change, so confirm with each funder before applying. Winning is never guaranteed. BillTap is not affiliated with any funder listed.</p>`;

writeFileSync(`${out}.html`, html);
const browser = await chromium.launch(process.env.PLAYWRIGHT_BROWSERS_PATH ? { executablePath: `${process.env.PLAYWRIGHT_BROWSERS_PATH}/chromium` } : {});
const page = await browser.newPage();
await page.goto(pathToFileURL(resolve(`${out}.html`)).href);
await page.pdf({ path: `${out}.pdf`, format: 'Letter', printBackground: true });
await browser.close();
console.log(`wrote ${out}.html and ${out}.pdf`);
