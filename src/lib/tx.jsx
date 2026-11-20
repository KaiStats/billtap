/**
 * A translated sentence with styled pieces in it.
 *
 *   tx("{who} says they sent {to} {amount}", { who: <b>Ana</b>, to: <b>you</b>, amount: <span>$20</span> })
 *
 * The whole sentence is translated (shared/i18n.js), so Spanish can put the
 * pieces in its own order; each {name} is then replaced by the element given
 * for it. Plain values work too.
 */
import { Fragment } from "react";
import { t } from "../../shared/i18n.js";

export function tx(text, parts = {}) {
  return t(text)
    .split(/(\{\w+\})/)
    .filter((seg) => seg !== "")
    .map((seg, i) => {
      const m = seg.match(/^\{(\w+)\}$/);
      return m && m[1] in parts ? <Fragment key={i}>{parts[m[1]]}</Fragment> : <Fragment key={i}>{seg}</Fragment>;
    });
}
