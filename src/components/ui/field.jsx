import * as React from "react"
import { cn } from "@/lib/utils"
import { SectionLabel } from "./section-label"

/**
 * A labelled field: the 2.0 uppercase label, the control, a hint and an
 * error, wired together so a screen reader hears all three.
 *
 * The control is passed as the only child and gets `id`, `aria-describedby`
 * and `aria-invalid` from here, so it can be an <Input>, a <select> or a
 * <textarea>. The error is a role="alert", so it is announced when it appears.
 *
 * @param {{ label: React.ReactNode, hint?: React.ReactNode, error?: React.ReactNode, id?: string, className?: string, children: React.ReactElement }} props
 */
function Field({ label, hint, error, id, className, children }) {
  const auto = React.useId()
  const controlId = id || `field-${auto.replace(/:/g, "")}`
  const hintId = hint ? `${controlId}-hint` : undefined
  const errorId = error ? `${controlId}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined
  const control = React.Children.only(children)
  return (
    <div className={cn("space-y-1.5", className)}>
      <SectionLabel as="label" htmlFor={controlId} className="block">{label}</SectionLabel>
      {React.cloneElement(control, /** @type {any} */ ({
        id: controlId,
        "aria-describedby": describedBy,
        "aria-invalid": error ? true : undefined,
      }))}
      {hint ? <p id={hintId} className="text-sm text-ink-2">{hint}</p> : null}
      {error ? <p id={errorId} role="alert" className="text-sm font-medium text-error-ink">{error}</p> : null}
    </div>
  )
}

export { Field }
