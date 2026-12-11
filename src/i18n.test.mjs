/**
 * Spanish (shared/i18n.js, shared/i18n-es.js): every sentence the consumer app
 * can show has a Spanish version with the same {placeholders}; no English is
 * left on a consumer screen outside t(); and no sentence is assembled from
 * English pieces ("group" + "s") that Spanish cannot follow.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parse } from '@babel/parser';
import _traverse from '@babel/traverse';
import { ES } from '../shared/i18n-es.js';
import { t, setActiveLang, chooseLang, plural, activeLang, registerDictionary } from '../shared/i18n.js';

registerDictionary(ES);

const traverse = _traverse.default || _traverse;
const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');

/** The consumer screens: everything in scripts/i18n-wrap.mjs's list. */
export const CONSUMER_FILES = [
  'src/components/AppHeader.jsx', 'src/components/BottomNav.jsx', 'src/components/CustomSplitConfig.jsx',
  'src/components/DesktopWarningModal.jsx', 'src/components/ErrorNotice.jsx', 'src/components/Illustration.jsx',
  'src/components/ListLayout.jsx', 'src/components/PullToRefresh.jsx', 'src/components/SplitModeSelector.jsx',
  'src/components/TipSelector.jsx', 'src/components/HistorySegments.jsx', 'src/App.jsx',
  // Premium redesign (Dec 2026): the adaptive navigation and the new shared pieces.
  'src/components/SideNav.jsx', 'src/components/AddMenu.jsx', 'src/components/ui/theme-switcher.jsx', 'src/components/ui/search-input.jsx', 'src/pages/TableEntry.jsx', 'src/components/RatingCapture.jsx',
  ...readdirSync(new URL('src/components/groups/', root)).filter((f) => f.endsWith('.jsx')).map((f) => `src/components/groups/${f}`),
  "src/components/LanguageSwitch.jsx",
  ...readdirSync(new URL('src/components/diner/', root)).filter((f) => f.endsWith('.jsx')).map((f) => `src/components/diner/${f}`),
  ...['Activity', 'AddExpense', 'Claim', 'Dashboard', 'Group', 'Home', 'NewReceipt', 'People', 'Profile', 'ReceiptDetail', 'Reminders', 'SessionHost', 'Spending'].map((n) => `src/pages/${n}.jsx`),
];
/** Shared modules whose words reach the screen. */
const SHARED_FILES = ['src/lib/appNav.js', 'shared/group-ledger.js', 'shared/group-ask.js', 'shared/standing.js', 'shared/people.js', 'shared/spending.js', 'shared/search.js', 'shared/payment-apps.js', 'src/lib/tx.jsx'];

const parseFile = (p) => parse(read(p), { sourceType: 'module', plugins: ['jsx'] });
const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
// Words that read the same in Spanish, or must not change.
const SAME = /^(Internet|Streaming|No|BT|BillTap|BillTap Pro|Pro|PRO|Venmo|Cash App|Zelle|PayPal|CSV|QR|OK|Google|iPhone|Android|Splitwise|DELETE|Total|Subtotal|[\w.+-]+@[\w.-]+\.\w+|e\.g\. .*|[$€£¥%·•—–\-+=×/().,:;!?\d\s]+)$/;

/** Every literal key passed to t(), tx() or plural() in these files. */
function keysIn(files) {
  const keys = new Map();
  for (const f of files) {
    traverse(parseFile(f), {
      CallExpression(p) {
        const name = p.node.callee.type === 'Identifier' ? p.node.callee.name : null;
        if (!['t', 'tx', 'plural'].includes(name)) return;
        const args = name === 'plural' ? p.node.arguments.slice(1, 3) : p.node.arguments.slice(0, 1);
        for (const a of args) {
          if (a?.type === 'StringLiteral') keys.set(a.value, `${f}:${a.loc.start.line}`);
          if (a?.type === 'ConditionalExpression') {
            for (const b of [a.consequent, a.alternate]) if (b.type === 'StringLiteral') keys.set(b.value, `${f}:${b.loc.start.line}`);
          }
        }
      },
    });
  }
  return keys;
}

