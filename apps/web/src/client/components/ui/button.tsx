import type { ComponentPropsWithRef } from "react";
import { cn } from "../../lib/utils";

type ButtonProps = ComponentPropsWithRef<"button"> & {
  variant?: "primary" | "secondary" | "danger" | "ghost";
  size?: "standard" | "compact" | "icon";
};

export function Button({
  variant = "primary",
  size = "standard",
  type = "button",
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      className={cn(
        "ui-button ui-focus",
        `ui-button--${variant}`,
        size !== "standard" && `ui-button--${size}`,
        className,
      )}
    />
  );
}
