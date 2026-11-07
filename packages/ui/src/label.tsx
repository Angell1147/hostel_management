import * as React from "react";
import { cn } from "./cn";

export const Label = React.forwardRef<HTMLLabelElement, React.LabelHTMLAttributes<HTMLLabelElement>>(
  ({ className, ...props }, ref) => (
    <label ref={ref} className={cn("nb-label", className)} {...props} />
  ),
);
Label.displayName = "Label";
