import * as React from "react";
import { Loader2 } from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import ErrorNotice from "@/components/ErrorNotice";

/**
 * "Are you sure?" for actions that move money or cannot be quietly undone.
 *
 * The rule it exists to keep (BillTap 2.0 brief, "Interaction quality"):
 * never show an action as done before the server says it is. So:
 *
 *   - Tapping the action calls `onConfirm` and the dialog STAYS OPEN, with the
 *     button busy, until that promise settles.
 *   - Resolved: the dialog closes. Rejected: it stays open with the error in
 *     it (ErrorNotice, the same one every screen uses) and the action can be
 *     tried again or cancelled. Nothing optimistic, nothing hidden.
 *   - While waiting, Cancel and Escape are disabled — closing would not stop
 *     the request, it would only hide whether it worked.
 *
 * Labels are required and come in translated: this component has no words of
 * its own, so the consumer app's Spanish never falls back to English here.
 *
 * @param {{
 *   open: boolean,
 *   onOpenChange: (open: boolean) => void,
 *   title: any,
 *   description?: any,
 *   confirmLabel: string,
 *   cancelLabel: string,
 *   onConfirm: () => Promise<any> | any,
 *   tone?: "default" | "destructive" | "success",
 *   children?: any,
 * }} props
 */
export default function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  onConfirm,
  tone = "default",
  children,
}) {
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState(null);

  // A fresh question every time it opens.
  React.useEffect(() => {
    if (open) { setError(null); setPending(false); }
  }, [open]);

  const run = async (event) => {
    // AlertDialog's Action closes on click by default. Here closing is the
    // server's decision, not the tap's.
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await onConfirm();
      setPending(false);
      onOpenChange(false);
    } catch (e) {
      setPending(false);
      setError(e);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!pending) onOpenChange(next); }}>
      <AlertDialogContent onEscapeKeyDown={(e) => { if (pending) e.preventDefault(); }}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description ? <AlertDialogDescription>{description}</AlertDialogDescription> : null}
        </AlertDialogHeader>
        {children}
        <ErrorNotice error={error} onDismiss={() => setError(null)} />
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>{cancelLabel}</AlertDialogCancel>
          <AlertDialogAction
            variant={tone}
            onClick={run}
            disabled={pending}
            aria-busy={pending || undefined}
            data-testid="confirm-dialog-action"
          >
            {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
