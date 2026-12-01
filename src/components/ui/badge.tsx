import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-sm px-1.5 py-0.5 text-[12px] font-medium leading-none whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "bg-raised text-foreground border border-border",
        muted: "text-muted-foreground",
        success: "bg-success/15 text-[#6fd393]",
        warning: "bg-accent/15 text-accent",
        danger: "bg-destructive/15 text-[#f08a85]",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export function Badge({
  className,
  variant,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
