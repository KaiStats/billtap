/**
 * One-time codemod: wraps visible English in consumer screens with t().
 *
 *   node scripts/i18n-wrap.mjs <file.jsx> ...      (writes the files)
 *   node scripts/i18n-wrap.mjs --dry <file.jsx>    (reports only)
 *
 * Edits are spliced into the original text at the parser's exact offsets, so
 * the rest of each file keeps its formatting. Text runs that mix words with
 * elements (<strong>, <a>) are reported, not touched: those are wrapped by
 * hand so the sentence stays whole for the translator.
 *
 * Kept as a script so the same pass can be repeated on a new screen; the
 * guard in src/i18n.test.mjs catches anything it misses.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { parse } from '@babel/parser';
import _traverse from '@babel/traverse';

const traverse = _traverse.default || _traverse;
const args = process.argv.slice(2);
const dry = args.includes('--dry');
const files = args.filter((a) => !a.startsWith('--'));
const ATTRS = new Set(['placeholder', 'aria-label', 'title', 'alt', 'label']);
const HAS_WORD = /[A-Za-z]{2,}/;
// Names and symbols that read the same in Spanish.
const KEEP = /^(BillTap|BillTap Pro|Pro|Venmo|Cash App|Zelle|PayPal|CSV|QR|OK|Google|iPhone|Android|Splitwise|Apple Pay)$/;

/** React's own rule for whitespace in JSX text (cleanJSXElementLiteralChild). */
function cleanJsxText(value) {
  const lines = value.split(/\r\n|\n|\r/);
  let lastNonEmpty = 0;
  lines.forEach((l, i) => { if (/[^ \t]/.test(l)) lastNonEmpty = i; });
  let out = '';
  lines.forEach((line, i) => {
    let s = line.replace(/\t/g, ' ');
    if (i !== 0) s = s.replace(/^[ ]+/, '');
    if (i !== lines.length - 1) s = s.replace(/[ ]+$/, '');
    if (s) {
      if (i !== lastNonEmpty) s += ' ';
      out += s;
    }
  });
  return out;
}

const jsString = (s) => JSON.stringify(s);

function placeholderName(expr, src, used) {
  let base = 'value';
  if (expr.type === 'Identifier') base = expr.name;
  else if (expr.type === 'MemberExpression' && !expr.computed && expr.property.type === 'Identifier') base = expr.property.name;
  else if (expr.type === 'OptionalMemberExpression' && !expr.computed && expr.property.type === 'Identifier') base = expr.property.name;
  else if (expr.type === 'CallExpression' || expr.type === 'OptionalCallExpression') {
    const callee = src.slice(expr.callee.start, expr.callee.end);
    if (/format|money|cents|fmt|amount/i.test(callee)) base = 'amount';
    else if (/date|when|day/i.test(callee)) base = 'date';
    else if (/name/i.test(callee)) base = 'name';
  }
  base = base.replace(/[^A-Za-z0-9_]/g, '') || 'value';
  let name = base;
  let i = 2;
  while (used.has(name)) name = `${base}${i++}`;
  used.add(name);
  return name;
}

/** Whether an expression can be dropped into a sentence as a value. */
function isValue(expr) {
  let jsx = false;
  const walk = (n) => {
    if (!n || typeof n !== 'object' || jsx) return;
    if (n.type === 'JSXElement' || n.type === 'JSXFragment') { jsx = true; return; }
    for (const k of Object.keys(n)) {
      if (k === 'loc' || k === 'start' || k === 'end') continue;
      const v = n[k];
      if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v.type === 'string') walk(v);
    }
  };
  walk(expr);
  return !jsx && expr.type !== 'JSXEmptyExpression';
}

const report = { wrapped: 0, attrs: 0, mixed: [] };

