import * as React from "react"

import { cn } from "@/lib/utils"

const Card = React.forwardRef(/** @param {React.HTMLAttributes<HTMLDivElement>} props */({ className, ...props }, ref) => (
  <div
    ref={ref}
    // The BillTap 2.0 surface: the same fill, edge and shadow the hand-built
    // cards on every screen use (index.css .bright: --card-fill, --card-edge,
    // --card-shadow), so a <Card> and a hand-built card sit side by side
    // without looking like two products.
    className={cn("rounded-2xl border border-card-edge bg-card-fill text-card-foreground shadow-surface", className)}
    {...props} />
))
Card.displayName = "Card"

const CardHeader = React.forwardRef(/** @param {React.HTMLAttributes<HTMLDivElement>} props */({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("flex flex-col space-y-1.5 p-6", className)}
    {...props} />
))
CardHeader.displayName = "CardHeader"

const CardTitle = React.forwardRef(/** @param {React.HTMLAttributes<HTMLDivElement>} props */({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("font-semibold leading-none tracking-tight", className)}
    {...props} />
))
CardTitle.displayName = "CardTitle"

const CardDescription = React.forwardRef(/** @param {React.HTMLAttributes<HTMLDivElement>} props */({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("text-sm text-ink-2", className)}
    {...props} />
))
CardDescription.displayName = "CardDescription"

const CardContent = React.forwardRef(/** @param {React.HTMLAttributes<HTMLDivElement>} props */({ className, ...props }, ref) => (
  <div ref={ref} className={cn("p-6 pt-0", className)} {...props} />
))
CardContent.displayName = "CardContent"

const CardFooter = React.forwardRef(/** @param {React.HTMLAttributes<HTMLDivElement>} props */({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("flex items-center p-6 pt-0", className)}
    {...props} />
))
CardFooter.displayName = "CardFooter"

export { Card, CardHeader, CardFooter, CardTitle, CardDescription, CardContent }
