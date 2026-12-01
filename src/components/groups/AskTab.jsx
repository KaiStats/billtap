/**
 * Ask your ledger. Questions in plain English, answered by exact sums over this
 * group's entries (shared/group-ask.js) — never by a model's guess. Every
 * answer says what it counted.
 */
import { useState } from "react";
import { MessageCircleQuestion, Send } from "lucide-react";
import { ask, suggestions } from "../../../shared/group-ask.js";
import { localDate } from "../../../shared/group-ledger.js";
import { inputBase } from "./ui";
import { t } from "../../../shared/i18n.js";

export default function AskTab({ group, entries, me }) {
  const [question, setQuestion] = useState("");
  const [answers, setAnswers] = useState([]);

  const submit = (q) => {
    const text = String(q ?? question).trim();
    if (!text) return;
    const result = ask(text, { members: group.members, entries, me, currency: group.currency || "USD", groupName: group.name, today: localDate() });
    setAnswers((a) => [{ q: text, ...result }, ...a].slice(0, 10));
    setQuestion("");
  };

  return (
    <div className="space-y-4">
      <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="flex gap-2">
        <input
          aria-label={t("Ask about this group's money")}
          className={`${inputBase} flex-1 min-w-0`}
          value={question}
          maxLength={200}
          placeholder={t("How much did we spend eating out?")}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <button type="submit" aria-label={t("Ask")} className="press w-11 h-11 shrink-0 rounded-xl bg-primary text-primary-foreground flex items-center justify-center"><Send className="w-4 h-4" aria-hidden="true" /></button>
      </form>

      {!answers.length && (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground flex items-start gap-2">
            <MessageCircleQuestion className="w-4 h-4 mt-0.5 shrink-0 text-primary" aria-hidden="true" />
            {t("Answers come straight from this group's records, worked out exactly. Nothing is estimated, and nothing leaves your phone.")}
          </p>
          <div className="flex flex-wrap gap-2">
            {suggestions().map((s) => (
              <button key={s} type="button" onClick={() => submit(s)} className="press px-3 py-2 rounded-full text-sm border border-border text-foreground/90 hover:border-primary/50 text-left">
                {s}
              </button>
            ))}
          </div>
        </div>
      )}

      {answers.map((a, i) => (
        <div key={`${a.q}-${i}`} className="rounded-2xl p-4 space-y-2 bg-card-fill border border-card-edge shadow-surface">
          <p className="text-xs text-muted-foreground">{a.q}</p>
          <p className="font-semibold text-foreground">{a.answer}</p>
          {a.lines?.length > 0 && (
            <div className="space-y-1 pt-1">
              {a.lines.map((l) => (
                a.matched ? (
                  <div key={l.label} className="flex justify-between text-sm gap-3">
                    <span className="text-muted-foreground truncate">{l.label}</span>
                    <span className="mono tabular-nums text-foreground shrink-0">{l.value}</span>
                  </div>
                ) : (
                  <button key={l.label} type="button" onClick={() => submit(l.label)} className="block text-sm text-primary underline-offset-2 hover:underline text-left">{l.label}</button>
                )
              ))}
            </div>
          )}
          {a.basis && <p className="text-[11px] text-muted-foreground">{a.basis}</p>}
        </div>
      ))}
    </div>
  );
}
