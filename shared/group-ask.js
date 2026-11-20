/**
 * "Ask your ledger": plain-English questions answered from the group's actual
 * entries.
 *
 * ── Why there is no language model in here ──────────────────────────────────
 *
 * The question is "how much did we spend eating out", and the only acceptable
 * answer is the sum of the dining entries, to the cent. A model asked that
 * question will produce a confident number, and some of the time it will be
 * wrong; a number in a money app that is sometimes wrong is worse than no
 * number. So the question is matched to one of a small set of computations,
 * each of which is exact, and every answer says what it counted ("12 expenses,
 * Oct 1 – Oct 31"). A question that matches nothing gets suggestions rather
 * than a guess.
 *
 * Pure and synchronous: it runs on the phone, on data the phone already has,
 * costs nothing and sends nothing anywhere.
 */
import {
  CATEGORIES, balances, categoryLabel, countsTowardBalance, formatCents, pendingPayments, simplifyDebts,
} from './group-ledger.js';
import { dateLocale, t } from './i18n.js';

/**
 * Spanish questions, read by the same exact matcher as English ones.
 *
 * Accents and ¿¡ are dropped, then Spanish phrasing is rewritten into the
 * English the patterns below already know ("¿quién me debe más?" → "who owes
 * me most"). Longest phrases first, so "el mes pasado" is not read as "mes".
 * Runs only on a question that looks Spanish, so an English question is
 * never touched. The answer is still an exact sum; only the reading changes.
 */
const ES_MARKERS = /[¿¡áéíóúñ]|\b(quien|quienes|cuanto|cuanta|cuantos|debe|deben|debo|gast\w*|cost\w*|cuesta|mes|semana|viaje|nadie|todavia|pagado|saldado|mayor|nosotros|nuestro|nuestra|comer|cena|cenas|super|despensa|renta|alquiler|gasolina|hoy|ano|ultimos|dias|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/;
/** @type {Array<[RegExp, string]>} */
const ES_PHRASES = [
  [/\bultimos (\d{1,3}) dias\b/g, 'last $1 days'],
  [/\bel mes pasado\b|\bmes pasado\b/g, 'last month'],
  [/\beste mes\b/g, 'this month'],
  [/\besta semana\b/g, 'this week'],
  [/\beste ano\b/g, 'this year'],
  [/\bel ano pasado\b|\bano pasado\b/g, 'last year'],
  [/\bhoy\b/g, 'today'],
  [/\b(?:en|durante) (20\d{2})\b/g, 'in $1'],
  [/\bquien(?:es)? (?:me )?debe(?:n)? mas\b/g, 'who owes me most'],
  [/\bquien(?:es)? me debe(?:n)?\b/g, 'who owes me'],
  [/\bme debe(?:n)?\b|\bme deben\b/g, 'owes me'],
  [/\bcuanto me deben\b/g, 'how much owes me'],
  [/\bcuanto debo\b|\bdebo\b/g, 'do i owe'],
  [/\bestoy (?:a mano|al corriente|saldado)\b/g, 'am i square'],
  [/\bquien(?:es)? (?:no ha(?:n)?|todavia no ha(?:n)?|aun no ha(?:n)?) (?:pagado|saldado|liquidado)\b/g, "who hasn't settled"],
  [/\bno ha(?:n)? (?:pagado|saldado|liquidado)\b/g, "hasn't settled"],
  [/\bquien(?:es)? debe(?:n)?\b/g, 'who owes'],
  [/\b(?:el|nuestro|nuestra)? ?(?:gasto|compra) mas (?:grande|caro|cara)\b|\bmayor gasto\b|\bgasto mayor\b|\bmas caro\b/g, 'biggest'],
  [/\bcuanto (?:costo|cuesta|salio)\b/g, 'how much cost'],
  [/\bcuanto\b|\bcuanta\b/g, 'how much'],
  [/\bgaste\b|\bhe gastado\b/g, 'i spent'],
  [/\bgastamos\b|\bhemos gastado\b/g, 'we spent'],
  [/\bgast\w*\b/g, 'spent'],
  [/\bcost\w*\b/g, 'cost'],
  [/\bpague\b/g, 'i paid'],
  [/\bpag\w*\b/g, 'paid'],
  [/\b(?:el )?viaje\b/g, 'trip'],
  [/\bcomer fuera\b|\bcomidas? fuera\b|\brestaurantes?\b|\bcenas?\b|\bcomidas?\b/g, 'eating out'],
  [/\bsupermercado\b|\bsuper\b|\bdespensa\b|\bmandado\b/g, 'groceries'],
  [/\brenta\b|\balquiler\b|\bhipoteca\b/g, 'rent'],
  [/\bservicios\b|\bluz\b|\bagua\b/g, 'utilities'],
  [/\bgasolina\b|\bestacionamiento\b|\btransporte\b/g, 'transport'],
  [/\bhospedaje\b|\bhotel(?:es)?\b|\bvuelos?\b/g, 'travel'],
  [/\bsuscripcion(?:es)?\b/g, 'subscriptions'],
  [/\bmas\b/g, 'most'],
  [/\b(?:yo|mi|mis)\b/g, 'i'],
  [/\b(?:nosotros|nuestro|nuestra|nuestros|nuestras)\b/g, 'we'],
  [/\bparte\b/g, 'share'],
  [/\bquien(?:es)?\b/g, 'who'],
  [/\benero\b/g, 'january'], [/\bfebrero\b/g, 'february'], [/\bmarzo\b/g, 'march'], [/\babril\b/g, 'april'],
  [/\bmayo\b/g, 'may'], [/\bjunio\b/g, 'june'], [/\bjulio\b/g, 'july'], [/\bagosto\b/g, 'august'],
  [/\bsep?tiembre\b/g, 'september'], [/\boctubre\b/g, 'october'], [/\bnoviembre\b/g, 'november'], [/\bdiciembre\b/g, 'december'],
];

/** A Spanish question in the English the matcher reads; anything else unchanged. */
export function fromSpanish(question) {
  const raw = String(question || '').toLowerCase();
  if (!ES_MARKERS.test(raw)) return question;
  let q = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[¿¡]/g, ' ');
  for (const [re, en] of ES_PHRASES) q = q.replace(re, en);
  return q.replace(/\s+/g, ' ').trim();
}

