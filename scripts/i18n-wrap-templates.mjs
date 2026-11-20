/**
 * Third pass of the i18n codemod: English template literals.
 *
 *   `Receipt for ${entry.description}`  →  t("Receipt for {description}", { description: entry.description })
 *
 * Only templates whose values carry no English of their own; ones that nest a
 * condition with words in it are listed for a hand rewrite. CSS, URLs and
 * messages for logs are skipped.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parse } from '@babel/parser';
import _traverse from '@babel/traverse';

const traverse = _traverse.default || _traverse;
const files = process.argv.slice(2);
let done = 0;
const manual = [];

function nameFor(expr, src, used) {
  let base = 'value';
  if (expr.type === 'Identifier') base = expr.name;
  else if ((expr.type === 'MemberExpression' || expr.type === 'OptionalMemberExpression') && !expr.computed) base = expr.property.name;
  else if (expr.type === 'CallExpression' || expr.type === 'OptionalCallExpression') {
    const c = src.slice(expr.callee.start, expr.callee.end);
    if (/format|money|cents|toFixed|amount/i.test(c) || /toFixed/.test(src.slice(expr.start, expr.end))) base = 'amount';
    else if (/name/i.test(c)) base = 'name';
  }
  let n = base; let i = 2;
  while (used.has(n)) n = `${base}${i++}`;
  used.add(n);
  return n;
}

for (const file of files) {
  const src = readFileSync(file, 'utf8');
  const edits = [];
  traverse(parse(src, { sourceType: 'module', plugins: ['jsx'] }), {
    TemplateLiteral(p) {
      const text = p.node.quasis.map((q) => q.value.cooked).join(' ');
      if (!/(^| )[A-Za-z]{3,}( |$|[.,:·])/.test(text)) return;
      if (/^(Bearer |sms:|mailto:)|· BillTap$|^ ?min ⚡$/.test(text.trim()) || /^\s*·\s*BillTap\s*$/.test(text)) return;
      if (/[{}]|@keyframes|\b(h|w|p|px|py|m|mt|mb|gap|text|bg|border|rounded|flex|grid)-/.test(text)) return;
      if (p.findParent((x) => x.isTemplateLiteral())) return;
      const call = p.findParent((x) => x.isCallExpression());
      const callee = call ? src.slice(call.node.callee.start, call.node.callee.end) : '';
      if (/^(t|tx|invoke|console\.\w+|logClientError|Sentry\.\w+|fetch|navigate)$/.test(callee) && call.node.arguments.includes(p.node)) return;
      if (p.findParent((x) => x.isCallExpression() && ['t', 'tx'].includes(x.node.callee.name))) return;
      const attr = p.findParent((x) => x.isJSXAttribute());
      if (attr && ['className', 'key', 'href', 'to', 'id', 'htmlFor', 'style', 'src'].includes(attr.node.name.name)) return;
      // Values must carry no English of their own.
      let english = false;
      for (const e of p.node.expressions) {
        const s = src.slice(e.start, e.end);
        if (/["'`][^"'`]*[A-Za-z]{2,}[^"'`]*["'`]/.test(s) && !/^t\(/.test(s)) english = true;
      }
      if (english) { manual.push(`${file}:${p.node.loc.start.line}  ${src.slice(p.node.start, Math.min(p.node.end, p.node.start + 120)).replace(/\n/g, ' ')}`); return; }
      const used = new Set();
      let key = '';
      const vars = [];
      p.node.quasis.forEach((q, i) => {
        key += q.value.cooked;
        const e = p.node.expressions[i];
        if (!e) return;
        const n = nameFor(e, src, used);
        key += `{${n}}`;
        const v = src.slice(e.start, e.end);
        vars.push(v === n ? n : `${n}: ${v}`);
      });
      const lead = key.match(/^\s*/)[0];
      const trail = key.match(/\s*$/)[0];
      const core = key.trim();
      const callSrc = vars.length ? `t(${JSON.stringify(core)}, { ${vars.join(', ')} })` : `t(${JSON.stringify(core)})`;
      const out = lead || trail ? `${lead ? JSON.stringify(lead) + ' + ' : ''}${callSrc}${trail ? ' + ' + JSON.stringify(trail) : ''}` : callSrc;
      edits.push({ start: p.node.start, end: p.node.end, text: p.parentPath.isJSXExpressionContainer() || !attr ? out : out });
    },
  });
  if (!edits.length) continue;
  let out = src;
  for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  writeFileSync(file, out);
  done += edits.length;
  console.log(`${file}: ${edits.length}`);
}
console.log(`${done} templates wrapped`);
if (manual.length) console.log(`\nBy hand:\n  ${manual.join('\n  ')}`);
