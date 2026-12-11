import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva } from "class-variance-authority";

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-semibold transition-[transform,background-color,box-shadow,border-color,color,opacity] duration-150 ease-out-expo active:scale-[0.98] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none aria-busy:cursor-progress disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 select-none",
  {
    variants: {
      variant: {
        // Gold is the action colour (BillTap 2.0): ink label on gold is 8.3:1,
        // and the gold glow gives the press something to land on.
        default:
          "bg-primary text-primary-foreground shadow-glow hover:brightness-110",
        brand:
          "bg-primary text-primary-foreground shadow-glow hover:brightness-110",
        destructive:
          "bg-destructive text-destructive-foreground shadow-xs hover:brightness-110",
        // "Got $21.40 from Kim": money confirmed as arrived. Leaf green with
        // white words (4.9:1), the colour the screens already used by hand.
        success:
          "bg-success text-white shadow-xs hover:brightness-110",
        // A quiet action on a busy card: tinted, no border, no glow.
        subtle:
          "bg-secondary text-secondary-foreground hover:bg-accent",
        outline:
          "border border-border bg-transparent text-foreground hover:bg-accent hover:border-primary/40",
        secondary:
          "bg-secondary text-secondary-foreground shadow-xs hover:bg-accent",
        ghost: "text-foreground/80 hover:bg-accent hover:text-foreground",
        link: "text-primary underline-offset-4 hover:underline active:scale-100",
        // ── BillTap 2.0 screen variants (Figma, Dec 2026) ──────────────────
        // What the redesigned screens wrote by hand, as one source. One gold
        // action per screen; the rest are ink or white.
        //   gold:  the screen's one action. Ink label on gold, a soft gold lift.
        //   ink:   a strong action that is not the screen's main one.
        //   white: secondary. A white card with the hairline edge.
        //   inline: an underlined link in the link colour (not gold text).
        gold: "bg-primary text-primary-foreground shadow-glow hover:brightness-105",
        // The screen's one primary action (premium redesign): ink fill with the
        // words that go on it, ivory on ink by day, charcoal on near-white by
        // night (--ink-fill / --on-ink). Gold is an accent, not this fill.
        ink: "bg-ink-fill text-on-ink shadow-sm hover:bg-ink-fill/88",
        // Its quiet partner: the surface colour with a hairline edge.
        quiet: "bg-card-fill text-ink border border-hairline shadow-sm hover:bg-canvas-2",
        white: "bg-card-fill border border-card-edge text-ink hover:bg-secondary",
        inline: "text-link underline underline-offset-4 active:scale-100",
      },
      size: {
        default: "h-10 px-5 py-2",
        sm: "h-8 rounded-md px-3 text-xs",
        lg: "h-12 rounded-xl px-8 text-base",
        xl: "h-14 rounded-xl px-9 text-base",
        icon: "h-10 w-10",
        // 2.0 sizes, both at least the 44px touch target.
        touch: "h-11 rounded-xl px-4 text-sm",
        cta: "h-12 rounded-xl px-6 text-base",
        "icon-touch": "h-11 w-11 rounded-full",
        // Premium redesign: 44px tall, a firm 10px corner, medium weight.
        action: "h-11 rounded-[10px] px-4 text-[15px] font-medium",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

const Button = React.forwardRef(/** @param {React.ButtonHTMLAttributes<HTMLButtonElement> & { asChild?: boolean, variant?: string, size?: string }} props */({ className, variant, size, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : "button"
  return (
    (<Comp
      className={cn(buttonVariants(/** @type {any} */ ({ variant, size, className })))}
      ref={ref}
      {...props} />)
  );
})
Button.displayName = "Button"

export { Button, buttonVariants }