/** Words people use for each category, beyond the ones the guesser reads off receipts. */
const CATEGORY_WORDS = {
  dining: ['eating out', 'eat out', 'ate out', 'restaurant', 'restaurants', 'dining', 'dinner', 'dinners', 'lunch', 'lunches', 'food out', 'takeout', 'take-out', 'drinks', 'bars', 'coffee'],
  groceries: ['grocery', 'groceries', 'food shopping', 'supermarket'],
  rent: ['rent', 'mortgage'],
  utilities: ['utilities', 'utility', 'bills', 'electric', 'electricity', 'internet', 'wifi', 'water', 'power'],
  travel: ['travel', 'lodging', 'hotel', 'hotels', 'airbnb', 'flights', 'flight', 'accommodation'],
  transport: ['transport', 'transportation', 'gas', 'fuel', 'uber', 'lyft', 'taxi', 'taxis', 'parking', 'car'],
  entertainment: ['fun', 'activities', 'activity', 'entertainment', 'tickets', 'movies', 'tours'],
  subscriptions: ['subscriptions', 'subscription', 'streaming', 'netflix', 'spotify'],
  household: ['household', 'supplies', 'cleaning', 'furniture'],
};

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/**
 * The date range a question names, or null for "all time".
 * @param {string} q lower-cased question
 * @param {string} today YYYY-MM-DD
 * @returns {{ from: string, to: string, label: string } | null}
 */
