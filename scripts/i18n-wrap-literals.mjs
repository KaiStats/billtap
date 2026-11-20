/**
 * Second pass of the i18n codemod: English string literals that reach the
 * screen through code rather than JSX text.
 *
 *   - a branch of ?: or && / || whose value is rendered ({ok ? "Saved" : "Try again"})
 *   - the value of a property a screen shows (label, title, desc, hint, ...)
 *   - the message given to toast(...) or to a setError / setNotice style setter
 *
 * Same splicing as scripts/i18n-wrap.mjs. Anything else is left alone: ids,
 * class names, routes, analytics names and API fields must never be translated.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parse } from '@babel/parser';
import _traverse from '@babel/traverse';

const traverse = _traverse.default || _traverse;
const files = process.argv.slice(2);
const HAS_WORD = /[A-Za-z]{2,}/;
const KEEP = /^(BillTap|Pro|Venmo|Cash App|Zelle|PayPal|CSV|QR|OK|USD)$/;
const SHOWN_PROPS = new Set(['label', 'title', 'desc', 'description', 'hint', 'placeholder', 'text', 'message', 'empty', 'body', 'cta', 'help', 'note', 'heading', 'subtitle', 'caption', 'short', 'long', 'verb', 'tip', 'action', 'question', 'prompt', 'success', 'error', 'name']);
const SETTER = /^set[A-Z]\w*(Error|Notice|Message|Status|Hint|Note|Toast|Warning|Info|Banner|Copied|Feedback)$/;
let total = 0;

function looksLikeCode(v) {
  return /^[a-z0-9_.\-/:#?=&]+$/.test(v) || /^\/|^https?:|^[a-z]+:\/\//.test(v) || /\b(px|rem|var\(|rgba?\()/.test(v) || /^[a-z]+(-[a-z]+)+$/.test(v) || /^(bg|text|border|ring|shadow|flex|grid|w|h|p|m|px|py|mt|mb)-/.test(v);
}

for (const file of files) {
  const src = readFileSync(file, 'utf8');
  const ast = parse(src, { sourceType: 'module', plugins: ['jsx'] });
  const edits = [];
  traverse(ast, {
    StringLiteral(path) {
      const v = path.node.value;
      if (!HAS_WORD.test(v) || KEEP.test(v.trim()) || looksLikeCode(v)) return;
      if (path.parentPath.isImportDeclaration() || path.parentPath.isExportNamedDeclaration()) return;
      if (path.parentPath.isJSXAttribute()) return; // first pass did these
      if (path.findParent((p) => p.isCallExpression() && p.node.callee.type === 'Identifier' && p.node.callee.name === 't')) return;
      // Never inside calls to the API, analytics, storage, logging, routing or class helpers.
      const call = path.findParent((p) => p.isCallExpression());
      const calleeSrc = call ? src.slice(call.node.callee.start, call.node.callee.end) : '';
      if (/invoke|gtag|localStorage|sessionStorage|console|Sentry|logClientError|navigate|fetch|cn$|clsx|addEventListener|querySelector|getItem|setItem|matchMedia|track|includes|startsWith|endsWith|replace|split|test|match|Error$/.test(calleeSrc)) return;
      if (path.parentPath.isBinaryExpression() || path.parentPath.isSwitchCase() || path.parentPath.isMemberExpression()) return;
      if (path.parentPath.isObjectProperty() && path.parentPath.node.key === path.node) return;

      let shown = false;
      const parent = path.parentPath;
      if (parent.isObjectProperty() && parent.node.value === path.node) {
        const key = parent.node.key.name || parent.node.key.value;
        if (SHOWN_PROPS.has(key)) shown = true;
      }
      // A rendered branch: ?: / && / || that sits in a JSX expression or a shown position.
      if (parent.isConditionalExpression() && parent.node.test !== path.node) {
        if (path.findParent((p) => p.isJSXExpressionContainer() || p.isJSXAttribute())) shown = true;
      }
      if (parent.isLogicalExpression() && path.findParent((p) => p.isJSXExpressionContainer())) shown = true;
      if (call && path.parentPath === call || (call && path.findParent((p) => p === call) && /^toast$|^set[A-Z]/.test(calleeSrc))) {
        if (calleeSrc === 'toast' || SETTER.test(calleeSrc)) shown = true;
      }
      if (!shown) return;
      edits.push({ start: path.node.start, end: path.node.end, text: `t(${JSON.stringify(v)})` });
    },
  });
  if (!edits.length) continue;
  let out = src;
  for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  if (!/import \{[^}]*\bt\b[^}]*\} from ["'][^"']*(shared\/)?i18n\.js["']/.test(out)) throw new Error(`${file} has no t import; run i18n-wrap.mjs first`);
  writeFileSync(file, out);
  total += edits.length;
  console.log(`${file}: ${edits.length}`);
}
console.log(`${total} literals wrapped`);
