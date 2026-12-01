import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";

import { cn } from "@/lib/utils";

/**
 * Tabs (shadcn/ui pattern on Radix Tabs, MIT), in the BillTap 2.0 look: a
 * warm track with the chosen tab lifted onto a white chip.
 *
 * Radix does the parts that are easy to get wrong by hand: roving focus with
 * the arrow keys, Home/End, aria-selected and aria-controls wiring, and
 * activation that a screen reader announces. The track scrolls sideways
 * instead of wrapping, so five tabs still fit a 320px phone.
 */
const Tabs = TabsPrimitive.Root;

const TabsList = React.forwardRef(/** @param {any} props */ ({ className, ...props }, ref) => (
  <TabsPrimitive.List
    ref={ref}
    className={cn(
      "inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-xl bg-secondary p-1 text-ink-2",
      className,
    )}
    {...props}
  />
));
TabsList.displayName = TabsPrimitive.List.displayName;

const TabsTrigger = React.forwardRef(/** @param {any} props */ ({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      // min-h 40px: a thumb-sized target without the 48px .tappable rule,
      // which would make the track taller than the row it sits in.
      "inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 text-sm font-semibold",
      "transition-[background-color,color,box-shadow] duration-200 ease-out-expo",
      "hover:text-ink focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
      "disabled:pointer-events-none disabled:opacity-50",
      "data-[state=active]:bg-card data-[state=active]:text-ink data-[state=active]:shadow-sm",
      "[&_svg]:size-4 [&_svg]:shrink-0",
      className,
    )}
    data-no-constraint
    {...props}
  />
));
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

const TabsContent = React.forwardRef(/** @param {any} props */ ({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn("mt-4 rounded-xl focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring", className)}
    {...props}
  />
));
TabsContent.displayName = TabsPrimitive.Content.displayName;

export { Tabs, TabsList, TabsTrigger, TabsContent };