test('every sentence shown has Spanish, with the same {placeholders}', () => {
  const keys = keysIn([...CONSUMER_FILES, ...SHARED_FILES]);
  assert.ok(keys.size > 400, `only ${keys.size} sentences found; is the extraction broken?`);
  const machine = [...keys.keys()].filter((k) => /^Bearer |:\/\/|^sms:|^mailto:|^\/api\/|^Payment handoff/.test(k) || /^[a-z0-9:/-]+(?: [a-z0-9:/.-]+)+$/.test(k) && /-/.test(k));
  assert.deepEqual(machine, [], `t() around something a machine reads:\n${machine.join('\n')}`);
  const missing = [...keys].filter(([k]) => !(k in ES) && !SAME.test(k)).map(([k, at]) => `${at}  ${JSON.stringify(k)}`);
  assert.deepEqual(missing, [], `no Spanish for:\n${missing.join('\n')}`);
  const mismatched = [...keys].filter(([k]) => k in ES && placeholders(k).join() !== placeholders(ES[k]).join()).map(([k]) => `${JSON.stringify(k)} → ${JSON.stringify(ES[k])}`);
  assert.deepEqual(mismatched, [], `placeholders differ:\n${mismatched.join('\n')}`);
});

test('the dictionary has no leftovers and nothing left in English', () => {
  const keys = keysIn([...CONSUMER_FILES, ...SHARED_FILES]);
  const unused = Object.keys(ES).filter((k) => !keys.has(k));
  assert.deepEqual(unused, [], `in shared/i18n-es.js but used nowhere:\n${unused.join('\n')}`);
  const same = Object.entries(ES).filter(([k, v]) => k === v && !SAME.test(k)).map(([k]) => k);
  assert.deepEqual(same, [], `"translated" to the same English:\n${same.join('\n')}`);
});

test('no English text is left on a consumer screen outside t()', () => {
  const left = [];
  for (const f of CONSUMER_FILES) {
    traverse(parseFile(f), {
      JSXText(p) {
        const v = p.node.value.replace(/\s+/g, ' ').trim();
        if (/[A-Za-z]{2,}/.test(v) && !SAME.test(v)) left.push(`${f}:${p.node.loc.start.line}  ${JSON.stringify(v)}`);
      },
      JSXAttribute(p) {
        const n = p.node.name.name;
        if (!['placeholder', 'aria-label', 'title', 'alt', 'label'].includes(n) || p.node.value?.type !== 'StringLiteral') return;
        const v = p.node.value.value;
        if (/[A-Za-z]{2,}/.test(v) && !SAME.test(v)) left.push(`${f}:${p.node.loc.start.line}  ${n}=${JSON.stringify(v)}`);
      },
    });
  }
  assert.deepEqual(left, [], `untranslated:\n${left.join('\n')}`);
});

test('no sentence is built from English pieces', () => {
  const pieces = [];
  for (const f of CONSUMER_FILES) {
    const src = read(f);
    traverse(parseFile(f), {
      CallExpression(p) {
        if (p.node.callee.type !== 'Identifier' || !['t', 'tx'].includes(p.node.callee.name)) return;
        const vars = p.node.arguments[1];
        if (!vars) return;
        p.get('arguments.1').traverse({
          StringLiteral(q) {
            if (q.parentPath.isJSXAttribute()) return; // class names on a tx() element
            // A value that is itself English words (or an English plural "s").
            if (/^[A-Z]{3}$/.test(q.node.value)) return; // a currency code
            if (/[A-Za-z]{2,}/.test(q.node.value) || /^s$/.test(q.node.value)) {
              if (q.findParent((x) => x.isCallExpression() && ['t', 'tx', 'money', 'formatCents', 'methodName'].includes(x.node.callee.name))?.node !== p.node) return;
              pieces.push(`${f}:${q.node.loc.start.line}  ${src.slice(p.node.start, Math.min(p.node.end, p.node.start + 90))}`);
            }
          },
        });
      },
    });
    for (const m of src.matchAll(/=== 1 \? "" : "s"|=== 1 \? '' : 's'/g)) pieces.push(`${f}:${src.slice(0, m.index).split('\n').length}  English plural "s"`);
  }
  assert.deepEqual(pieces, [], `assembled from English pieces:\n${pieces.join('\n')}`);
});

