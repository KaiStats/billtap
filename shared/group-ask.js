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
  if (/\btoday\b/.test(q)) return { from: today, to: today, label: 'today' };
  if (/\bthis week\b/.test(q)) {
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const start = new Date(Date.UTC(y, m - 1, d - ((dow + 6) % 7))).toISOString().slice(0, 10);
    return { from: start, to: today, label: 'this week' };
  }
  const lastN = /\b(?:last|past)\s+(\d{1,3})\s+days?\b/.exec(q);
  if (lastN) {
    const start = new Date(Date.UTC(y, m - 1, d - Number(lastN[1]) + 1)).toISOString().slice(0, 10);
    return { from: start, to: today, label: `the last ${lastN[1]} days` };
  }
  if (/\bthis month\b/.test(q)) return { from: iso(y, m, 1), to: today, label: 'this month' };
  if (/\blast month\b/.test(q)) {
    const ly = m === 1 ? y - 1 : y;
    const lm = m === 1 ? 12 : m - 1;
    return { from: iso(ly, lm, 1), to: iso(ly, lm, lastDay(ly, lm)), label: 'last month' };
  }
  if (/\bthis year\b/.test(q)) return { from: iso(y, 1, 1), to: today, label: 'this year' };
  if (/\blast year\b/.test(q)) return { from: iso(y - 1, 1, 1), to: iso(y - 1, 12, 31), label: `${y - 1}` };
  const named = new RegExp(`\\b(${MONTHS.join('|')})(?:\\s+(\\d{4}))?\\b`).exec(q);
  if (named) {
    const mm = MONTHS.indexOf(named[1]) + 1;
    // "in October" means the most recent October that has started.
    const yy = named[2] ? Number(named[2]) : (mm > m ? y - 1 : y);
    const label = `${named[1][0].toUpperCase()}${named[1].slice(1)} ${yy}`;
    return { from: iso(yy, mm, 1), to: iso(yy, mm, lastDay(yy, mm)), label };
  }
  const year = /\b(?:in|during)\s+(20\d{2})\b/.exec(q);
  if (year) return { from: iso(Number(year[1]), 1, 1), to: iso(Number(year[1]), 12, 31), label: year[1] };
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

export const SUGGESTIONS = [
  'Who owes me the most?',
  'How much did we spend eating out?',
  'What did this trip cost?',
  "Who hasn't settled up?",
  'How much did I spend this month?',
  'What was our biggest expense?',
];

/**
 * @param {string} question
 * @param {{
 *   members: Array<{ id: string, name: string, left?: boolean }>,
 *   entries: Array<any>, me: string|null, currency?: string, today?: string, groupName?: string,
 * }} ctx
 * @returns {{ answer: string, lines?: Array<{ label: string, value: string }>, basis?: string, matched: boolean }}
 */
