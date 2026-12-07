import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold transition-colors",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-transparent bg-muted text-foreground",
        outline: "border-border text-muted-foreground bg-card",
        low: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
        medium: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
        high: "border-orange-500/30 bg-orange-500/10 text-orange-800 dark:text-orange-300",
        critical: "border-destructive/30 bg-destructive/10 text-destructive",
        warning: "border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200",
        destructive: "border-destructive/30 bg-destructive/10 text-destructive",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