test('t() fills values, falls back to English, and follows the chosen language', () => {
  const before = activeLang();
  try {
    setActiveLang('en');
    assert.equal(t('{n} people ·', { n: 3 }), '3 people ·');
    assert.equal(t('A sentence nobody wrote'), 'A sentence nobody wrote');
    setActiveLang('es');
    assert.equal(t('A sentence nobody wrote'), 'A sentence nobody wrote');
    assert.notEqual(t('Add expense'), 'Add expense');
    assert.equal(plural(1, '1 payment', '{n} payments'), ES['1 payment']);
    assert.equal(plural(3, '1 payment', '{n} payments'), ES['{n} payments'].replace('{n}', '3'));
  } finally { setActiveLang(before); }
});

test('the language is the saved choice, else the phone\'s first language we have', () => {
  assert.equal(chooseLang({ saved: 'es', languages: ['en-US'] }), 'es');
  assert.equal(chooseLang({ saved: 'en', languages: ['es-MX'] }), 'en');
  assert.equal(chooseLang({ languages: ['es-MX', 'en-US'] }), 'es');
  assert.equal(chooseLang({ languages: ['en-US', 'es-MX'] }), 'en');
  assert.equal(chooseLang({ languages: ['fr-FR', 'es-ES'] }), 'es');
  assert.equal(chooseLang({ languages: ['fr-FR'] }), 'en');
  assert.equal(chooseLang({ saved: 'xx' }), 'en');
});

test('Ask understands Spanish questions and answers in Spanish, with the same exact sums', async () => {
  const { ask, fromSpanish } = await import('../shared/group-ask.js');
  const { normalizeEntry } = await import('../shared/group-ledger.js');
  const ids = ['m_kai', 'm_sam', 'm_ana'];
  const members = [{ id: 'm_kai', name: 'Kai' }, { id: 'm_sam', name: 'Sam' }, { id: 'm_ana', name: 'Ana' }];
  const e = (description, amount, payer, category, on) => ({ ...normalizeEntry({ description, amount, paid_by: payer, category, occurred_on: on, split: { mode: 'equal', members: ids } }, ids).entry, status: 'confirmed', id: description });
  const entries = [e('Renta', '1200', 'm_kai', 'rent', '2026-11-01'), e('Tacos', '45', 'm_sam', 'dining', '2026-11-05'), e('Cena', '90', 'm_kai', 'dining', '2026-10-20')];
  const ctx = { members, entries, me: 'm_kai', today: '2026-11-17', groupName: 'Casa' };

  // English questions are never rewritten.
  assert.equal(fromSpanish('Who owes me the most?'), 'Who owes me the most?');
  const before = activeLang();
  try {
    setActiveLang('en');
    const en = ask('How much did we spend eating out last month?', ctx);
    setActiveLang('es');
    const cases = [
      ['¿Quién me debe más?', /es quien más te debe/],
      ['¿Cuánto gastamos en comer fuera el mes pasado?', /Casa gastó \$90\.00 en comer fuera el mes pasado\./],
      ['¿Cuánto gastamos en comer fuera este mes?', /Casa gastó \$45\.00 en comer fuera este mes\./],
      ['¿Cuánto debo?', /No le debes a nadie|Debes/],
      ['¿Quién no ha pagado?', /todavía no ha(n)? pagado/],
      ['¿Cuál fue nuestro gasto más grande?', /El más grande fue Renta: \$1,200\.00\./],
      ['¿Cuánto gasté en octubre?', /Tu parte en octubre de 2026 fue \$30\.00\./],
    ];
    for (const [q, re] of cases) {
      const r = ask(q, ctx);
      assert.ok(r.matched, `not understood: ${q} (read as "${fromSpanish(q)}")`);
      assert.match(r.answer, re, `${q} → ${r.answer}`);
    }
    // Same sum in both languages.
    assert.match(en.answer, /\$90\.00/);
    // Every suggested question, in Spanish, is understood.
    const { suggestions } = await import('../shared/group-ask.js');
    for (const k of ['Who owes me the most?', 'How much did we spend eating out?', 'What did this trip cost?', "Who hasn't settled up?", 'How much did I spend this month?', 'What was our biggest expense?']) {
      assert.ok(ask(ES[k], ctx).matched, `suggestion not understood in Spanish: ${ES[k]}`);
    }
    assert.deepEqual(suggestions(), ['Who owes me the most?', 'How much did we spend eating out?', 'What did this trip cost?', "Who hasn't settled up?", 'How much did I spend this month?', 'What was our biggest expense?'].map((k) => ES[k]), 'suggestions follow the language');
  } finally { setActiveLang(before); }
});
