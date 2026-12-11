import { useNavigate } from "react-router";
import { ChevronRight } from "lucide-react";
import { Sheet } from "@/components/groups/ui";
import { addOptions } from "@/lib/appNav";
import { t } from "../../shared/i18n.js";

/**
 * "What are you adding?": the one sheet behind the phone's centre Scan button
 * and the sidebar's Add button. Scanning comes first, but it still asks, so an
 * expense or a new group is one tap from anywhere (groups.browser pins it).
 *
 * @param {{ open: boolean, onClose: () => void }} props
 */
export default function AddMenu({ open, onClose }) {
  const navigate = useNavigate();
  return (
    <Sheet open={open} onClose={onClose} title={t("What are you adding?")}>
      <div className="divide-y divide-hairline border-y border-hairline">
        {addOptions().map(({ icon: Icon, label, hint, path }) => (
          <button key={path} type="button" data-no-constraint onClick={() => { onClose(); navigate(path); }} className="press w-full text-left py-4 flex items-center gap-4 hover:bg-canvas-2/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
            <span className="w-10 h-10 rounded-full bg-canvas-2 flex items-center justify-center shrink-0"><Icon className="w-[18px] h-[18px] text-ink" strokeWidth={1.75} aria-hidden="true" /></span>
            <span className="flex-1 min-w-0">
              <span className="block text-[15px] font-medium text-ink">{label}</span>
              <span className="block text-[13px] text-ink-2">{hint}</span>
            </span>
            <ChevronRight className="w-4 h-4 text-ink-3" aria-hidden="true" />
          </button>
        ))}
      </div>
    </Sheet>
  );
}