for (const file of files) {
  const src = readFileSync(file, 'utf8');
  const ast = parse(src, { sourceType: 'module', plugins: ['jsx'] });
  /** @type {{ start: number, end: number, text: string }[]} */
  const edits = [];
  let wrappedHere = 0;

  const insideT = (path) => Boolean(path.findParent((p) => p.isCallExpression() && p.node.callee.type === 'Identifier' && p.node.callee.name === 't'));

  traverse(ast, {
    JSXAttribute(path) {
      const { node } = path;
      if (node.name.type !== 'JSXIdentifier' || !ATTRS.has(node.name.name)) return;
      if (!node.value || node.value.type !== 'StringLiteral') return;
      const v = node.value.value;
      if (!HAS_WORD.test(v) || KEEP.test(v.trim())) return;
      edits.push({ start: node.value.start, end: node.value.end, text: `{t(${jsString(v)})}` });
      report.attrs += 1;
    },
    'JSXElement|JSXFragment'(path) {
      const tagName = path.node.openingElement?.name?.name;
      if (tagName === 'code' || tagName === 'style' || tagName === 'script') return;
      if (insideT(path)) return;
      const children = path.node.children;
      // Split children into runs separated by elements.
      const runs = [];
      let run = [];
      for (const c of children) {
        const breaks = c.type === 'JSXElement' || c.type === 'JSXFragment' || (c.type === 'JSXExpressionContainer' && !isValue(c.expression)) || c.type === 'JSXSpreadChild';
        if (breaks) { if (run.length) runs.push(run); run = []; continue; }
        run.push(c);
      }
      if (run.length) runs.push(run);
      const hasElementSibling = children.some((c) => c.type === 'JSXElement' || c.type === 'JSXFragment');

      for (const r of runs) {
        const texts = r.filter((c) => c.type === 'JSXText');
        const words = texts.map((c) => cleanJsxText(c.value)).join('');
        if (!HAS_WORD.test(words)) continue;
        // Build the sentence and its values.
        const used = new Set();
        const vars = [];
        let sentence = '';
        for (const c of r) {
          if (c.type === 'JSXText') sentence += cleanJsxText(c.value);
          else if (c.expression.type === 'StringLiteral') sentence += c.expression.value;
          else if (c.expression.type === 'TemplateLiteral' && c.expression.expressions.length === 0) sentence += c.expression.quasis[0].value.cooked;
          else {
            const name = placeholderName(c.expression, src, used);
            vars.push(`${name}: ${src.slice(c.expression.start, c.expression.end)}`);
            sentence += `{${name}}`;
          }
        }
        const lead = /^\s/.test(sentence);
        const trail = /\s$/.test(sentence);
        const core = sentence.trim();
        if (!HAS_WORD.test(core) || KEEP.test(core)) continue;
        if (hasElementSibling && texts.length) {
          report.mixed.push(`${file}:${src.slice(0, r[0].start).split('\n').length}  "${core.slice(0, 70)}"`);
        }
        const call = vars.length ? `{t(${jsString(core)}, { ${vars.join(', ')} })}` : `{t(${jsString(core)})}`;
        // A space next to an element on the same line is meaningful; one
        // before a line break is not (JSX drops it).
        // Keep the original indentation and line breaks around the run.
        const first = r[0];
        const last = r[r.length - 1];
        const firstRaw = src.slice(first.start, first.end);
        const lastRaw = src.slice(last.start, last.end);
        const leadWs = first.type === 'JSXText' ? firstRaw.match(/^\s*/)[0] : '';
        const trailWs = last.type === 'JSXText' ? lastRaw.match(/\s*$/)[0] : '';
        const keepLead = leadWs.includes('\n') ? leadWs : '';
        const keepTrail = trailWs.includes('\n') ? trailWs : '';
        const before = keepLead || (lead ? '{" "}' : '');
        const after = keepTrail || (trail ? '{" "}' : '');
        edits.push({ start: first.start, end: last.end, text: `${before}${call}${after}` });
        wrappedHere += 1;
      }
    },
  });

  if (!edits.length) continue;
  // Outermost first so a nested edit inside a replaced range is dropped.
  edits.sort((a, b) => a.start - b.start || b.end - a.end);
  const kept = [];
  let lastEnd = -1;
  for (const e of edits) { if (e.start >= lastEnd) { kept.push(e); lastEnd = e.end; } }
  let out = src;
  for (const e of kept.reverse()) out = out.slice(0, e.start) + e.text + out.slice(e.end);

  // Import t from shared/i18n.js, relative like the file's other shared imports.
  if (!/import \{[^}]*\bt\b[^}]*\} from ["'][^"']*shared\/i18n\.js["']/.test(out)) {
    let rel = relative(dirname(resolve(file)), resolve('shared/i18n.js')).replace(/\\/g, '/');
    if (!rel.startsWith('.')) rel = `./${rel}`;
    const imports = [...out.matchAll(/^import [\s\S]*?from ["'][^"']+["'];?\n/gm)];
    const at = imports.length ? imports[imports.length - 1].index + imports[imports.length - 1][0].length : 0;
    out = `${out.slice(0, at)}import { t } from "${rel}";\n${out.slice(at)}`;
  }
  report.wrapped += wrappedHere;
  if (!dry) writeFileSync(file, out);
  console.log(`${file}: ${wrappedHere} text runs`);
}

console.log(`\n${report.wrapped} text runs and ${report.attrs} attributes wrapped.`);
if (report.mixed.length) {
  console.log(`\nWrapped, but next to elements (check the sentence still reads whole):\n  ${report.mixed.join('\n  ')}`);
}
