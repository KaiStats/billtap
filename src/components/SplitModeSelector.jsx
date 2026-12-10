import { Check, UtensilsCrossed, Scale, Pencil } from "lucide-react";
import { t } from "../../shared/i18n.js";

/**
 * Three ways to divide a bill, described the way a diner would say them.
 *
 * The labels used to be the internal names — "Itemized", "Even Split",
 * "Custom" — with a description underneath each and a fourth coloured box
 * below repeating the description of whichever one was selected. That is four
 * blocks of prose to answer a question most people answer in a second.
 *
 * Now the label *is* the sentence, and only the chosen option explains itself.
 */
const MODES = [
  {
    id: "itemized",
    icon: UtensilsCrossed,
    label: t("Everyone picks what they ate"),
    hint: t("Tax and tip get split fairly, based on what each person had."),
  },
  {
    id: "even",
    icon: Scale,
    label: t("Split it evenly"),
    hint: t("Everyone pays the same amount."),
  },
  {
    id: "custom",
    icon: Pencil,
    label: t("I'll decide who pays what"),
    hint: t("Share the code first, then set each person's amount."),
  },
];

export default function SplitModeSelector({ value, onChange }) {
  return (
    <div className="space-y-2">
      <h3 className="font-display text-lg font-bold text-ink">{t("How should we split it?")}</h3>
      {MODES.map((mode) => {
        const selected = value === mode.id;
        return (
          <button
            key={mode.id}
            type="button"
            onClick={() => onChange(mode.id)}
            aria-pressed={selected}
            className={`w-full flex items-center gap-3 p-3.5 rounded-2xl border-2 text-left transition-[border-color,transform] active:scale-[0.99] motion-reduce:transition-none ${
              selected
                ? "border-ink bg-card-fill"
                : "border-card-edge bg-card-fill hover:border-ink/30"
            }`}
          >
            <mode.icon className="w-5 h-5 shrink-0 text-ink" aria-hidden="true" />
            <span className="flex-1 min-w-0">
              <span className="block font-semibold text-sm text-ink">{mode.label}</span>
              {selected && (
                <span className="block text-xs text-ink-2 mt-0.5">{mode.hint}</span>
              )}
            </span>
            {selected && (
              <span className="w-6 h-6 rounded-full bg-ink flex items-center justify-center shrink-0">
                <Check className="w-4 h-4 text-white" aria-hidden="true" />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