export function periodOf(q, today) {
  const [y, m, d] = today.split('-').map(Number);
  if (/\btoday\b/.test(q)) return { from: today, to: today, label: t('today') };
  if (/\bthis week\b/.test(q)) {
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const start = new Date(Date.UTC(y, m - 1, d - ((dow + 6) % 7))).toISOString().slice(0, 10);
    return { from: start, to: today, label: t('this week') };
  }
  const lastN = /\b(?:last|past)\s+(\d{1,3})\s+days?\b/.exec(q);
  if (lastN) {
    const start = new Date(Date.UTC(y, m - 1, d - Number(lastN[1]) + 1)).toISOString().slice(0, 10);
    return { from: start, to: today, label: t('the last {n} days', { n: lastN[1] }) };
  }
  if (/\bthis month\b/.test(q)) return { from: iso(y, m, 1), to: today, label: t('this month') };
  if (/\blast month\b/.test(q)) {
    const ly = m === 1 ? y - 1 : y;
    const lm = m === 1 ? 12 : m - 1;
    return { from: iso(ly, lm, 1), to: iso(ly, lm, lastDay(ly, lm)), label: t('last month') };
  }
  if (/\bthis year\b/.test(q)) return { from: iso(y, 1, 1), to: today, label: t('this year') };
  if (/\blast year\b/.test(q)) return { from: iso(y - 1, 1, 1), to: iso(y - 1, 12, 31), label: t('in {year}', { year: y - 1 }) };
  const named = new RegExp(`\\b(${MONTHS.join('|')})(?:\\s+(\\d{4}))?\\b`).exec(q);
  if (named) {
    const mm = MONTHS.indexOf(named[1]) + 1;
    // "in October" means the most recent October that has started.
    const yy = named[2] ? Number(named[2]) : (mm > m ? y - 1 : y);
    const label = t('in {month}', { month: new Date(Date.UTC(yy, mm - 1, 15)).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric', timeZone: 'UTC' }) });
    return { from: iso(yy, mm, 1), to: iso(yy, mm, lastDay(yy, mm)), label };
  }
  const year = /\b(?:in|during)\s+(20\d{2})\b/.exec(q);
  if (year) return { from: iso(Number(year[1]), 1, 1), to: iso(Number(year[1]), 12, 31), label: t('in {year}', { year: year[1] }) };
  return null;
}

function categoryOf(q) {
  for (const [id, words] of Object.entries(CATEGORY_WORDS)) {
    if (words.some((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(q))) return id;
  }
  for (const c of CATEGORIES) if (c.id !== 'other' && q.includes(c.label.toLowerCase())) return c.id;
  return null;
}

/** A member the question names, by whole first name or full name. */
function memberOf(q, members) {
  const sorted = [...members].sort((a, b) => b.name.length - a.name.length);
  for (const m of sorted) {
    const name = m.name.toLowerCase();
    if (new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(q)) return m;
  }
  return null;
}

const inPeriod = (e, p) => !p || (e.occurred_on >= p.from && e.occurred_on <= p.to);

/** The questions offered as taps, in the page's language (read when shown). */
export const suggestions = () => [
  t('Who owes me the most?'),
  t('How much did we spend eating out?'),
  t('What did this trip cost?'),
  t("Who hasn't settled up?"),
  t('How much did I spend this month?'),
  t('What was our biggest expense?'),
];

/**
 * @param {string} question
 * @param {{
 *   members: Array<{ id: string, name: string, left?: boolean }>,
 *   entries: Array<any>, me: string|null, currency?: string, today?: string, groupName?: string,
 * }} ctx
 * @returns {{ answer: string, lines?: Array<{ label: string, value: string }>, basis?: string, matched: boolean }}
 */
export function ask(question, { members, entries, me, currency = 'USD', today = new Date().toISOString().slice(0, 10), groupName = '' }) {
  const q = ` ${String(fromSpanish(question) || '').toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim()} `;
  const money = (c) => formatCents(c, { currency });
  const ids = members.map((m) => m.id);
  const nameOf = (id) => members.find((m) => m.id === id)?.name || t('Someone');
  const live = (entries || []).filter(countsTowardBalance);
  const period = periodOf(q, today);
  const expenses = live.filter((e) => e.type === 'expense' && inPeriod(e, period));
  const basisOf = (list) => {
    if (!list.length) return period ? t('No expenses {period}.', { period: period.label }) : t('No expenses yet.');
    const days = list.map((e) => e.occurred_on).sort();
    const one = days[0] === days[days.length - 1];
    if (list.length === 1) return t('From 1 expense, on {date}. Repayments are not spending.', { date: days[0] });
    return one
      ? t('From {n} expenses, on {date}. Repayments are not spending.', { n: list.length, date: days[0] })
      : t('From {n} expenses, {from} to {to}. Repayments are not spending.', { n: list.length, from: days[0], to: days[days.length - 1] });
  };
  const needMe = { answer: t('Tell BillTap which person you are first (tap your name at the top), then ask again.'), matched: true };
  const bal = balances(ids, entries);
  const person = memberOf(q, members);
  const isMe = /\b(i|me|my|mine)\b/.test(q);

  // ── Who owes / who is owed ──────────────────────────────────────────────
  if (/\bowes? me\b|\bowe me\b|\bowed to me\b|\bam i owed\b/.test(q) && !/\bdo i owe\b/.test(q)) {
    if (!me) return needMe;
    const plan = simplifyDebts(bal, ids).filter((p) => p.to === me).sort((a, b) => b.cents - a.cents);
    if (!plan.length) return { answer: t('Nobody owes you anything right now.'), matched: true, basis: t('From confirmed entries. Payments still waiting to be confirmed are not counted.') };
    const top = plan[0];
    return {
      answer: /\bmost\b/.test(q)
        ? t('{name} owes you the most: {amount}.', { name: nameOf(top.from), amount: money(top.cents) })
        : t("You're owed {amount} in total.", { amount: money(plan.reduce((s, p) => s + p.cents, 0)) }),
      lines: plan.map((p) => ({ label: nameOf(p.from), value: money(p.cents) })),
      basis: t('Using the simplified payments that settle the whole group.'),
      matched: true,
    };
  }

  if (/\bdo i owe\b|\bi owe\b|\bmy (debt|balance)\b|\bam i (square|settled|even)\b/.test(q)) {
    if (!me) return needMe;
    const plan = simplifyDebts(bal, ids).filter((p) => p.from === me);
    if (!plan.length) {
      return { answer: bal[me] > 0 ? t("You don't owe anyone. You're owed {amount}.", { amount: money(bal[me]) }) : t("You're all square."), matched: true };
    }
    return {
      answer: t('You owe {amount}.', { amount: money(plan.reduce((s, p) => s + p.cents, 0)) }),
      lines: plan.map((p) => ({ label: t('To {name}', { name: nameOf(p.to) }), value: money(p.cents) })),
      basis: t('Using the simplified payments that settle the whole group.'),
      matched: true,
    };
  }

  if (/\b(hasn't|haven't|has not|have not|not yet|still)\b.*\b(settled|paid|owes?|owing)\b|\bwho owes\b|\bwho still owes\b|\bunpaid\b|\bwho is behind\b/.test(q)) {
    const owing = members.filter((m) => bal[m.id] < 0).sort((a, b) => bal[a.id] - bal[b.id]);
    const pending = pendingPayments(entries);
    if (!owing.length) return { answer: t('Everyone is settled up.'), matched: true };
    const who = owing.length === 1
      ? t("{name} hasn't settled up yet.", { name: owing[0].name })
      : t("{n} people haven't settled up yet.", { n: owing.length });
    return {
      answer: /\bmost\b/.test(q) && owing.length > 1 ? `${who} ${t('{name} owes the most.', { name: owing[0].name })}` : who,
      lines: owing.map((m) => ({ label: m.name, value: t('owes {amount}', { amount: money(-bal[m.id]) }) })),
      basis: pending.length
        ? (pending.length === 1 ? t('1 payment is reported but not yet confirmed, and not counted here.') : t('{n} payments are reported but not yet confirmed, and not counted here.', { n: pending.length }))
        : t('From confirmed entries.'),
      matched: true,
    };
  }

  // ── Biggest expense ─────────────────────────────────────────────────────
  if (/\b(biggest|largest|most expensive|priciest)\b/.test(q)) {
    if (!expenses.length) return { answer: period ? t('No expenses {period}.', { period: period.label }) : t('No expenses yet.'), matched: true };
    const top = [...expenses].sort((a, b) => b.amount_cents - a.amount_cents).slice(0, 3);
    return {
      answer: period
        ? t('The biggest {period} was {what}: {amount}.', { period: period.label, what: top[0].description, amount: money(top[0].amount_cents) })
        : t('The biggest was {what}: {amount}.', { what: top[0].description, amount: money(top[0].amount_cents) }),
      lines: top.map((e) => ({ label: `${e.description} (${e.occurred_on})`, value: money(e.amount_cents) })),
      basis: basisOf(expenses),
      matched: true,
    };
  }

  // ── Spending ────────────────────────────────────────────────────────────
  const spendWords = /\b(spend|spent|spending|cost|costs|cost us|total|how much|paid|pay)\b/.test(q);
  if (spendWords) {
    const cat = categoryOf(q);
    const scoped = cat ? expenses.filter((e) => e.category === cat) : expenses;
    // What the sum covers, appended to the sentence: " on dining out this month".
    const scope = [cat ? t('on {category}', { category: categoryLabel(cat).toLowerCase() }) : '', period ? period.label : ''].filter(Boolean).map((x) => ` ${x}`).join('');

    // "How much did Ana pay" / "Ana's share"
    if (person && !isMe) {
      const paid = scoped.reduce((s, e) => s + (e.paid?.[person.id] || 0), 0);
      const share = scoped.reduce((s, e) => s + (e.owed?.[person.id] || 0), 0);
      return {
        answer: /\bpaid|pay\b/.test(q)
          ? t('{name} paid {amount}{scope}.', { name: person.name, amount: money(paid), scope })
          : t("{name}'s share{scope} was {amount}.", { name: person.name, amount: money(share), scope }),
        lines: [{ label: t('Their share'), value: money(share) }, { label: t('They paid'), value: money(paid) }],
        basis: basisOf(scoped),
        matched: true,
      };
    }

    // "How much did I spend": my share, which is what I actually consumed.
    if (isMe && !/\bwe\b|\bus\b|\bour\b|\btotal\b|\bgroup\b|\btrip\b/.test(q)) {
      if (!me) return needMe;
      const share = scoped.reduce((s, e) => s + (e.owed?.[me] || 0), 0);
      const paid = scoped.reduce((s, e) => s + (e.paid?.[me] || 0), 0);
      return {
        answer: t('Your share{scope} was {amount}.', { scope, amount: money(share) }),
        lines: [{ label: t('Your share'), value: money(share) }, { label: t('You paid up front'), value: money(paid) }],
        basis: basisOf(scoped),
        matched: true,
      };
    }

    const total = scoped.reduce((s, e) => s + e.amount_cents, 0);
    const people = members.filter((m) => !m.left).length || 1;
    const answer = /\b(trip|vacation|holiday)\b/.test(q)
      ? t('The trip cost {amount}{scope}, about {each} a person.', { amount: money(total), scope, each: money(Math.round(total / people)) })
      : groupName
        ? t('{group} spent {amount}{scope}.', { group: groupName, amount: money(total), scope })
        : t('The group spent {amount}{scope}.', { amount: money(total), scope });
    const lines = cat ? undefined : byCategoryLines(scoped, money);
    return { answer, lines, basis: basisOf(scoped), matched: true };
  }

  return {
    answer: t("I can only answer from this group's records, and that question doesn't match one I know how to work out. Try one of these:"),
    lines: suggestions().map((s) => ({ label: s, value: '' })),
    matched: false,
  };
}

function byCategoryLines(list, money) {
  const by = {};
  for (const e of list) by[e.category || 'other'] = (by[e.category || 'other'] || 0) + e.amount_cents;
  return Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 6)
    .map(([id, c]) => ({ label: categoryLabel(id), value: money(c) }));
}