export function ask(question, { members, entries, me, currency = 'USD', today = new Date().toISOString().slice(0, 10), groupName = 'this group' }) {
  const q = ` ${String(question || '').toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim()} `;
  const money = (c) => formatCents(c, { currency });
  const ids = members.map((m) => m.id);
  const nameOf = (id) => members.find((m) => m.id === id)?.name || 'Someone';
  const live = (entries || []).filter(countsTowardBalance);
  const period = periodOf(q, today);
  const expenses = live.filter((e) => e.type === 'expense' && inPeriod(e, period));
  const span = period ? ` ${period.label}` : '';
  const basisOf = (list) => {
    if (!list.length) return `No expenses${span || ' yet'}.`;
    const days = list.map((e) => e.occurred_on).sort();
    const when = days[0] === days[days.length - 1] ? `on ${days[0]}` : `${days[0]} to ${days[days.length - 1]}`;
    return `From ${list.length} expense${list.length === 1 ? '' : 's'}, ${when}. Repayments are not spending.`;
  };
  const needMe = { answer: "Tell BillTap which person you are first (tap your name at the top), then ask again.", matched: true };
  const bal = balances(ids, entries);
  const person = memberOf(q, members);
  const isMe = /\b(i|me|my|mine)\b/.test(q);

  // ── Who owes / who is owed ──────────────────────────────────────────────
  if (/\bowes? me\b|\bowe me\b|\bowed to me\b|\bam i owed\b/.test(q) && !/\bdo i owe\b/.test(q)) {
    if (!me) return needMe;
    const plan = simplifyDebts(bal, ids).filter((p) => p.to === me).sort((a, b) => b.cents - a.cents);
    if (!plan.length) return { answer: 'Nobody owes you anything right now.', matched: true, basis: 'From confirmed entries. Payments still waiting to be confirmed are not counted.' };
    const top = plan[0];
    return {
      answer: /\bmost\b/.test(q)
        ? `${nameOf(top.from)} owes you the most: ${money(top.cents)}.`
        : `You're owed ${money(plan.reduce((s, p) => s + p.cents, 0))} in total.`,
      lines: plan.map((p) => ({ label: nameOf(p.from), value: money(p.cents) })),
      basis: 'Using the simplified payments that settle the whole group.',
      matched: true,
    };
  }

  if (/\bdo i owe\b|\bi owe\b|\bmy (debt|balance)\b|\bam i (square|settled|even)\b/.test(q)) {
    if (!me) return needMe;
    const plan = simplifyDebts(bal, ids).filter((p) => p.from === me);
    if (!plan.length) {
      return { answer: bal[me] > 0 ? `You don't owe anyone. You're owed ${money(bal[me])}.` : "You're all square.", matched: true };
    }
    return {
      answer: `You owe ${money(plan.reduce((s, p) => s + p.cents, 0))}.`,
      lines: plan.map((p) => ({ label: `To ${nameOf(p.to)}`, value: money(p.cents) })),
      basis: 'Using the simplified payments that settle the whole group.',
      matched: true,
    };
  }

  if (/\b(hasn't|haven't|has not|have not|not yet|still)\b.*\b(settled|paid|owes?|owing)\b|\bwho owes\b|\bwho still owes\b|\bunpaid\b|\bwho is behind\b/.test(q)) {
    const owing = members.filter((m) => bal[m.id] < 0).sort((a, b) => bal[a.id] - bal[b.id]);
    const pending = pendingPayments(entries);
    if (!owing.length) return { answer: 'Everyone is settled up.', matched: true };
    return {
      answer: `${owing.length === 1 ? `${owing[0].name} hasn't` : `${owing.length} people haven't`} settled up yet${/\bmost\b/.test(q) ? `. ${owing[0].name} owes the most` : ''}.`,
      lines: owing.map((m) => ({ label: m.name, value: `owes ${money(-bal[m.id])}` })),
      basis: pending.length
        ? `${pending.length} payment${pending.length === 1 ? ' is' : 's are'} reported but not yet confirmed, and not counted here.`
        : 'From confirmed entries.',
      matched: true,
    };
  }

  // ── Biggest expense ─────────────────────────────────────────────────────
  if (/\b(biggest|largest|most expensive|priciest)\b/.test(q)) {
    if (!expenses.length) return { answer: `No expenses${span || ' yet'}.`, matched: true };
    const top = [...expenses].sort((a, b) => b.amount_cents - a.amount_cents).slice(0, 3);
    return {
      answer: `The biggest${span} was ${top[0].description}: ${money(top[0].amount_cents)}.`,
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
    const catText = cat ? ` on ${categoryLabel(cat).toLowerCase()}` : '';

    // "How much did Ana pay" / "Ana's share"
    if (person && !isMe) {
      const paid = scoped.reduce((s, e) => s + (e.paid?.[person.id] || 0), 0);
      const share = scoped.reduce((s, e) => s + (e.owed?.[person.id] || 0), 0);
      return {
        answer: /\bpaid|pay\b/.test(q)
          ? `${person.name} paid ${money(paid)}${catText}${span}.`
          : `${person.name}'s share${catText}${span} was ${money(share)}.`,
        lines: [{ label: 'Their share', value: money(share) }, { label: 'They paid', value: money(paid) }],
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
        answer: `Your share${catText}${span} was ${money(share)}.`,
        lines: [{ label: 'Your share', value: money(share) }, { label: 'You paid up front', value: money(paid) }],
        basis: basisOf(scoped),
        matched: true,
      };
    }

    const total = scoped.reduce((s, e) => s + e.amount_cents, 0);
    const people = members.filter((m) => !m.left).length || 1;
    const answer = /\b(trip|vacation|holiday)\b/.test(q)
      ? `The trip${span} cost ${money(total)}${catText}, about ${money(Math.round(total / people))} a person.`
      : `${groupName === 'this group' ? 'The group' : groupName} spent ${money(total)}${catText}${span}.`;
    const lines = cat ? undefined : byCategoryLines(scoped, money);
    return { answer, lines, basis: basisOf(scoped), matched: true };
  }

  return {
    answer: "I can only answer from this group's records, and that question doesn't match one I know how to work out. Try one of these:",
    lines: SUGGESTIONS.map((s) => ({ label: s, value: '' })),
    matched: false,
  };
}

function byCategoryLines(list, money) {
  const by = {};
  for (const e of list) by[e.category || 'other'] = (by[e.category || 'other'] || 0) + e.amount_cents;
  return Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 6)
    .map(([id, c]) => ({ label: categoryLabel(id), value: money(c) }));
}
