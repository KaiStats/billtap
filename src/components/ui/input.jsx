import * as React from "react"

import { cn } from "@/lib/utils"

const Input = React.forwardRef(/** @param {React.InputHTMLAttributes<HTMLInputElement>} props */({ className, type, ...props }, ref) => {
  return (
    (<input
      type={type}
      className={cn(
        // White with the input border on every screen (BillTap 2.0 phase 1), and
        // 16px at every width: iOS zooms the page into any field set smaller,
        // which is what md:text-sm used to do on an iPad.
        "flex h-11 w-full rounded-xl border border-input bg-card px-3.5 py-2 text-base text-foreground shadow-xs transition-[border-color,box-shadow] duration-200 ease-out-expo file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-ink-placeholder hover:border-ring/60 focus-visible:outline-hidden focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 aria-[invalid=true]:border-destructive aria-[invalid=true]:ring-destructive/20 disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      ref={ref}
      {...props} />)
  );
})
Input.displayName = "Input"

export { Input }
