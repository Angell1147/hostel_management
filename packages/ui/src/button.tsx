import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "./cn";

const buttonVariants = cva("nb-btn disabled:pointer-events-none", {
  variants: {
    variant: {
      default: "nb-btn--primary",
      secondary: "nb-btn--secondary",
      outline: "nb-btn--secondary",
      ghost: "nb-btn--ghost",
      destructive: "nb-btn--red",
      link: "nb-btn--link",
    },
    size: {
      default: "",
      sm: "nb-btn--sm",
      lg: "nb-btn--lg",
      icon: "nb-btn--icon",
    },
  },
  defaultVariants: {
    variant: "default",
    size: "default",
  },
});

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button ref={ref} className={cn(buttonVariants({ variant, size, className }))} {...props} />
  ),
);
Button.displayName = "Button";

export { buttonVariants };
