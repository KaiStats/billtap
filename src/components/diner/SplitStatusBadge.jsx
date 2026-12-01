import { Badge } from "@/components/ui/badge";
import { t } from "../../../shared/i18n.js";

/**
 * Where a split stands, in the same words and colours on Home and on Bills.
 *
 * Built on Badge's tinted variants, each made to pass 4.5:1 on the light
 * theme. The word carries the meaning; the colour only repeats it.
 *
 * @param {{ status?: string | null, className?: string }} props
 */
export default function SplitStatusBadge({ status, className = "" }) {
  const { label, variant } = {
    completed: { label: t("Done"), variant: "success" },
    claiming: { label: t("In progress"), variant: "warning" },
  }[status] || { label: t("Waiting"), variant: "neutral" };
  return (
    <Badge variant={variant} className={`rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${className}`}>
      {label}
    </Badge>
  );
}
