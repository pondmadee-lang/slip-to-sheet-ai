import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { GlassButton, type GlassButtonSize } from "@/components/liquid-glass/glass-button";
import { cn } from "@/lib/utils";

/** Flat class recipe, kept for shadcn primitives (alert-dialog, calendar, pagination). */
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-medium cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:bg-secondary disabled:text-muted-foreground disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        destructive: "bg-destructive-surface text-destructive-foreground hover:bg-destructive-surface/90",
        outline: "border border-input bg-white/5 hover:bg-white/10",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost: "hover:bg-white/10",
        link: "text-primary-soft underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-5",
        sm: "h-8 px-4 text-xs",
        lg: "h-12 px-6",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

// Label size from the theme tokens (not the kit's fixed px), so the Aa control scales buttons too.
const glassText: Record<NonNullable<ButtonProps["size"]>, string> = { default: "!text-sm", sm: "!text-xs", lg: "!text-base", icon: "!text-sm" };

const glassSize: Record<NonNullable<ButtonProps["size"]>, GlassButtonSize> = { default: "md", sm: "sm", lg: "lg", icon: "md" };

// Project rule: disabled controls swap to bg-secondary + text-muted-foreground, never a faded opacity.
const DISABLED = "disabled:!opacity-100 disabled:!bg-secondary disabled:!text-muted-foreground";

/**
 * App-wide button, drawn as Liquid Glass (WebGL2 refraction; a frosted fallback without it).
 * `default`/`destructive` are tinted glass filled with the theme colour; the rest are clear glass.
 * `ghost` (chips, row toggles) and `link` stay flat.
 */
const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    if (variant === "link" || variant === "ghost") {
      const Comp = asChild ? Slot : "button";
      return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
    }
    const tinted = !variant || variant === "default" || variant === "destructive";
    const fill = variant === "destructive" ? "bg-destructive-surface text-destructive-foreground" : tinted ? "bg-primary text-primary-foreground" : "";
    const square = size === "icon" ? "w-10 !px-0" : "";
    return (
      <GlassButton
        ref={ref as never}
        asChild={asChild}
        material={tinted ? "tinted" : "clear"}
        size={glassSize[size ?? "default"]}
        pull={false}
        className={cn("font-medium", glassText[size ?? "default"], fill, square, DISABLED, className)}
        {...(props as object)}
      />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
