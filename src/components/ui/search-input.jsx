import * as React from "react"
import { Search, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { t } from "../../../shared/i18n.js"

/**
 * A search field with its icon and a clear button. 16px text so iOS never
 * zooms; the label is required because the placeholder is not one.
 *
 * @param {{ value: string, onChange: (v: string) => void, label: string, placeholder?: string, className?: string }} props
 */
function SearchInput({ value, onChange, label, placeholder, className }) {
  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
      <input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-11 w-full rounded-[10px] border border-hairline bg-card-fill pl-10 pr-11 text-base text-ink placeholder:text-ink-placeholder focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:text-[15px] [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label={t("Clear search")}
          className="press absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-ink-3 hover:text-ink focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

export { SearchInput }
